import type { WorkflowGraph } from "@helmsman/schema";
import type { Db, DbClient } from "./db.js";
import type { EngineLog, EngineStep } from "./engine/types.js";

export interface WorkflowRecord {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  currentVersion: number;
  createdAt: string;
  updatedAt: string;
  graph?: WorkflowGraph;
}

export interface RunRecord {
  id: string;
  workflowId: string;
  workflowName?: string;
  workflowVersion: number;
  triggerType: string;
  status: string;
  input: Record<string, unknown>;
  output: Record<string, unknown> | null;
  error: string | null;
  idempotencyKey: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, nested) => {
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      return Object.keys(nested as Record<string, unknown>)
        .sort()
        .reduce<Record<string, unknown>>((acc, key) => {
          acc[key] = (nested as Record<string, unknown>)[key];
          return acc;
        }, {});
    }
    return nested;
  });
}

function mapWorkflow(row: Record<string, unknown>): WorkflowRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    description: String(row.description ?? ""),
    enabled: Boolean(row.enabled),
    currentVersion: Number(row.current_version),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
    graph: row.graph as WorkflowGraph | undefined,
  };
}

function mapRun(row: Record<string, unknown>): RunRecord {
  return {
    id: String(row.id),
    workflowId: String(row.workflow_id),
    workflowName: row.workflow_name ? String(row.workflow_name) : undefined,
    workflowVersion: Number(row.workflow_version),
    triggerType: String(row.trigger_type),
    status: String(row.status),
    input: (row.input ?? {}) as Record<string, unknown>,
    output: (row.output ?? null) as Record<string, unknown> | null,
    error: row.error ? String(row.error) : null,
    idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : null,
    createdAt: new Date(String(row.created_at)).toISOString(),
    startedAt: row.started_at ? new Date(String(row.started_at)).toISOString() : null,
    finishedAt: row.finished_at ? new Date(String(row.finished_at)).toISOString() : null,
  };
}

export async function listWorkflows(db: Db): Promise<WorkflowRecord[]> {
  const result = await db.query(
    `SELECT w.*, v.graph
     FROM workflows w
     JOIN workflow_versions v ON v.workflow_id = w.id AND v.version = w.current_version
     ORDER BY w.updated_at DESC`,
  );
  return result.rows.map(mapWorkflow);
}

export async function getWorkflow(db: Db, id: string): Promise<WorkflowRecord | null> {
  const result = await db.query(
    `SELECT w.*, v.graph
     FROM workflows w
     JOIN workflow_versions v ON v.workflow_id = w.id AND v.version = w.current_version
     WHERE w.id = $1`,
    [id],
  );
  return result.rows[0] ? mapWorkflow(result.rows[0]) : null;
}

export async function getWorkflowVersion(
  db: Db,
  workflowId: string,
  version: number,
): Promise<WorkflowGraph | null> {
  const result = await db.query(
    `SELECT graph FROM workflow_versions WHERE workflow_id = $1 AND version = $2`,
    [workflowId, version],
  );
  return result.rows[0] ? (result.rows[0].graph as WorkflowGraph) : null;
}

export async function createWorkflow(
  db: Db,
  input: { name: string; description: string; graph: WorkflowGraph },
): Promise<WorkflowRecord> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const created = await client.query(
      `INSERT INTO workflows (name, description, current_version)
       VALUES ($1, $2, 1)
       RETURNING *`,
      [input.name, input.description],
    );
    const workflow = created.rows[0];
    await client.query(
      `INSERT INTO workflow_versions (workflow_id, version, graph) VALUES ($1, 1, $2::jsonb)`,
      [workflow.id, JSON.stringify(input.graph)],
    );
    await client.query("COMMIT");
    return { ...mapWorkflow(workflow), graph: input.graph };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function updateWorkflow(
  db: Db,
  id: string,
  input: { name: string; description: string; enabled: boolean; graph: WorkflowGraph },
): Promise<WorkflowRecord | null> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query(`SELECT * FROM workflows WHERE id = $1 FOR UPDATE`, [id]);
    if (!current.rows[0]) {
      await client.query("ROLLBACK");
      return null;
    }
    const currentGraph = await client.query(
      `SELECT graph FROM workflow_versions WHERE workflow_id = $1 AND version = $2`,
      [id, current.rows[0].current_version],
    );
    const unchanged =
      current.rows[0].name === input.name &&
      current.rows[0].description === input.description &&
      Boolean(current.rows[0].enabled) === input.enabled &&
      canonicalJson(currentGraph.rows[0]?.graph) === canonicalJson(input.graph);
    if (unchanged) {
      await client.query("COMMIT");
      return { ...mapWorkflow(current.rows[0]), graph: input.graph };
    }
    const nextVersion = Number(current.rows[0].current_version) + 1;
    const updated = await client.query(
      `UPDATE workflows
       SET name = $2, description = $3, enabled = $4, current_version = $5, updated_at = now()
       WHERE id = $1
       RETURNING *`,
      [id, input.name, input.description, input.enabled, nextVersion],
    );
    await client.query(
      `INSERT INTO workflow_versions (workflow_id, version, graph) VALUES ($1, $2, $3::jsonb)`,
      [id, nextVersion, JSON.stringify(input.graph)],
    );
    await client.query("COMMIT");
    return { ...mapWorkflow(updated.rows[0]), graph: input.graph };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function deleteWorkflow(db: Db, id: string): Promise<boolean> {
  const result = await db.query(`DELETE FROM workflows WHERE id = $1`, [id]);
  return (result.rowCount ?? 0) > 0;
}

export async function insertRun(
  db: Db | DbClient,
  input: {
    workflowId: string;
    workflowVersion: number;
    triggerType: string;
    status: string;
    payload: Record<string, unknown>;
    idempotencyKey?: string | null;
  },
): Promise<RunRecord> {
  const result = await db.query(
    `INSERT INTO workflow_runs (workflow_id, workflow_version, trigger_type, status, input, idempotency_key)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING *`,
    [
      input.workflowId,
      input.workflowVersion,
      input.triggerType,
      input.status,
      JSON.stringify(input.payload),
      input.idempotencyKey ?? null,
    ],
  );
  if (!result.rows[0]) {
    const existing = await db.query(`SELECT * FROM workflow_runs WHERE idempotency_key = $1`, [
      input.idempotencyKey,
    ]);
    if (!existing.rows[0]) {
      throw new Error("Run insert conflicted but the existing row was not found.");
    }
    return mapRun(existing.rows[0]);
  }
  return mapRun(result.rows[0]);
}

export async function markRunStarted(db: Db, runId: string): Promise<void> {
  await db.query(
    `UPDATE workflow_runs SET status = 'running', started_at = now() WHERE id = $1`,
    [runId],
  );
}

export async function finishRun(
  db: Db,
  runId: string,
  result: { status: string; output: Record<string, unknown>; error?: string },
): Promise<void> {
  await db.query(
    `UPDATE workflow_runs
     SET status = $2, output = $3::jsonb, error = $4, finished_at = now()
     WHERE id = $1`,
    [runId, result.status, JSON.stringify(result.output), result.error ?? null],
  );
}

export async function insertStep(db: Db, runId: string, step: EngineStep): Promise<string> {
  const result = await db.query(
    `INSERT INTO run_steps (run_id, node_id, node_type, node_label, status, attempt, input, output, error, finished_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, now())
     RETURNING id`,
    [
      runId,
      step.nodeId,
      step.nodeType,
      step.nodeLabel,
      step.status,
      step.attempt,
      JSON.stringify(step.input),
      step.output ? JSON.stringify(step.output) : null,
      step.error ?? null,
    ],
  );
  return String(result.rows[0].id);
}

export async function insertLog(
  db: Db,
  runId: string,
  entry: EngineLog,
  stepId?: string | null,
): Promise<void> {
  await db.query(
    `INSERT INTO run_logs (run_id, step_id, level, message, data)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [runId, stepId ?? null, entry.level, entry.message, entry.data ? JSON.stringify(entry.data) : null],
  );
}

export async function listRuns(db: Db, workflowId?: string): Promise<RunRecord[]> {
  const result = workflowId
    ? await db.query(
        `SELECT r.*, w.name AS workflow_name
         FROM workflow_runs r
         JOIN workflows w ON w.id = r.workflow_id
         WHERE r.workflow_id = $1
         ORDER BY r.created_at DESC
         LIMIT 200`,
        [workflowId],
      )
    : await db.query(
        `SELECT r.*, w.name AS workflow_name
         FROM workflow_runs r
         JOIN workflows w ON w.id = r.workflow_id
         ORDER BY r.created_at DESC
         LIMIT 200`,
      );
  return result.rows.map(mapRun);
}

export async function getRun(db: Db, id: string): Promise<RunRecord | null> {
  const result = await db.query(
    `SELECT r.*, w.name AS workflow_name
     FROM workflow_runs r
     JOIN workflows w ON w.id = r.workflow_id
     WHERE r.id = $1`,
    [id],
  );
  return result.rows[0] ? mapRun(result.rows[0]) : null;
}

export async function getRunSteps(db: Db, runId: string) {
  const result = await db.query(
    `SELECT * FROM run_steps WHERE run_id = $1 ORDER BY started_at, attempt`,
    [runId],
  );
  return result.rows.map((row) => ({
    id: String(row.id),
    nodeId: String(row.node_id),
    nodeType: String(row.node_type),
    nodeLabel: String(row.node_label),
    status: String(row.status),
    attempt: Number(row.attempt),
    input: row.input,
    output: row.output,
    error: row.error,
    startedAt: new Date(String(row.started_at)).toISOString(),
    finishedAt: row.finished_at ? new Date(String(row.finished_at)).toISOString() : null,
  }));
}

export async function getRunLogs(db: Db, runId: string) {
  const result = await db.query(`SELECT * FROM run_logs WHERE run_id = $1 ORDER BY id`, [runId]);
  return result.rows.map((row) => ({
    id: Number(row.id),
    stepId: row.step_id ? String(row.step_id) : null,
    level: String(row.level),
    message: String(row.message),
    data: row.data,
    createdAt: new Date(String(row.created_at)).toISOString(),
  }));
}

export async function insertNotification(
  db: Db,
  input: { workflowId: string; runId: string; title: string; body: string },
): Promise<void> {
  await db.query(
    `INSERT INTO notifications (workflow_id, run_id, title, body) VALUES ($1, $2, $3, $4)`,
    [input.workflowId, input.runId, input.title, input.body],
  );
}

export async function listNotifications(db: Db) {
  const result = await db.query(`SELECT * FROM notifications ORDER BY created_at DESC LIMIT 100`);
  return result.rows.map((row) => ({
    id: String(row.id),
    workflowId: row.workflow_id ? String(row.workflow_id) : null,
    runId: row.run_id ? String(row.run_id) : null,
    title: String(row.title),
    body: String(row.body),
    read: Boolean(row.read),
    createdAt: new Date(String(row.created_at)).toISOString(),
  }));
}

export async function markNotificationRead(db: Db, id: string): Promise<void> {
  await db.query(`UPDATE notifications SET read = TRUE WHERE id = $1`, [id]);
}

export async function enqueueJob(
  db: Db | DbClient,
  input: { kind: string; payload: Record<string, unknown>; runAt?: Date },
): Promise<string> {
  const result = await db.query(
    `INSERT INTO jobs (kind, payload, status, run_at)
     VALUES ($1, $2::jsonb, 'pending', $3)
     RETURNING id`,
    [input.kind, JSON.stringify(input.payload), input.runAt ?? new Date()],
  );
  return String(result.rows[0].id);
}

export async function claimJob(db: Db, workerId: string) {
  const result = await db.query(
    `UPDATE jobs
     SET status = 'running', locked_at = now(), locked_by = $1, attempts = attempts + 1, updated_at = now()
     WHERE id = (
       SELECT id FROM jobs
       WHERE status = 'pending' AND run_at <= now()
       ORDER BY run_at
       FOR UPDATE SKIP LOCKED
       LIMIT 1
     )
     RETURNING *`,
    [workerId],
  );
  return result.rows[0] ?? null;
}

export async function completeJob(db: Db, id: string): Promise<void> {
  await db.query(
    `UPDATE jobs SET status = 'succeeded', updated_at = now(), last_error = NULL WHERE id = $1`,
    [id],
  );
}

export async function failJob(db: Db, id: string, error: string): Promise<void> {
  await db.query(
    `UPDATE jobs SET status = 'failed', updated_at = now(), last_error = $2 WHERE id = $1`,
    [id, error],
  );
}

export async function upsertSchedule(
  db: Db,
  input: {
    workflowId: string;
    mode: string;
    intervalSeconds: number | null;
    dailyAtUtc: string | null;
    enabled: boolean;
    nextRunAt: Date;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO schedules (workflow_id, mode, interval_seconds, daily_at_utc, enabled, next_run_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, now())
     ON CONFLICT (workflow_id) DO UPDATE SET
       mode = EXCLUDED.mode,
       interval_seconds = EXCLUDED.interval_seconds,
       daily_at_utc = EXCLUDED.daily_at_utc,
       enabled = EXCLUDED.enabled,
       next_run_at = EXCLUDED.next_run_at,
       updated_at = now()`,
    [
      input.workflowId,
      input.mode,
      input.intervalSeconds,
      input.dailyAtUtc,
      input.enabled,
      input.nextRunAt.toISOString(),
    ],
  );
}

export async function deleteSchedule(db: Db, workflowId: string): Promise<void> {
  await db.query(`DELETE FROM schedules WHERE workflow_id = $1`, [workflowId]);
}

export async function listDueSchedules(db: Db, now: Date) {
  const result = await db.query(
    `SELECT s.*, w.enabled AS workflow_enabled, w.current_version
     FROM schedules s
     JOIN workflows w ON w.id = s.workflow_id
     WHERE s.enabled = TRUE AND w.enabled = TRUE AND s.next_run_at <= $1
     ORDER BY s.next_run_at
     FOR UPDATE OF s SKIP LOCKED`,
    [now.toISOString()],
  );
  return result.rows;
}

export async function markScheduleFired(
  db: Db,
  workflowId: string,
  lastRunAt: Date,
  nextRunAt: Date,
): Promise<void> {
  await db.query(
    `UPDATE schedules
     SET last_run_at = $2, next_run_at = $3, updated_at = now()
     WHERE workflow_id = $1`,
    [workflowId, lastRunAt.toISOString(), nextRunAt.toISOString()],
  );
}

export async function getSchedule(db: Db, workflowId: string) {
  const result = await db.query(`SELECT * FROM schedules WHERE workflow_id = $1`, [workflowId]);
  return result.rows[0] ?? null;
}
