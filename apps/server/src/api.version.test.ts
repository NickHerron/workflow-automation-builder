import { createNode, CURRENT_SCHEMA_VERSION } from "@helmsman/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createPool, type Db } from "./db.js";
import { migrate } from "./migrate.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  "postgres://workflow:workflow@127.0.0.1:5432/workflow_automation_test";

describe("workflow versioning", () => {
  let db: Db;
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    db = createPool(databaseUrl);
    await migrate(db);
    app = await buildApp(db, loadConfig({ databaseUrl }), { inlineRuns: true });
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it("does not create a new version when a save changes nothing", async () => {
    const graph = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      nodes: [createNode("trigger.manual", "t1"), createNode("action.log", "a1")],
      edges: [{ id: "e1", source: "t1", target: "a1", sourceHandle: "out" }],
    };
    const created = await app.inject({
      method: "POST",
      url: "/api/workflows",
      payload: { name: "Stable version", description: "", graph },
    });
    const workflow = created.json().workflow;
    const saved = await app.inject({
      method: "PUT",
      url: `/api/workflows/${workflow.id}`,
      payload: {
        name: workflow.name,
        description: workflow.description,
        enabled: workflow.enabled,
        graph: workflow.graph,
      },
    });
    expect(saved.json().workflow.currentVersion).toBe(1);
  });
});
