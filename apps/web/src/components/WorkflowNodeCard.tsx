import { Handle, Position, type NodeProps } from "@xyflow/react";
import { NODE_CATALOG } from "@helmsman/schema";
import type { FlowNode } from "../graph/roundtrip";

export function WorkflowNodeCard({ data, selected }: NodeProps<FlowNode>) {
  const node = data.workflowNode;
  const group = NODE_CATALOG[node.type].group;
  return (
    <div className={`workflow-node ${group}`} style={{ outline: selected ? "2px solid #9a4d24" : undefined }}>
      {group !== "trigger" && <Handle type="target" position={Position.Left} />}
      <div className="kind">{NODE_CATALOG[node.type].title}</div>
      <strong>{node.label}</strong>
      {node.type === "logic.condition" ? (
        <>
          <Handle type="source" id="true" position={Position.Right} style={{ top: "35%" }} />
          <Handle type="source" id="false" position={Position.Right} style={{ top: "70%" }} />
        </>
      ) : (
        <Handle type="source" id="out" position={Position.Right} />
      )}
    </div>
  );
}
