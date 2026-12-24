import { createNode, CURRENT_SCHEMA_VERSION, type WorkflowGraph } from "@helmsman/schema";
import { describe, expect, it } from "vitest";
import { executeWorkflow } from "./execute.js";
import type { EngineLog } from "./types.js";

function adapters(logs: EngineLog[]) {
  return {
    sleep: async () => undefined,
    http: async () => ({ status: 200, headers: {}, body: "{\"ok\":true}" }),
    notify: async () => undefined,
    log: async (entry: EngineLog) => {
      logs.push(entry);
    },
  };
}

function linearGraph(): WorkflowGraph {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    nodes: [
      createNode("trigger.manual", "t1"),
      {
        ...createNode("action.transform", "a1"),
        config: { assignments: [{ path: "greeting", value: "Hello {{payload.name}}" }] },
      },
      {
        ...createNode("action.log", "a2"),
        config: { message: "{{payload.greeting}}", level: "info" },
      },
    ],
    edges: [
      { id: "e1", source: "t1", target: "a1", sourceHandle: "out" },
      { id: "e2", source: "a1", target: "a2", sourceHandle: "out" },
    ],
  };
}

describe("linear execution engine", () => {
  it("walks a linear workflow, transforms the payload, and writes logs", async () => {
    const logs: EngineLog[] = [];
    const result = await executeWorkflow({
      graph: linearGraph(),
      input: { name: "Nicholas" },
      delayMaxMs: 1000,
      allowConditions: false,
      allowRetries: false,
      adapters: adapters(logs),
    });

    expect(result.status).toBe("succeeded");
    expect(result.output.greeting).toBe("Hello Nicholas");
    expect(result.steps.map((step) => step.nodeId)).toEqual(["t1", "a1", "a2"]);
    expect(logs.some((entry) => entry.message.includes("Hello Nicholas"))).toBe(true);
    expect(logs.some((entry) => entry.message === "Run succeeded")).toBe(true);
  });

  it("fails a linear run when an action throws", async () => {
    const logs: EngineLog[] = [];
    const graph = linearGraph();
    graph.nodes.push({
      ...createNode("action.http", "a3"),
      config: {
        method: "GET",
        url: "http://127.0.0.1:9/missing",
        headers: {},
        body: "",
        timeoutMs: 200,
      },
    });
    graph.edges.push({ id: "e3", source: "a2", target: "a3", sourceHandle: "out" });

    const result = await executeWorkflow({
      graph,
      input: { name: "Nicholas" },
      delayMaxMs: 1000,
      allowConditions: false,
      allowRetries: false,
      adapters: {
        ...adapters(logs),
        http: async () => {
          throw new Error("connection refused");
        },
      },
    });

    expect(result.status).toBe("failed");
    expect(result.error).toContain("connection refused");
    expect(logs.some((entry) => entry.level === "error")).toBe(true);
  });
});
