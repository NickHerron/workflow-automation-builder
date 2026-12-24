import type { Edge, Node } from "@xyflow/react";
import {
  CURRENT_SCHEMA_VERSION,
  type NodeType,
  type WorkflowEdge,
  type WorkflowGraph,
  type WorkflowNode,
} from "@helmsman/schema";

export type FlowNodeData = {
  workflowNode: WorkflowNode;
};

export type FlowNode = Node<FlowNodeData>;
export type FlowEdge = Edge;

export function graphToFlow(graph: WorkflowGraph): { nodes: FlowNode[]; edges: FlowEdge[] } {
  return {
    nodes: graph.nodes.map((node) => ({
      id: node.id,
      type: "workflow",
      position: { ...node.position },
      data: { workflowNode: structuredClone(node) },
    })),
    edges: graph.edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourceHandle,
      label: edge.sourceHandle === "out" ? undefined : edge.sourceHandle,
    })),
  };
}

export function flowToGraph(nodes: FlowNode[], edges: FlowEdge[]): WorkflowGraph {
  const workflowNodes: WorkflowNode[] = nodes.map((node) => ({
    ...node.data.workflowNode,
    id: node.id,
    position: { x: node.position.x, y: node.position.y },
  }));

  const workflowEdges: WorkflowEdge[] = edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceHandle: (edge.sourceHandle as WorkflowEdge["sourceHandle"]) ?? "out",
  }));

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    nodes: workflowNodes,
    edges: workflowEdges,
  };
}

export function nextNodeId(type: NodeType, existing: string[]): string {
  const prefix = type.replace(".", "-");
  let index = 1;
  while (existing.includes(`${prefix}-${index}`)) index += 1;
  return `${prefix}-${index}`;
}
