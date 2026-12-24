import { createNode, CURRENT_SCHEMA_VERSION } from "@helmsman/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createPool, type Db } from "./db.js";
import { migrate } from "./migrate.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  "postgres://workflow:workflow@127.0.0.1:5432/workflow_automation_test";

describe("branch and retry API", () => {
  let db: Db;
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    db = createPool(databaseUrl);
    await migrate(db);
    app = await buildApp(db, loadConfig({ databaseUrl }), { inlineRuns: true });
    await app.listen({ host: "127.0.0.1", port: 8791 });
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it("records the false branch path in run history", async () => {
    const graph = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      nodes: [
        createNode("trigger.manual", "t1"),
        {
          ...createNode("logic.condition", "c1"),
          config: { field: "priority", operator: "eq", value: "high" },
        },
        createNode("action.notify", "yes"),
        createNode("action.log", "no"),
      ],
      edges: [
        { id: "e1", source: "t1", target: "c1", sourceHandle: "out" },
        { id: "e2", source: "c1", target: "yes", sourceHandle: "true" },
        { id: "e3", source: "c1", target: "no", sourceHandle: "false" },
      ],
    };

    const created = await app.inject({
      method: "POST",
      url: "/api/workflows",
      payload: { name: "Branch demo", graph },
    });
    const workflowId = created.json().workflow.id as string;
    const ran = await app.inject({
      method: "POST",
      url: `/api/workflows/${workflowId}/runs`,
      payload: { payload: { priority: "low" } },
    });
    expect(ran.json().run.status).toBe("succeeded");
    const detail = await app.inject({ method: "GET", url: `/api/runs/${ran.json().run.id}` });
    const nodeIds = detail.json().steps.map((step: { nodeId: string }) => step.nodeId);
    expect(nodeIds).toEqual(["t1", "c1", "no"]);
  });

  it("retries a localhost flaky endpoint and stores each attempt", async () => {
    await app.inject({ method: "POST", url: "/demo/flaky/reset" });
    const graph = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      nodes: [
        createNode("trigger.manual", "t1"),
        {
          ...createNode("action.http", "http1"),
          retry: { maxAttempts: 3, backoffMs: 10 },
          config: {
            method: "GET",
            url: "http://127.0.0.1:8791/demo/flaky?key=retry-api&failUntil=2",
            headers: {},
            body: "",
            timeoutMs: 2000,
          },
        },
      ],
      edges: [{ id: "e1", source: "t1", target: "http1", sourceHandle: "out" }],
    };
    const created = await app.inject({
      method: "POST",
      url: "/api/workflows",
      payload: { name: "Retry demo", graph },
    });
    const ran = await app.inject({
      method: "POST",
      url: `/api/workflows/${created.json().workflow.id}/runs`,
      payload: {},
    });
    expect(ran.json().run.status).toBe("succeeded");
    const detail = await app.inject({ method: "GET", url: `/api/runs/${ran.json().run.id}` });
    const attempts = detail.json().steps.filter((step: { nodeId: string }) => step.nodeId === "http1");
    expect(attempts.map((step: { status: string }) => step.status)).toEqual([
      "failed",
      "failed",
      "succeeded",
    ]);
  });
});
