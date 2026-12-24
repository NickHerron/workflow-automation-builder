import {
  findTrigger,
  interpolate,
  interpolateValue,
  outgoingEdge,
  setPath,
  validateWorkflowGraph,
  type ActionType,
  type ConditionConfig,
  type DelayConfig,
  type HttpConfig,
  type JsonValue,
  type LogConfig,
  type NotifyConfig,
  type TransformConfig,
  type WorkflowGraph,
  type WorkflowNode,
} from "@helmsman/schema";
import { evaluateCondition } from "./conditions.js";
import type { EngineAdapters, EngineStep, ExecuteOptions, ExecuteResult } from "./types.js";

class StepFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StepFailure";
  }
}

function asPayload(value: Record<string, JsonValue>): Record<string, JsonValue> {
  return structuredClone(value);
}

async function runAction(
  node: WorkflowNode,
  payload: Record<string, JsonValue>,
  adapters: EngineAdapters,
  delayMaxMs: number,
): Promise<Record<string, JsonValue>> {
  switch (node.type) {
    case "action.transform": {
      const config = node.config as TransformConfig;
      let next = payload;
      for (const assignment of config.assignments) {
        next = setPath(next, assignment.path, interpolateValue(assignment.value, next));
      }
      return next;
    }
    case "action.log": {
      const config = node.config as LogConfig;
      await adapters.log({
        level: config.level,
        message: interpolate(config.message, payload),
        nodeId: node.id,
      });
      return payload;
    }
    case "action.notify": {
      const config = node.config as NotifyConfig;
      await adapters.notify({
        title: interpolate(config.title, payload),
        body: interpolate(config.body, payload),
      });
      return payload;
    }
    case "action.delay": {
      const config = node.config as DelayConfig;
      const duration = Math.min(config.durationMs, delayMaxMs);
      await adapters.log({
        level: "info",
        message: `Delaying ${duration} ms`,
        nodeId: node.id,
      });
      await adapters.sleep(duration);
      return payload;
    }
    case "action.http": {
      const config = node.config as HttpConfig;
      const response = await adapters.http({
        method: config.method,
        url: interpolate(config.url, payload),
        headers: Object.fromEntries(
          Object.entries(config.headers).map(([key, value]) => [key, interpolate(value, payload)]),
        ),
        body: interpolate(config.body, payload),
        timeoutMs: config.timeoutMs,
      });
      return setPath(payload, "http", {
        status: response.status,
        body: response.body,
      });
    }
    default:
      throw new StepFailure(`Node type ${node.type} is not an executable action.`);
  }
}

function retryPolicy(node: WorkflowNode, allowRetries: boolean): { maxAttempts: number; backoffMs: number } {
  if (!allowRetries) return { maxAttempts: 1, backoffMs: 0 };
  return {
    maxAttempts: node.retry?.maxAttempts ?? 1,
    backoffMs: node.retry?.backoffMs ?? 0,
  };
}

async function executeNodeWithRetry(
  node: WorkflowNode,
  payload: Record<string, JsonValue>,
  options: ExecuteOptions,
  steps: EngineStep[],
): Promise<Record<string, JsonValue>> {
  const policy = retryPolicy(node, options.allowRetries !== false);
  let lastError = "Step failed.";

  for (let attempt = 1; attempt <= policy.maxAttempts; attempt += 1) {
    await options.adapters.log({
      level: "info",
      message: `Starting ${node.label} (attempt ${attempt}/${policy.maxAttempts})`,
      nodeId: node.id,
      attempt,
    });
    try {
      const output = await runAction(node, payload, options.adapters, options.delayMaxMs);
      steps.push({
        nodeId: node.id,
        nodeType: node.type,
        nodeLabel: node.label,
        status: "succeeded",
        attempt,
        input: payload,
        output,
      });
      await options.adapters.log({
        level: "info",
        message: `${node.label} succeeded on attempt ${attempt}`,
        nodeId: node.id,
        attempt,
      });
      return output;
    } catch (error) {
      lastError = error instanceof Error ? error.message : "Step failed.";
      steps.push({
        nodeId: node.id,
        nodeType: node.type,
        nodeLabel: node.label,
        status: "failed",
        attempt,
        input: payload,
        error: lastError,
      });
      await options.adapters.log({
        level: "warn",
        message: `${node.label} failed on attempt ${attempt}: ${lastError}`,
        nodeId: node.id,
        attempt,
      });
      if (attempt < policy.maxAttempts) {
        const wait = policy.backoffMs * attempt;
        await options.adapters.log({
          level: "info",
          message: `Retrying ${node.label} in ${wait} ms`,
          nodeId: node.id,
          attempt,
        });
        await options.adapters.sleep(wait);
      }
    }
  }

  throw new StepFailure(lastError);
}

function nextNodeId(
  graph: WorkflowGraph,
  node: WorkflowNode,
  payload: Record<string, JsonValue>,
  allowConditions: boolean,
): { nextId: string | null; branch?: boolean } {
  if (node.type === "logic.condition") {
    if (!allowConditions) {
      throw new StepFailure("Condition nodes are not enabled in this engine mode.");
    }
    const matched = evaluateCondition(payload, node.config as ConditionConfig);
    const edge = outgoingEdge(graph, node.id, matched ? "true" : "false");
    return { nextId: edge?.target ?? null, branch: matched };
  }
  const edge = outgoingEdge(graph, node.id, "out");
  return { nextId: edge?.target ?? null };
}

export async function executeWorkflow(options: ExecuteOptions): Promise<ExecuteResult> {
  const validation = validateWorkflowGraph(options.graph);
  if (!validation.ok) {
    const message = validation.issues.map((issue) => issue.message).join(" ");
    await options.adapters.log({ level: "error", message: `Graph rejected: ${message}` });
    return { status: "failed", output: options.input, error: message, steps: [] };
  }

  const graph = validation.graph;
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const trigger = findTrigger(graph);
  const steps: EngineStep[] = [];
  let payload = asPayload(options.input);
  const allowConditions = options.allowConditions !== false;
  const visited = new Set<string>();

  await options.adapters.log({
    level: "info",
    message: `Run started from ${trigger.label}`,
    nodeId: trigger.id,
  });

  steps.push({
    nodeId: trigger.id,
    nodeType: trigger.type,
    nodeLabel: trigger.label,
    status: "succeeded",
    attempt: 1,
    input: payload,
    output: payload,
  });

  let currentId = outgoingEdge(graph, trigger.id, "out")?.target ?? null;

  try {
    while (currentId) {
      if (visited.has(currentId)) {
        throw new StepFailure(`Cycle detected at node ${currentId}.`);
      }
      visited.add(currentId);
      const node = nodes.get(currentId);
      if (!node) throw new StepFailure(`Missing node ${currentId}.`);

      if (node.type === "logic.condition") {
        if (!allowConditions) {
          throw new StepFailure("Condition nodes are not enabled in this engine mode.");
        }
        const matched = evaluateCondition(payload, node.config as ConditionConfig);
        steps.push({
          nodeId: node.id,
          nodeType: node.type,
          nodeLabel: node.label,
          status: "succeeded",
          attempt: 1,
          input: payload,
          output: { matched },
        });
        await options.adapters.log({
          level: "info",
          message: `${node.label} evaluated to ${matched ? "true" : "false"}`,
          nodeId: node.id,
          data: { matched },
        });
        currentId = nextNodeId(graph, node, payload, allowConditions).nextId;
        continue;
      }

      if (node.type.startsWith("action.")) {
        try {
          payload = await executeNodeWithRetry(node, payload, options, steps);
        } catch (error) {
          const message = error instanceof Error ? error.message : "Step failed.";
          if (node.onError === "continue") {
            await options.adapters.log({
              level: "warn",
              message: `${node.label} failed and the workflow continued: ${message}`,
              nodeId: node.id,
            });
          } else {
            throw error;
          }
        }
        currentId = nextNodeId(graph, node, payload, allowConditions).nextId;
        continue;
      }

      throw new StepFailure(`Unsupported node type ${node.type}.`);
    }

    await options.adapters.log({ level: "info", message: "Run succeeded" });
    return { status: "succeeded", output: payload, steps };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Run failed.";
    await options.adapters.log({ level: "error", message: `Run failed: ${message}` });
    return { status: "failed", output: payload, error: message, steps };
  }
}

export function isActionType(type: string): type is ActionType {
  return type.startsWith("action.");
}
