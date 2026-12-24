import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";
import { createPool, type Db } from "./db.js";
import { migrate } from "./migrate.js";
import { seed } from "./seed.js";
import { listRuns, listWorkflows } from "./store.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  "postgres://workflow:workflow@127.0.0.1:5432/workflow_automation_test";

describe("demo seed", () => {
  let db: Db;

  beforeAll(async () => {
    process.env.DATABASE_URL = databaseUrl;
    db = createPool(databaseUrl);
    await migrate(db);
    await db.query(
      "TRUNCATE notifications, run_logs, run_steps, workflow_runs, jobs, schedules, workflow_versions, workflows CASCADE",
    );
  });

  afterAll(async () => {
    await db.end();
  });

  it("loads the demo workflows and records one completed run", async () => {
    await seed();
    const workflows = await listWorkflows(db);
    expect(workflows.map((item) => item.name).sort()).toEqual(
      [
        "High-value branch",
        "Minute heartbeat",
        "Order ready notice",
        "Retry a flaky loopback call",
      ].sort(),
    );
    const runs = await listRuns(db);
    expect(runs.some((run) => run.status === "succeeded")).toBe(true);
  });
});
