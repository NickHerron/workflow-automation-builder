import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";

export function InboxPage() {
  const [items, setItems] = useState<
    Array<{ id: string; title: string; body: string; read: boolean; createdAt: string; runId: string | null }>
  >([]);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    try {
      const result = await api.notifications();
      setItems(result.notifications);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load notifications.");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Inbox</h1>
          <p>Notify actions write here. Nothing leaves this machine.</p>
        </div>
      </div>
      {error && <div className="banner error">{error}</div>}
      {items.length === 0 ? (
        <div className="banner">No notifications yet.</div>
      ) : (
        <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Body</th>
              <th>When</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>{item.title}</td>
                <td>{item.body}</td>
                <td>{new Date(item.createdAt).toLocaleString()}</td>
                <td>
                  {item.runId && <Link to={`/runs/${item.runId}`}>Run</Link>}{" "}
                  {!item.read && (
                    <button
                      className="btn secondary"
                      type="button"
                      onClick={() => {
                        void api.markRead(item.id).then(load);
                      }}
                    >
                      Mark read
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </div>
  );
}
