import { z } from "zod";
import { isSafePath } from "./paths.js";
import {
  ACTION_TYPES,
  CONDITION_OPERATORS,
  CURRENT_SCHEMA_VERSION,
  HTTP_METHODS,
  NODE_TYPES,
  TRIGGER_TYPES,
  type NodeType,
  type ValidationIssue,
  type ValidationResult,
  type WorkflowEdge,
  type WorkflowGraph,
  type WorkflowNode,
} from "./types.js";
import { migrateGraph, SchemaVersionError } from "./versioning.js";

const jsonValueSchema: z.ZodType<unknown> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonValueSchema),
    z.record(jsonValueSchema),
  ]),
);

const jsonObjectSchema = z.record(jsonValueSchema);

const retrySchema = z
  .object({
    maxAttempts: z.number().int().min(1).max(5),
    backoffMs: z.number().int().min(0).max(10_000),
  })
  .strict();

const positionSchema = z
  .object({
    x: z.number().finite(),
    y: z.number().finite(),
  })
  .strict();

const nodeBase = {
  id: z.string().min(1).max(80),
  label: z.string().min(1).max(80),
  position: positionSchema,
  retry: retrySchema.optional(),
  onError: z.enum(["fail", "continue"]).optional(),
};

const nodeSchema = z.discriminatedUnion("type", [
  z
    .object({
      ...nodeBase,
      type: z.literal("trigger.manual"),
      config: z
        .object({
          defaultPayload: jsonObjectSchema,
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...nodeBase,
      type: z.literal("trigger.schedule"),
      config: z
        .object({
          mode: z.enum(["interval", "daily"]),
          intervalSeconds: z.number().int().min(10).max(86_400).optional(),
          dailyAtUtc: z
            .string()
            .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
            .optional(),
          defaultPayload: jsonObjectSchema,
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...nodeBase,
      type: z.literal("logic.condition"),
      config: z
        .object({
          field: z.string().min(1).max(120),
          operator: z.enum(CONDITION_OPERATORS),
          value: jsonValueSchema.optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...nodeBase,
      type: z.literal("action.transform"),
      config: z
        .object({
          assignments: z
            .array(
              z
                .object({
                  path: z.string().min(1).max(120),
                  value: jsonValueSchema,
                })
                .strict(),
            )
            .min(1)
            .max(40),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...nodeBase,
      type: z.literal("action.http"),
      config: z
        .object({
          method: z.enum(HTTP_METHODS),
          url: z.string().min(1).max(2000),
          headers: z.record(z.string().max(500)),
          body: z.string().max(16_384),
          timeoutMs: z.number().int().min(100).max(15_000),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...nodeBase,
      type: z.literal("action.notify"),
      config: z
        .object({
          title: z.string().min(1).max(160),
          body: z.string().min(1).max(2000),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...nodeBase,
      type: z.literal("action.log"),
      config: z
        .object({
          message: z.string().min(1).max(2000),
          level: z.enum(["info", "warn", "error"]),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...nodeBase,
      type: z.literal("action.delay"),
      config: z
        .object({
          durationMs: z.number().int().min(0).max(30_000),
        })
        .strict(),
    })
    .strict(),
]);

const edgeSchema = z
  .object({
    id: z.string().min(1).max(80),
    source: z.string().min(1).max(80),
    target: z.string().min(1).max(80),
    sourceHandle: z.enum(["out", "true", "false"]),
  })
  .strict();

const graphSchema = z
  .object({
    schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
    nodes: z.array(nodeSchema).min(1).max(80),
    edges: z.array(edgeSchema).max(160),
  })
  .strict();

function issue(path: string, message: string): ValidationIssue {
  return { path, message };
}

function isTrigger(type: NodeType): boolean {
  return (TRIGGER_TYPES as readonly string[]).includes(type);
}

function allowedHandles(type: NodeType): Array<WorkflowEdge["sourceHandle"]> {
  if (type === "logic.condition") return ["true", "false"];
  return ["out"];
}

function detectCycle(nodes: WorkflowNode[], edges: WorkflowEdge[]): string[] | null {
  const outgoing = new Map<string, string[]>();
  for (const node of nodes) outgoing.set(node.id, []);
  for (const edge of edges) outgoing.get(edge.source)?.push(edge.target);

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];

  const walk = (id: string): string[] | null => {
    if (visiting.has(id)) {
      const start = stack.indexOf(id);
      return stack.slice(start).concat(id);
    }
    if (visited.has(id)) return null;
    visiting.add(id);
    stack.push(id);
    for (const next of outgoing.get(id) ?? []) {
      const cycle = walk(next);
      if (cycle) return cycle;
    }
    stack.pop();
    visiting.delete(id);
    visited.add(id);
    return null;
  };

  for (const node of nodes) {
    const cycle = walk(node.id);
    if (cycle) return cycle;
  }
  return null;
}

function reachableFrom(start: string, edges: WorkflowEdge[]): Set<string> {
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    const list = outgoing.get(edge.source) ?? [];
    list.push(edge.target);
    outgoing.set(edge.source, list);
  }
  const seen = new Set<string>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const next of outgoing.get(current) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}

function validateSemantics(graph: WorkflowGraph): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();

  for (const [index, node] of graph.nodes.entries()) {
    if (nodeIds.has(node.id)) {
      issues.push(issue(`nodes[${index}].id`, `Duplicate node id "${node.id}".`));
    }
    nodeIds.add(node.id);

    if (!(NODE_TYPES as readonly string[]).includes(node.type)) {
      issues.push(issue(`nodes[${index}].type`, `Unknown node type "${node.type}".`));
    }

    if (isTrigger(node.type) && (node.retry || node.onError)) {
      issues.push(issue(`nodes[${index}]`, "Trigger nodes cannot declare retry or onError."));
    }

    if (node.type === "trigger.schedule") {
      const config = node.config as { mode: string; intervalSeconds?: number; dailyAtUtc?: string };
      if (config.mode === "interval" && config.intervalSeconds === undefined) {
        issues.push(issue(`nodes[${index}].config.intervalSeconds`, "Interval schedules need intervalSeconds."));
      }
      if (config.mode === "daily" && !config.dailyAtUtc) {
        issues.push(issue(`nodes[${index}].config.dailyAtUtc`, "Daily schedules need dailyAtUtc as HH:MM UTC."));
      }
    }

    if (node.type === "logic.condition") {
      const config = node.config as { field: string; operator: string; value?: unknown };
      if (!isSafePath(config.field)) {
        issues.push(issue(`nodes[${index}].config.field`, "Condition field must be a dotted identifier path."));
      }
      const needsValue = !["exists", "not_exists", "truthy", "falsy"].includes(config.operator);
      if (needsValue && config.value === undefined) {
        issues.push(issue(`nodes[${index}].config.value`, `Operator ${config.operator} requires a value.`));
      }
    }

    if (node.type === "action.transform") {
      const config = node.config as { assignments: Array<{ path: string }> };
      for (const [assignmentIndex, assignment] of config.assignments.entries()) {
        if (!isSafePath(assignment.path)) {
          issues.push(
            issue(
              `nodes[${index}].config.assignments[${assignmentIndex}].path`,
              "Transform path must be a dotted identifier path.",
            ),
          );
        }
      }
    }

    if (node.type === "action.http") {
      const config = node.config as { url: string; headers: Record<string, string> };
      try {
        const parsed = new URL(config.url);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          issues.push(issue(`nodes[${index}].config.url`, "HTTP action URLs must use http or https."));
        }
      } catch {
        issues.push(issue(`nodes[${index}].config.url`, "HTTP action URL is not a valid absolute URL."));
      }
      for (const header of Object.keys(config.headers)) {
        if (!/^[A-Za-z0-9-]+$/.test(header)) {
          issues.push(issue(`nodes[${index}].config.headers`, `Header name "${header}" is not allowed.`));
        }
      }
    }
  }

  const triggers = graph.nodes.filter((node) => isTrigger(node.type));
  if (triggers.length !== 1) {
    issues.push(issue("nodes", "A workflow must contain exactly one trigger node."));
  }

  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const handleUse = new Map<string, number>();

  for (const [index, edge] of graph.edges.entries()) {
    if (edgeIds.has(edge.id)) {
      issues.push(issue(`edges[${index}].id`, `Duplicate edge id "${edge.id}".`));
    }
    edgeIds.add(edge.id);

    const source = nodesById.get(edge.source);
    const target = nodesById.get(edge.target);
    if (!source) {
      issues.push(issue(`edges[${index}].source`, `Edge source "${edge.source}" does not exist.`));
    }
    if (!target) {
      issues.push(issue(`edges[${index}].target`, `Edge target "${edge.target}" does not exist.`));
    }
    if (edge.source === edge.target) {
      issues.push(issue(`edges[${index}]`, "Self-loops are not allowed."));
    }
    if (target && isTrigger(target.type)) {
      issues.push(issue(`edges[${index}].target`, "Trigger nodes cannot have incoming edges."));
    }
    if (source) {
      const allowed = allowedHandles(source.type);
      if (!allowed.includes(edge.sourceHandle)) {
        issues.push(
          issue(
            `edges[${index}].sourceHandle`,
            `Node type ${source.type} cannot emit handle "${edge.sourceHandle}".`,
          ),
        );
      }
      const key = `${edge.source}:${edge.sourceHandle}`;
      handleUse.set(key, (handleUse.get(key) ?? 0) + 1);
      if ((handleUse.get(key) ?? 0) > 1) {
        issues.push(
          issue(`edges[${index}].sourceHandle`, `Handle ${edge.sourceHandle} on ${edge.source} already has an edge.`),
        );
      }
    }
  }

  const cycle = detectCycle(graph.nodes, graph.edges);
  if (cycle) {
    issues.push(issue("edges", `Cycles are illegal: ${cycle.join(" -> ")}.`));
  }

  if (triggers.length === 1) {
    const reachable = reachableFrom(triggers[0]!.id, graph.edges);
    for (const node of graph.nodes) {
      if (!reachable.has(node.id)) {
        issues.push(issue("nodes", `Node "${node.id}" is not reachable from the trigger.`));
      }
    }
  }

  const actionCount = graph.nodes.filter((node) =>
    (ACTION_TYPES as readonly string[]).includes(node.type) || node.type === "logic.condition",
  ).length;
  if (actionCount === 0) {
    issues.push(issue("nodes", "A workflow needs at least one condition or action after the trigger."));
  }

  return issues;
}

export function validateWorkflowGraph(input: unknown): ValidationResult {
  let migrated: unknown;
  try {
    migrated = migrateGraph(input);
  } catch (error) {
    const message = error instanceof SchemaVersionError ? error.message : "Unable to read workflow graph.";
    return { ok: false, issues: [issue("schemaVersion", message)] };
  }

  const parsed = graphSchema.safeParse(migrated);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((item) =>
        issue(item.path.join(".") || "graph", item.message),
      ),
    };
  }

  const graph = parsed.data as WorkflowGraph;
  const semantic = validateSemantics(graph);
  if (semantic.length > 0) {
    return { ok: false, issues: semantic };
  }
  return { ok: true, graph };
}

export function assertValidWorkflowGraph(input: unknown): WorkflowGraph {
  const result = validateWorkflowGraph(input);
  if (!result.ok) {
    const summary = result.issues.map((item) => `${item.path}: ${item.message}`).join("; ");
    throw new Error(summary);
  }
  return result.graph;
}

export function findTrigger(graph: WorkflowGraph): WorkflowNode {
  const trigger = graph.nodes.find((node) => isTrigger(node.type));
  if (!trigger) {
    throw new Error("Validated graph is missing a trigger.");
  }
  return trigger;
}

export function outgoingEdge(
  graph: WorkflowGraph,
  nodeId: string,
  handle: WorkflowEdge["sourceHandle"],
): WorkflowEdge | undefined {
  return graph.edges.find((edge) => edge.source === nodeId && edge.sourceHandle === handle);
}
