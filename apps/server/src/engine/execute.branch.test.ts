import { createNode, CURRENT_SCHEMA_VERSION, type WorkflowGraph } from "@helmsman/schema";
import { describe, expect, it } from "vitest";
import { executeWorkflow } from "./execute.js";
import type { EngineLog } from "./types.js";

function branchGraph(): WorkflowGraph {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    nodes: [
      createNode("trigger.manual", "t1"),
      {
        ...createNode("logic.condition", "c1"),
        config: { field: "amount", operator: "gte", value: 100 },
      },
      {
        ...createNode("action.notify", "yes"),
        config: { title: "High value", body: "Amount {{payload.amount}}" },
      },
      {
        ...createNode("action.log", "no"),
        config: { message: "Amount {{payload.amount}} is below the threshold", level: "info" },
      },
    ],
    edges: [
      { id: "e1", source: "t1", target: "c1", sourceHandle: "out" },
      { id: "e2", source: "c1", target: "yes", sourceHandle: "true" },
      { id: "e3", source: "c1", target: "no", sourceHandle: "false" },
    ],
  };
}

describe("conditions, retries, and failure handling", () => {
  it("takes the true branch when the condition matches", async () => {
    const logs: EngineLog[] = [];
    const notices: string[] = [];
    const result = await executeWorkflow({
      graph: branchGraph(),
      input: { amount: 140 },
      delayMaxMs: 1000,
      adapters: {
        sleep: async () => undefined,
        http: async () => ({ status: 200, headers: {}, body: "" }),
        notify: async ({ title }) => {
          notices.push(title);
        },
        log: async (entry) => {
          logs.push(entry);
        },
      },
    });
    expect(result.status).toBe("succeeded");
    expect(result.steps.map((step) => step.nodeId)).toEqual(["t1", "c1", "yes"]);
    expect(notices).toEqual(["High value"]);
  });

  it("takes the false branch when the condition does not match", async () => {
    const logs: EngineLog[] = [];
    const result = await executeWorkflow({
      graph: branchGraph(),
      input: { amount: 20 },
      delayMaxMs: 1000,
      adapters: {
        sleep: async () => undefined,
        http: async () => ({ status: 200, headers: {}, body: "" }),
        notify: async () => undefined,
        log: async (entry) => {
          logs.push(entry);
        },
      },
    });
    expect(result.status).toBe("succeeded");
    expect(result.steps.map((step) => step.nodeId)).toEqual(["t1", "c1", "no"]);
    expect(logs.some((entry) => entry.message.includes("below the threshold"))).toBe(true);
  });

  it("retries a failing action and records every attempt", async () => {
    let calls = 0;
    const logs: EngineLog[] = [];
    const graph: WorkflowGraph = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      nodes: [
        createNode("trigger.manual", "t1"),
        {
          ...createNode("action.http", "http1"),
          retry: { maxAttempts: 3, backoffMs: 1 },
          config: {
            method: "GET",
            url: "http://127.0.0.1:8787/demo/flaky",
            headers: {},
            body: "",
            timeoutMs: 1000,
          },
        },
      ],
      edges: [{ id: "e1", source: "t1", target: "http1", sourceHandle: "out" }],
    };

    const result = await executeWorkflow({
      graph,
      input: {},
      delayMaxMs: 1000,
      adapters: {
        sleep: async () => undefined,
        http: async () => {
          calls += 1;
          if (calls < 3) throw new Error("temporary upstream failure");
          return { status: 200, headers: {}, body: "{\"ok\":true}" };
        },
        notify: async () => undefined,
        log: async (entry) => {
          logs.push(entry);
        },
      },
    });

    expect(result.status).toBe("succeeded");
    expect(calls).toBe(3);
    expect(result.steps.filter((step) => step.nodeId === "http1").map((step) => step.status)).toEqual([
      "failed",
      "failed",
      "succeeded",
    ]);
    expect(logs.filter((entry) => entry.message.includes("failed on attempt")).length).toBe(2);
  });

  it("marks the run failed after the documented retry budget is exhausted", async () => {
    let calls = 0;
    const graph: WorkflowGraph = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      nodes: [
        createNode("trigger.manual", "t1"),
        {
          ...createNode("action.http", "http1"),
          retry: { maxAttempts: 3, backoffMs: 1 },
          onError: "fail",
          config: {
            method: "GET",
            url: "http://127.0.0.1:8787/demo/flaky",
            headers: {},
            body: "",
            timeoutMs: 1000,
          },
        },
      ],
      edges: [{ id: "e1", source: "t1", target: "http1", sourceHandle: "out" }],
    };

    const result = await executeWorkflow({
      graph,
      input: {},
      delayMaxMs: 1000,
      adapters: {
        sleep: async () => undefined,
        http: async () => {
          calls += 1;
          throw new Error("still failing");
        },
        notify: async () => undefined,
        log: async () => undefined,
      },
    });

    expect(calls).toBe(3);
    expect(result.status).toBe("failed");
    expect(result.error).toContain("still failing");
  });

  it("continues after a failed step when onError is continue", async () => {
    const graph: WorkflowGraph = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      nodes: [
        createNode("trigger.manual", "t1"),
        {
          ...createNode("action.http", "http1"),
          retry: { maxAttempts: 1, backoffMs: 0 },
          onError: "continue",
          config: {
            method: "GET",
            url: "http://127.0.0.1:8787/demo/flaky",
            headers: {},
            body: "",
            timeoutMs: 1000,
          },
        },
        {
          ...createNode("action.log", "log1"),
          config: { message: "continued after failure", level: "warn" },
        },
      ],
      edges: [
        { id: "e1", source: "t1", target: "http1", sourceHandle: "out" },
        { id: "e2", source: "http1", target: "log1", sourceHandle: "out" },
      ],
    };

    const logs: EngineLog[] = [];
    const result = await executeWorkflow({
      graph,
      input: {},
      delayMaxMs: 1000,
      adapters: {
        sleep: async () => undefined,
        http: async () => {
          throw new Error("optional call failed");
        },
        notify: async () => undefined,
        log: async (entry) => {
          logs.push(entry);
        },
      },
    });

    expect(result.status).toBe("succeeded");
    expect(result.steps.map((step) => step.nodeId)).toEqual(["t1", "http1", "log1"]);
    expect(logs.some((entry) => entry.message.includes("continued after failure"))).toBe(true);
  });
});
