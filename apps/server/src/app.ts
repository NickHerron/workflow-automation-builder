import cors from "@fastify/cors";
import { validateWorkflowGraph, type WorkflowGraph } from "@helmsman/schema";
import Fastify from "fastify";
import type { AppConfig } from "./config.js";
import type { Db } from "./db.js";
import { executeStoredRun, createAndMaybeQueueRun, scheduleConfigFromGraph } from "./runner.js";
import { computeNextRunAt } from "./schedule.js";
import {
  createWorkflow,
  deleteSchedule,
  deleteWorkflow,
  enqueueJob,
  getRun,
  getRunLogs,
  getRunSteps,
  getWorkflow,
  listNotifications,
  listRuns,
  listWorkflows,
  markNotificationRead,
  updateWorkflow,
  upsertSchedule,
} from "./store.js";

const flakyCounters = new Map<string, number>();

function httpError(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode });
}

async function syncSchedule(db: Db, workflowId: string, graph: WorkflowGraph, enabled: boolean) {
  const schedule = scheduleConfigFromGraph(graph);
  if (!schedule) {
    await deleteSchedule(db, workflowId);
    return;
  }
  await upsertSchedule(db, {
    workflowId,
    mode: schedule.mode,
    intervalSeconds: schedule.intervalSeconds ?? null,
    dailyAtUtc: schedule.dailyAtUtc ?? null,
    enabled,
    nextRunAt: computeNextRunAt(
      {
        mode: schedule.mode,
        intervalSeconds: schedule.intervalSeconds ?? null,
        dailyAtUtc: schedule.dailyAtUtc ?? null,
      },
      new Date(),
    ),
  });
}

export async function buildApp(db: Db, config: AppConfig, options: { inlineRuns?: boolean } = {}) {
  const app = Fastify({ logger: false });
  await app.register(cors, { origin: [config.webOrigin, "http://localhost:5173"] });

  app.setErrorHandler((error, _request, reply) => {
    const err = error as { statusCode?: number; message?: string };
    const status = err.statusCode ?? 500;
    reply.status(status).send({ error: err.message ?? "Unexpected error." });
  });

  app.get("/health", async () => ({
    ok: true,
    httpActionMode: config.httpActionMode,
    time: new Date().toISOString(),
  }));

  app.get("/demo/echo", async (request) => ({
    ok: true,
    query: request.query,
    time: new Date().toISOString(),
  }));

  app.get("/demo/flaky", async (request) => {
    const key = String((request.query as { key?: string }).key ?? "default");
    const failUntil = Number((request.query as { failUntil?: string }).failUntil ?? 2);
    const next = (flakyCounters.get(key) ?? 0) + 1;
    flakyCounters.set(key, next);
    if (next <= failUntil) {
      throw httpError(503, `Flaky demo failed attempt ${next}`);
    }
    flakyCounters.delete(key);
    return { ok: true, attempts: next, key };
  });

  app.post("/demo/flaky/reset", async () => {
    flakyCounters.clear();
    return { ok: true };
  });

  app.get("/api/workflows", async () => ({ workflows: await listWorkflows(db) }));

  app.post("/api/workflows", async (request) => {
    const body = request.body as { name?: string; description?: string; graph?: unknown };
    if (!body?.name || typeof body.name !== "string") throw httpError(400, "name is required.");
    const validation = validateWorkflowGraph(body.graph);
    if (!validation.ok) throw httpError(400, validation.issues.map((issue) => issue.message).join(" "));
    const workflow = await createWorkflow(db, {
      name: body.name.trim(),
      description: (body.description ?? "").trim(),
      graph: validation.graph,
    });
    await syncSchedule(db, workflow.id, validation.graph, workflow.enabled);
    return { workflow };
  });

  app.get("/api/workflows/:id", async (request) => {
    const { id } = request.params as { id: string };
    const workflow = await getWorkflow(db, id);
    if (!workflow) throw httpError(404, "Workflow not found.");
    return { workflow };
  });

  app.put("/api/workflows/:id", async (request) => {
    const { id } = request.params as { id: string };
    const body = request.body as {
      name?: string;
      description?: string;
      enabled?: boolean;
      graph?: unknown;
    };
    const existing = await getWorkflow(db, id);
    if (!existing) throw httpError(404, "Workflow not found.");
    const validation = validateWorkflowGraph(body.graph ?? existing.graph);
    if (!validation.ok) throw httpError(400, validation.issues.map((issue) => issue.message).join(" "));
    const workflow = await updateWorkflow(db, id, {
      name: (body.name ?? existing.name).trim(),
      description: (body.description ?? existing.description).trim(),
      enabled: body.enabled ?? existing.enabled,
      graph: validation.graph,
    });
    if (!workflow) throw httpError(404, "Workflow not found.");
    await syncSchedule(db, workflow.id, validation.graph, workflow.enabled);
    return { workflow };
  });

  app.delete("/api/workflows/:id", async (request) => {
    const { id } = request.params as { id: string };
    const deleted = await deleteWorkflow(db, id);
    if (!deleted) throw httpError(404, "Workflow not found.");
    return { ok: true };
  });

  app.post("/api/workflows/:id/runs", async (request) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { payload?: Record<string, unknown>; wait?: boolean };
    const run = await createAndMaybeQueueRun(db, {
      workflowId: id,
      triggerType: "manual",
      payload: (body.payload ?? {}) as never,
    });
    if (!(options.inlineRuns || body.wait)) {
      await enqueueJob(db, { kind: "execute_run", payload: { runId: run.id } });
    }
    if (options.inlineRuns || body.wait) {
      const finished = await executeStoredRun(db, config, run.id);
      return { run: finished };
    }
    return { run };
  });

  app.get("/api/runs", async (request) => {
    const query = request.query as { workflowId?: string };
    return { runs: await listRuns(db, query.workflowId) };
  });

  app.get("/api/runs/:id", async (request) => {
    const { id } = request.params as { id: string };
    const run = await getRun(db, id);
    if (!run) throw httpError(404, "Run not found.");
    const [steps, logs] = await Promise.all([getRunSteps(db, id), getRunLogs(db, id)]);
    return { run, steps, logs };
  });

  app.get("/api/notifications", async () => ({ notifications: await listNotifications(db) }));

  app.post("/api/notifications/:id/read", async (request) => {
    const { id } = request.params as { id: string };
    await markNotificationRead(db, id);
    return { ok: true };
  });

  app.get("/api/meta", async () => ({
    httpActionMode: config.httpActionMode,
    httpAllowedHosts: config.httpAllowedHosts,
    delayMaxMs: config.delayMaxMs,
    schemaVersion: 1,
  }));

  return app;
}
