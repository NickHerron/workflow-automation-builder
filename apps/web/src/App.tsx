import { NavLink, Route, Routes } from "react-router-dom";
import { useEffect, useState } from "react";
import { api } from "./api";
import { EditorPage } from "./pages/EditorPage";
import { InboxPage } from "./pages/InboxPage";
import { RunDetailPage } from "./pages/RunDetailPage";
import { RunsPage } from "./pages/RunsPage";
import { WorkflowListPage } from "./pages/WorkflowListPage";

export function App() {
  const [httpMode, setHttpMode] = useState("localhost");

  useEffect(() => {
    api.meta().then((meta) => setHttpMode(meta.httpActionMode)).catch(() => undefined);
  }, []);

  return (
    <div className="app-shell">
      <aside className="rail">
        <h1 className="brand">
          Helmsman
          <span>Workflow automation</span>
        </h1>
        <nav className="nav">
          <NavLink to="/" end>
            Workflows
          </NavLink>
          <NavLink to="/runs">Run history</NavLink>
          <NavLink to="/inbox">Inbox</NavLink>
        </nav>
        <p className="rail-note">
          Local demo. HTTP actions are {httpMode === "localhost" ? "limited to loopback hosts" : httpMode}.
          There is no login because this is a single-user workstation tool.
        </p>
      </aside>
      <main className="main">
        <Routes>
          <Route path="/" element={<WorkflowListPage />} />
          <Route path="/workflows/:id" element={<EditorPage />} />
          <Route path="/runs" element={<RunsPage />} />
          <Route path="/runs/:id" element={<RunDetailPage />} />
          <Route path="/inbox" element={<InboxPage />} />
        </Routes>
      </main>
    </div>
  );
}
