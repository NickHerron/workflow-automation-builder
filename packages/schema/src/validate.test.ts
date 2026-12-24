import { describe, expect, it } from "vitest";
import { createNode } from "./defaults.js";
import { interpolate, setPath } from "./paths.js";
import { CURRENT_SCHEMA_VERSION, type WorkflowGraph } from "./types.js";
import { validateWorkflowGraph } from "./validate.js";
import { migrateGraph } from "./versioning.js";

function linearGraph(): WorkflowGraph {
  const trigger = createNode("trigger.manual", "t1", { x: 0, y: 0 });
  const transform = createNode("action.transform", "a1", { x: 240, y: 0 });
  const notify = createNode("action.notify", "a2", { x: 480, y: 0 });
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    nodes: [trigger, transform, notify],
    edges: [
      { id: "e1", source: "t1", target: "a1", sourceHandle: "out" },
      { id: "e2", source: "a1", target: "a2", sourceHandle: "out" },
    ],
  };
}

describe("workflow schema validation", () => {
  it("accepts a linear manual workflow", () => {
    const result = validateWorkflowGraph(linearGraph());
    expect(result.ok).toBe(true);
  });

  it("rejects unknown node types", () => {
    const graph = linearGraph() as unknown as { nodes: Array<{ type: string }> };
    graph.nodes[1]!.type = "action.code";
    const result = validateWorkflowGraph(graph);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((issue) => issue.message.toLowerCase().includes("invalid"))).toBe(true);
    }
  });

  it("rejects dangling edges", () => {
    const graph = linearGraph();
    graph.edges.push({ id: "e3", source: "a2", target: "missing", sourceHandle: "out" });
    const result = validateWorkflowGraph(graph);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((issue) => issue.message.includes("does not exist"))).toBe(true);
    }
  });

  it("rejects cycles", () => {
    const graph = linearGraph();
    graph.edges.push({ id: "e3", source: "a2", target: "a1", sourceHandle: "out" });
    const result = validateWorkflowGraph(graph);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((issue) => issue.message.includes("Cycles are illegal"))).toBe(true);
    }
  });

  it("rejects unreachable nodes", () => {
    const graph = linearGraph();
    graph.nodes.push(createNode("action.log", "orphan", { x: 0, y: 200 }));
    const result = validateWorkflowGraph(graph);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((issue) => issue.message.includes("not reachable"))).toBe(true);
    }
  });

  it("requires true and false handles on conditions", () => {
    const trigger = createNode("trigger.manual", "t1");
    const condition = createNode("logic.condition", "c1");
    const yes = createNode("action.notify", "yes");
    const no = createNode("action.log", "no");
    const graph: WorkflowGraph = {
      schemaVersion: 1,
      nodes: [trigger, condition, yes, no],
      edges: [
        { id: "e1", source: "t1", target: "c1", sourceHandle: "out" },
        { id: "e2", source: "c1", target: "yes", sourceHandle: "out" },
        { id: "e3", source: "c1", target: "no", sourceHandle: "false" },
      ],
    };
    const result = validateWorkflowGraph(graph);
    expect(result.ok).toBe(false);
  });

  it("accepts a branched condition workflow", () => {
    const trigger = createNode("trigger.manual", "t1");
    const condition = createNode("logic.condition", "c1");
    const yes = createNode("action.notify", "yes");
    const no = createNode("action.log", "no");
    const graph: WorkflowGraph = {
      schemaVersion: 1,
      nodes: [trigger, condition, yes, no],
      edges: [
        { id: "e1", source: "t1", target: "c1", sourceHandle: "out" },
        { id: "e2", source: "c1", target: "yes", sourceHandle: "true" },
        { id: "e3", source: "c1", target: "no", sourceHandle: "false" },
      ],
    };
    expect(validateWorkflowGraph(graph).ok).toBe(true);
  });
});

describe("schema versioning", () => {
  it("migrates a version 0 draft that used version instead of schemaVersion", () => {
    const current = linearGraph();
    const legacy = {
      version: 0,
      nodes: current.nodes,
      edges: current.edges,
    };
    const migrated = migrateGraph(legacy);
    expect(migrated.schemaVersion).toBe(1);
    expect(validateWorkflowGraph(legacy).ok).toBe(true);
  });

  it("rejects a future schema version", () => {
    const graph = { ...linearGraph(), schemaVersion: 99 };
    const result = validateWorkflowGraph(graph);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues[0]?.message).toContain("newer");
    }
  });
});

describe("payload helpers", () => {
  it("sets nested fields and interpolates templates", () => {
    const payload = setPath({ order: { id: "A-1" } }, "order.status", "ready");
    expect(payload).toEqual({ order: { id: "A-1", status: "ready" } });
    expect(interpolate("Order {{payload.order.id}} is {{payload.order.status}}", payload)).toBe(
      "Order A-1 is ready",
    );
  });
});
