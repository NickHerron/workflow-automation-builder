import { createNode, CURRENT_SCHEMA_VERSION } from "@helmsman/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createPool, type Db } from "./db.js";
import { migrate } from "./migrate.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  "postgres://workflow:workflow@127.0.0.1:5432/workflow_automation_test";

describe("linear workflow API", () => {
  let db: Db;
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    db = createPool(databaseUrl);
    await migrate(db);
    await db.query(
      "TRUNCATE notifications, run_logs, run_steps, workflow_runs, jobs, schedules, workflow_versions, workflows CASCADE",
    );
    app = await buildApp(db, loadConfig({ databaseUrl }), { inlineRuns: true });
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it("saves a linear workflow, runs it, and stores logs", async () => {
    const graph = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      nodes: [
        createNode("trigger.manual", "t1"),
        {
          ...createNode("action.transform", "a1"),
          config: { assignments: [{ path: "status", value: "ready" }] },
        },
        createNode("action.notify", "a2"),
      ],
      edges: [
        { id: "e1", source: "t1", target: "a1", sourceHandle: "out" },
        { id: "e2", source: "a1", target: "a2", sourceHandle: "out" },
      ],
    };

    const created = await app.inject({
      method: "POST",
      url: "/api/workflows",
      payload: { name: "Linear demo", description: "Milestone 2", graph },
    });
    expect(created.statusCode).toBe(200);
    const workflowId = created.json().workflow.id as string;

    const ran = await app.inject({
      method: "POST",
      url: `/api/workflows/${workflowId}/runs`,
      payload: { payload: { orderId: "A-19" } },
    });
    expect(ran.statusCode).toBe(200);
    expect(ran.json().run.status).toBe("succeeded");

    const detail = await app.inject({ method: "GET", url: `/api/runs/${ran.json().run.id}` });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().logs.length).toBeGreaterThan(0);
    expect(detail.json().steps.length).toBeGreaterThan(1);
    expect(detail.json().run.output.status).toBe("ready");
  });
});
