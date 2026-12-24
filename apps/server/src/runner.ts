import {
  findTrigger,
  type JsonValue,
  type ScheduleTriggerConfig,
  type WorkflowGraph,
} from "@helmsman/schema";
import type { AppConfig } from "./config.js";
import type { Db } from "./db.js";
import { executeWorkflow } from "./engine/execute.js";
import { performHttpRequest } from "./engine/httpClient.js";
import type { EngineLog } from "./engine/types.js";
import {
  finishRun,
  getRun,
  getWorkflow,
  getWorkflowVersion,
  insertLog,
  insertNotification,
  insertRun,
  insertStep,
  markRunStarted,
  type RunRecord,
} from "./store.js";

export interface StartRunInput {
  workflowId: string;
  triggerType: "manual" | "schedule";
  payload?: Record<string, JsonValue>;
  idempotencyKey?: string | null;
  allowConditions?: boolean;
  allowRetries?: boolean;
}

export async function executeStoredRun(
  db: Db,
  config: AppConfig,
  runId: string,
  options: { allowConditions?: boolean; allowRetries?: boolean } = {},
): Promise<RunRecord> {
  const run = await getRun(db, runId);
  if (!run) throw new Error("Run not found.");
  if (run.status === "succeeded" || run.status === "failed") return run;

  const graph = await getWorkflowVersion(db, run.workflowId, run.workflowVersion);
  if (!graph) throw new Error("Workflow version for this run is missing.");

  await markRunStarted(db, runId);

  const result = await executeWorkflow({
    graph,
    input: run.input as Record<string, JsonValue>,
    delayMaxMs: config.delayMaxMs,
    allowConditions: options.allowConditions,
    allowRetries: options.allowRetries,
    adapters: {
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      http: (request) => performHttpRequest(request, config),
      notify: async ({ title, body }) => {
        await insertNotification(db, {
          workflowId: run.workflowId,
          runId,
          title,
          body,
        });
      },
      log: async (entry: EngineLog) => {
        await insertLog(db, runId, entry);
      },
    },
  });

  for (const step of result.steps) {
    await insertStep(db, runId, step);
  }

  await finishRun(db, runId, {
    status: result.status,
    output: result.output,
    error: result.error,
  });

  const finished = await getRun(db, runId);
  if (!finished) throw new Error("Run disappeared after execution.");
  return finished;
}

export async function createAndMaybeQueueRun(
  db: Db,
  input: StartRunInput,
): Promise<RunRecord> {
  const workflow = await getWorkflow(db, input.workflowId);
  if (!workflow || !workflow.graph) {
    throw Object.assign(new Error("Workflow not found."), { statusCode: 404 });
  }
  if (!workflow.enabled) {
    throw Object.assign(new Error("Workflow is disabled."), { statusCode: 409 });
  }

  const trigger = findTrigger(workflow.graph);
  if (input.triggerType === "manual" && trigger.type !== "trigger.manual") {
    throw Object.assign(new Error("This workflow does not have a manual trigger."), { statusCode: 409 });
  }
  if (input.triggerType === "schedule" && trigger.type !== "trigger.schedule") {
    throw Object.assign(new Error("This workflow does not have a schedule trigger."), { statusCode: 409 });
  }

  const defaultPayload =
    trigger.type === "trigger.manual" || trigger.type === "trigger.schedule"
      ? ((trigger.config as { defaultPayload: Record<string, JsonValue> }).defaultPayload ?? {})
      : {};

  try {
    return await insertRun(db, {
      workflowId: workflow.id,
      workflowVersion: workflow.currentVersion,
      triggerType: input.triggerType,
      status: "queued",
      payload: { ...defaultPayload, ...(input.payload ?? {}) },
      idempotencyKey: input.idempotencyKey ?? null,
    });
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "23505" && input.idempotencyKey) {
      const existing = await db.query(`SELECT * FROM workflow_runs WHERE idempotency_key = $1`, [
        input.idempotencyKey,
      ]);
      if (existing.rows[0]) {
        const run = await getRun(db, String(existing.rows[0].id));
        if (run) return run;
      }
    }
    throw error;
  }
}

export function scheduleConfigFromGraph(graph: WorkflowGraph): ScheduleTriggerConfig | null {
  const trigger = findTrigger(graph);
  if (trigger.type !== "trigger.schedule") return null;
  return trigger.config as ScheduleTriggerConfig;
}
