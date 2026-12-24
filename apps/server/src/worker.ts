import { loadConfig } from "./config.js";
import { createPool, withTransaction, type Db } from "./db.js";
import { migrate } from "./migrate.js";
import { createAndMaybeQueueRun, executeStoredRun } from "./runner.js";
import { computeNextRunAt, scheduleIdempotencyKey } from "./schedule.js";
import {
  claimJob,
  completeJob,
  enqueueJob,
  failJob,
  listDueSchedules,
  markScheduleFired,
} from "./store.js";

export async function fireDueSchedules(db: Db, now = new Date()): Promise<number> {
  return withTransaction(db, async (client) => {
    const due = await listDueSchedules(client as unknown as Db, now);
    let fired = 0;
    for (const row of due) {
      const workflowId = String(row.workflow_id);
      const dueAt = new Date(String(row.next_run_at));
      const key = scheduleIdempotencyKey(workflowId, dueAt);
      const run = await createAndMaybeQueueRun(client as unknown as Db, {
        workflowId,
        triggerType: "schedule",
        idempotencyKey: key,
      });
      if (run.status === "queued") {
        const existingJob = await client.query(
          `SELECT 1 FROM jobs WHERE payload->>'runId' = $1 AND status IN ('pending', 'running')`,
          [run.id],
        );
        if ((existingJob.rowCount ?? 0) === 0) {
          await enqueueJob(client as unknown as Db, {
            kind: "execute_run",
            payload: { runId: run.id },
          });
          fired += 1;
        }
      }
      const next = computeNextRunAt(
        {
          mode: String(row.mode),
          intervalSeconds: row.interval_seconds === null ? null : Number(row.interval_seconds),
          dailyAtUtc: row.daily_at_utc ? String(row.daily_at_utc) : null,
        },
        dueAt,
      );
      await markScheduleFired(client as unknown as Db, workflowId, dueAt, next);
    }
    return fired;
  });
}

export async function processOneJob(db: Db, workerId: string, execute = executeStoredRun): Promise<boolean> {
  const config = loadConfig();
  const job = await claimJob(db, workerId);
  if (!job) return false;
  try {
    if (job.kind !== "execute_run") {
      throw new Error(`Unknown job kind ${job.kind}`);
    }
    const runId = String((job.payload as { runId: string }).runId);
    await execute(db, config, runId);
    await completeJob(db, String(job.id));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Job failed.";
    await failJob(db, String(job.id), message);
  }
  return true;
}

export async function runWorkerLoop(db: Db, signal: { stopped: boolean }): Promise<void> {
  const config = loadConfig();
  let lastSchedule = 0;
  while (!signal.stopped) {
    const now = Date.now();
    if (now - lastSchedule >= config.schedulerPollMs) {
      await fireDueSchedules(db, new Date());
      lastSchedule = now;
    }
    const worked = await processOneJob(db, config.workerId);
    if (!worked) {
      await new Promise((resolve) => setTimeout(resolve, config.workerPollMs));
    }
  }
}

const isDirectRun = process.argv[1]?.includes("worker");
if (isDirectRun) {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);
  await migrate(pool);
  const signal = { stopped: false };
  process.on("SIGINT", () => {
    signal.stopped = true;
  });
  process.on("SIGTERM", () => {
    signal.stopped = true;
  });
  console.log(`Helmsman worker ${config.workerId} started`);
  await runWorkerLoop(pool, signal);
  await pool.end();
}
