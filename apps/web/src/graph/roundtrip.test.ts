import { createNode, CURRENT_SCHEMA_VERSION, validateWorkflowGraph, type WorkflowGraph } from "@helmsman/schema";
import { describe, expect, it } from "vitest";
import { flowToGraph, graphToFlow } from "./roundtrip";

const sample: WorkflowGraph = {
  schemaVersion: CURRENT_SCHEMA_VERSION,
  nodes: [
    createNode("trigger.manual", "t1", { x: 40, y: 80 }),
    createNode("logic.condition", "c1", { x: 280, y: 80 }),
    createNode("action.notify", "yes", { x: 540, y: 20 }),
    createNode("action.log", "no", { x: 540, y: 160 }),
  ],
  edges: [
    { id: "e1", source: "t1", target: "c1", sourceHandle: "out" },
    { id: "e2", source: "c1", target: "yes", sourceHandle: "true" },
    { id: "e3", source: "c1", target: "no", sourceHandle: "false" },
  ],
};

describe("editor graph round-trip", () => {
  it("preserves nodes, positions, and connections through the canvas model", () => {
    const flow = graphToFlow(sample);
    flow.nodes[1]!.position = { x: 300, y: 90 };
    const restored = flowToGraph(flow.nodes, flow.edges);
    expect(restored.nodes.map((node) => node.id)).toEqual(sample.nodes.map((node) => node.id));
    expect(restored.edges).toEqual(sample.edges);
    expect(restored.nodes[1]?.position).toEqual({ x: 300, y: 90 });
    expect(validateWorkflowGraph(restored).ok).toBe(true);
  });
});
