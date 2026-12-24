import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type RunSummary } from "../api";

export function RunDetailPage() {
  const { id } = useParams();
  const [run, setRun] = useState<RunSummary | null>(null);
  const [steps, setSteps] = useState<Array<Record<string, unknown>>>([]);
  const [logs, setLogs] = useState<Array<Record<string, unknown>>>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    async function load() {
      try {
        const result = await api.run(id!);
        if (cancelled) return;
        setRun(result.run);
        setSteps(result.steps);
        setLogs(result.logs);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Unable to load run.");
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [id]);

  if (error) return <div className="banner error">{error}</div>;
  if (!run) return <p className="muted">Loading run…</p>;

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>{run.workflowName ?? "Run"}</h1>
          <p>
            <span className={`status ${run.status}`}>{run.status}</span> · {run.triggerType} · version {run.workflowVersion}
          </p>
        </div>
        <Link to="/runs">All runs</Link>
      </div>
      {run.error && <div className="banner error">{run.error}</div>}
      <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Step</th>
            <th>Attempt</th>
            <th>Status</th>
            <th>Error</th>
          </tr>
        </thead>
        <tbody>
          {steps.map((step) => (
            <tr key={String(step.id)}>
              <td>
                {String(step.nodeLabel)} <span className="muted">{String(step.nodeType)}</span>
              </td>
              <td>{String(step.attempt)}</td>
              <td className={`status ${String(step.status)}`}>{String(step.status)}</td>
              <td>{step.error ? String(step.error) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <div>
        <h2>Execution log</h2>
        <div className="log-list">
          {logs.map((entry) => (
            <div key={String(entry.id)} className={String(entry.level)}>
              {new Date(String(entry.createdAt)).toISOString()} [{String(entry.level)}] {String(entry.message)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
