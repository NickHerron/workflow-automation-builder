import { createNode, CURRENT_SCHEMA_VERSION } from "@helmsman/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createPool, type Db } from "./db.js";
import { migrate } from "./migrate.js";
import { computeNextRunAt } from "./schedule.js";
import { fireDueSchedules, processOneJob } from "./worker.js";
import { getSchedule, listRuns } from "./store.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  "postgres://workflow:workflow@127.0.0.1:5432/workflow_automation_test";

describe("schedule calculation", () => {
  it("advances an interval from the due timestamp", () => {
    const from = new Date("2026-12-24T01:00:00.000Z");
    const next = computeNextRunAt({ mode: "interval", intervalSeconds: 60, dailyAtUtc: null }, from);
    expect(next.toISOString()).toBe("2026-12-24T01:01:00.000Z");
  });

  it("rolls a daily UTC time to the next day when it has already passed", () => {
    const from = new Date("2026-12-24T15:00:00.000Z");
    const next = computeNextRunAt({ mode: "daily", intervalSeconds: null, dailyAtUtc: "09:30" }, from);
    expect(next.toISOString()).toBe("2026-12-25T09:30:00.000Z");
  });
});

describe("scheduler firing", () => {
  let db: Db;
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    db = createPool(databaseUrl);
    await migrate(db);
    await db.query(
      "TRUNCATE notifications, run_logs, run_steps, workflow_runs, jobs, schedules, workflow_versions, workflows CASCADE",
    );
    app = await buildApp(db, loadConfig({ databaseUrl }), { inlineRuns: false });
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it("fires a due workflow once and does not double-enqueue the same due time", async () => {
    const graph = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      nodes: [
        {
          ...createNode("trigger.schedule", "t1"),
          config: {
            mode: "interval",
            intervalSeconds: 60,
            defaultPayload: { source: "schedule" },
          },
        },
        createNode("action.log", "a1"),
      ],
      edges: [{ id: "e1", source: "t1", target: "a1", sourceHandle: "out" }],
    };

    const created = await app.inject({
      method: "POST",
      url: "/api/workflows",
      payload: { name: "Scheduled heartbeat", graph },
    });
    const workflowId = created.json().workflow.id as string;

    await db.query(`UPDATE schedules SET next_run_at = $2 WHERE workflow_id = $1`, [
      workflowId,
      "2026-12-24T02:00:00.000Z",
    ]);

    const first = await fireDueSchedules(db, new Date("2026-12-24T02:00:00.000Z"));
    const second = await fireDueSchedules(db, new Date("2026-12-24T02:00:00.000Z"));
    expect(first).toBe(1);
    expect(second).toBe(0);

    const runs = await listRuns(db, workflowId);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.triggerType).toBe("schedule");
    expect(runs[0]?.idempotencyKey).toBe(`schedule:${workflowId}:2026-12-24T02:00:00.000Z`);

    const processed = await processOneJob(db, "test-worker");
    expect(processed).toBe(true);
    const finished = await listRuns(db, workflowId);
    expect(finished[0]?.status).toBe("succeeded");

    const schedule = await getSchedule(db, workflowId);
    expect(new Date(String(schedule.next_run_at)).toISOString()).toBe("2026-12-24T02:01:00.000Z");
  });

  it("queues a manual run for the worker instead of executing inline", async () => {
    const graph = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      nodes: [createNode("trigger.manual", "t1"), createNode("action.log", "a1")],
      edges: [{ id: "e1", source: "t1", target: "a1", sourceHandle: "out" }],
    };
    const created = await app.inject({
      method: "POST",
      url: "/api/workflows",
      payload: { name: "Manual queue", graph },
    });
    const ran = await app.inject({
      method: "POST",
      url: `/api/workflows/${created.json().workflow.id}/runs`,
      payload: {},
    });
    expect(ran.json().run.status).toBe("queued");
    await processOneJob(db, "test-worker");
    const detail = await app.inject({ method: "GET", url: `/api/runs/${ran.json().run.id}` });
    expect(detail.json().run.status).toBe("succeeded");
  });
});
