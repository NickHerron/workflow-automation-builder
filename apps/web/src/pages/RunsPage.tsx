import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type RunSummary } from "../api";

export function RunsPage() {
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const result = await api.runs();
        if (!cancelled) setRuns(result.runs);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Unable to load runs.");
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Run history</h1>
          <p>Each run pins the workflow version that executed.</p>
        </div>
      </div>
      {error && <div className="banner error">{error}</div>}
      {runs.length === 0 ? (
        <div className="banner">No runs yet. Open a manual workflow and press Run now.</div>
      ) : (
        <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Workflow</th>
              <th>Trigger</th>
              <th>Status</th>
              <th>Version</th>
              <th>Started</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <tr key={run.id}>
                <td>
                  <Link to={`/runs/${run.id}`}>{run.workflowName ?? run.workflowId}</Link>
                </td>
                <td>{run.triggerType}</td>
                <td className={`status ${run.status}`}>{run.status}</td>
                <td>v{run.workflowVersion}</td>
                <td>{new Date(run.createdAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </div>
  );
}
