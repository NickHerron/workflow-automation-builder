import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { createNode, CURRENT_SCHEMA_VERSION } from "@helmsman/schema";
import { api, type WorkflowSummary } from "../api";

export function WorkflowListPage() {
  const navigate = useNavigate();
  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function refresh() {
    setLoading(true);
    try {
      const result = await api.workflows();
      setWorkflows(result.workflows);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load workflows.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function createBlank() {
    const graph = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      nodes: [createNode("trigger.manual", "trigger-manual-1", { x: 80, y: 120 }), createNode("action.log", "action-log-1", { x: 360, y: 120 })],
      edges: [{ id: "e1", source: "trigger-manual-1", target: "action-log-1", sourceHandle: "out" as const }],
    };
    const created = await api.createWorkflow({
      name: "Untitled workflow",
      description: "",
      graph,
    });
    navigate(`/workflows/${created.workflow.id}`);
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Workflows</h1>
          <p>The stored graph is the source of truth. The canvas only edits that graph.</p>
        </div>
        <button className="btn" type="button" onClick={() => void createBlank()}>
          New workflow
        </button>
      </div>
      {error && <div className="banner error">{error}</div>}
      {loading ? (
        <p className="muted">Loading workflows…</p>
      ) : workflows.length === 0 ? (
        <div className="banner">No workflows yet. Create one or run the seed command to load the demo set.</div>
      ) : (
        <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Trigger</th>
              <th className="hide-narrow">Version</th>
              <th className="hide-narrow">Updated</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {workflows.map((workflow) => {
              const trigger = workflow.graph.nodes.find((node) => node.type.startsWith("trigger."));
              return (
                <tr key={workflow.id}>
                  <td>
                    <Link to={`/workflows/${workflow.id}`}>{workflow.name}</Link>
                    <div className="muted">{workflow.description}</div>
                  </td>
                  <td>{trigger?.type === "trigger.schedule" ? "Schedule" : "Manual"}</td>
                  <td className="hide-narrow">v{workflow.currentVersion}</td>
                  <td className="hide-narrow">{new Date(workflow.updatedAt).toLocaleString()}</td>
                  <td>
                    <Link to={`/workflows/${workflow.id}`}>Edit</Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      )}
    </div>
  );
}
