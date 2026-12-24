export interface WorkflowSummary {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  currentVersion: number;
  createdAt: string;
  updatedAt: string;
  graph: import("@helmsman/schema").WorkflowGraph;
}

export interface RunSummary {
  id: string;
  workflowId: string;
  workflowName?: string;
  workflowVersion: number;
  triggerType: string;
  status: string;
  input: Record<string, unknown>;
  output: Record<string, unknown> | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.error ?? `Request failed (${response.status})`);
  }
  return body as T;
}

export const api = {
  meta: () => request<{ httpActionMode: string; delayMaxMs: number }>("/api/meta"),
  workflows: () => request<{ workflows: WorkflowSummary[] }>("/api/workflows"),
  workflow: (id: string) => request<{ workflow: WorkflowSummary }>(`/api/workflows/${id}`),
  createWorkflow: (payload: { name: string; description: string; graph: unknown }) =>
    request<{ workflow: WorkflowSummary }>("/api/workflows", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateWorkflow: (
    id: string,
    payload: { name: string; description: string; enabled: boolean; graph: unknown },
  ) =>
    request<{ workflow: WorkflowSummary }>(`/api/workflows/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteWorkflow: (id: string) => request<{ ok: true }>(`/api/workflows/${id}`, { method: "DELETE" }),
  runWorkflow: (id: string, payload: Record<string, unknown> = {}) =>
    request<{ run: RunSummary }>(`/api/workflows/${id}/runs`, {
      method: "POST",
      body: JSON.stringify({ payload }),
    }),
  runs: (workflowId?: string) =>
    request<{ runs: RunSummary[] }>(workflowId ? `/api/runs?workflowId=${workflowId}` : "/api/runs"),
  run: (id: string) =>
    request<{
      run: RunSummary;
      steps: Array<Record<string, unknown>>;
      logs: Array<Record<string, unknown>>;
    }>(`/api/runs/${id}`),
  notifications: () =>
    request<{
      notifications: Array<{
        id: string;
        title: string;
        body: string;
        read: boolean;
        createdAt: string;
        runId: string | null;
      }>;
    }>("/api/notifications"),
  markRead: (id: string) => request<{ ok: true }>(`/api/notifications/${id}/read`, { method: "POST" }),
};
