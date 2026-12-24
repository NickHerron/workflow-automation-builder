import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  addEdge,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  NODE_CATALOG,
  NODE_TYPES,
  createNode,
  validateWorkflowGraph,
  type NodeType,
  type WorkflowNode,
} from "@helmsman/schema";
import { api } from "../api";
import { Inspector, parsePayload } from "../components/Inspector";
import { WorkflowNodeCard } from "../components/WorkflowNodeCard";
import { flowToGraph, graphToFlow, nextNodeId, type FlowEdge, type FlowNode } from "../graph/roundtrip";

const nodeTypes = { workflow: WorkflowNodeCard };

export function EditorPage() {
  return (
    <ReactFlowProvider>
      <EditorCanvas />
    </ReactFlowProvider>
  );
}

function EditorCanvas() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { fitView } = useReactFlow();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [version, setVersion] = useState(1);
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<FlowEdge>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [payloadText, setPayloadText] = useState("{\n  \"amount\": 140\n}");
  const [saving, setSaving] = useState(false);
  const [baseline, setBaseline] = useState("");

  function snapshot(nextName: string, nextDescription: string, nextEnabled: boolean, nextNodes: FlowNode[], nextEdges: FlowEdge[]) {
    return JSON.stringify({
      name: nextName,
      description: nextDescription,
      enabled: nextEnabled,
      graph: flowToGraph(nextNodes, nextEdges),
    });
  }

  useEffect(() => {
    if (!id) return;
    api
      .workflow(id)
      .then(({ workflow }) => {
        setName(workflow.name);
        setDescription(workflow.description);
        setEnabled(workflow.enabled);
        setVersion(workflow.currentVersion);
        const flow = graphToFlow(workflow.graph);
        setNodes(flow.nodes);
        setEdges(flow.edges);
        setBaseline(
          JSON.stringify({
            name: workflow.name,
            description: workflow.description,
            enabled: workflow.enabled,
            graph: workflow.graph,
          }),
        );
        const trigger = workflow.graph.nodes.find((node) => node.type === "trigger.manual");
        const stored = sessionStorage.getItem(`helmsman:payload:${id}`);
        if (stored) {
          setPayloadText(stored);
        } else if (trigger && "defaultPayload" in trigger.config) {
          setPayloadText(JSON.stringify(trigger.config.defaultPayload, null, 2));
        }
        window.setTimeout(() => fitView({ padding: 0.18, duration: 200 }), 40);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Unable to load workflow."));
  }, [fitView, id, setEdges, setNodes]);

  const selected = useMemo(
    () => nodes.find((node) => node.id === selectedId)?.data.workflowNode ?? null,
    [nodes, selectedId],
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      const sourceNode = nodes.find((node) => node.id === connection.source);
      const handle =
        connection.sourceHandle ??
        (sourceNode?.data.workflowNode.type === "logic.condition" ? "true" : "out");
      setEdges((current) =>
        addEdge(
          {
            ...connection,
            id: `e-${connection.source}-${handle}-${connection.target}`,
            sourceHandle: handle,
            label: handle === "out" ? undefined : handle,
          },
          current.filter((edge) => !(edge.source === connection.source && (edge.sourceHandle ?? "out") === handle)),
        ),
      );
    },
    [nodes, setEdges],
  );

  function addNode(type: NodeType) {
    const node = createNode(type, nextNodeId(type, nodes.map((item) => item.id)), {
      x: 120 + nodes.length * 30,
      y: 80 + nodes.length * 24,
    });
    setNodes((current) => [
      ...current,
      { id: node.id, type: "workflow", position: node.position, data: { workflowNode: node } },
    ]);
  }

  function updateSelected(next: WorkflowNode) {
    setNodes((current) =>
      current.map((node) =>
        node.id === next.id ? { ...node, data: { workflowNode: next } } : node,
      ),
    );
  }

  function deleteSelected() {
    if (!selectedId) return;
    setNodes((current) => current.filter((node) => node.id !== selectedId));
    setEdges((current) => current.filter((edge) => edge.source !== selectedId && edge.target !== selectedId));
    setSelectedId(null);
  }

  async function save() {
    if (!id) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const graph = flowToGraph(nodes, edges);
      const validation = validateWorkflowGraph(graph);
      if (!validation.ok) {
        throw new Error(validation.issues.map((issue) => issue.message).join(" "));
      }
      const current = snapshot(name, description, enabled, nodes, edges);
      if (baseline && current === baseline) {
        setNotice(`No graph changes. Still on version ${version}.`);
        return;
      }
      const updated = await api.updateWorkflow(id, {
        name,
        description,
        enabled,
        graph: validation.graph,
      });
      setVersion(updated.workflow.currentVersion);
      const flow = graphToFlow(updated.workflow.graph);
      setNodes(flow.nodes);
      setEdges(flow.edges);
      setBaseline(
        JSON.stringify({
          name: updated.workflow.name,
          description: updated.workflow.description,
          enabled: updated.workflow.enabled,
          graph: updated.workflow.graph,
        }),
      );
      setNotice(`Saved version ${updated.workflow.currentVersion}. Reload uses this same JSON.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }

  async function runNow() {
    if (!id) return;
    setError(null);
    try {
      await save();
      const payload = parsePayload(payloadText);
      sessionStorage.setItem(`helmsman:payload:${id}`, payloadText);
      const result = await api.runWorkflow(id, payload);
      navigate(`/runs/${result.run.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Run failed.");
    }
  }

  async function remove() {
    if (!id) return;
    if (!window.confirm("Delete this workflow and its run history?")) return;
    await api.deleteWorkflow(id);
    navigate("/");
  }

  const trigger = nodes.find((node) => node.data.workflowNode.type.startsWith("trigger."));

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{name || "Workflow"}</h1>
          <p>
            Version {version}. <Link to="/">Back to workflows</Link>
          </p>
        </div>
        <div className="row">
          <button className="btn secondary" type="button" onClick={() => void save()} disabled={saving}>
            Save graph
          </button>
          {trigger?.data.workflowNode.type === "trigger.manual" && (
            <button className="btn" type="button" onClick={() => void runNow()}>
              Run now
            </button>
          )}
          <button className="btn danger" type="button" onClick={() => void remove()}>
            Delete
          </button>
        </div>
      </div>
      {error && <div className="banner error">{error}</div>}
      {notice && <div className="banner ok">{notice}</div>}
      <div className="row" style={{ marginBottom: 12 }}>
        <label className="field">
          Name
          <input value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field" style={{ flex: 1 }}>
          Description
          <input value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <label className="row">
          <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
          Enabled
        </label>
      </div>
      {trigger?.data.workflowNode.type === "trigger.manual" && (
        <label className="field" style={{ display: "block", marginBottom: 12 }}>
          Manual run payload
          <textarea rows={3} value={payloadText} onChange={(event) => setPayloadText(event.target.value)} />
        </label>
      )}
      <div className="editor-layout">
        <div className="panel">
          <h2>Nodes</h2>
          <div className="palette">
            {NODE_TYPES.map((type) => (
              <button key={type} type="button" onClick={() => addNode(type)}>
                {NODE_CATALOG[type].title}
                <small>{NODE_CATALOG[type].description}</small>
              </button>
            ))}
          </div>
        </div>
        <div className="panel canvas-wrap">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_event, node) => setSelectedId(node.id)}
            fitView
            fitViewOptions={{ padding: 0.18 }}
            minZoom={0.4}
          >
            <Background />
            <MiniMap />
            <Controls />
          </ReactFlow>
        </div>
        <div className="panel">
          <h2>Inspector</h2>
          <Inspector node={selected} onChange={updateSelected} onDelete={deleteSelected} />
        </div>
      </div>
    </div>
  );
}
