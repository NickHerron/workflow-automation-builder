import type { JsonValue, WorkflowGraph } from "@helmsman/schema";

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface EngineLog {
  level: LogLevel;
  message: string;
  data?: Record<string, unknown>;
  nodeId?: string;
  attempt?: number;
}

export interface EngineStep {
  nodeId: string;
  nodeType: string;
  nodeLabel: string;
  status: "succeeded" | "failed" | "skipped";
  attempt: number;
  input: Record<string, unknown>;
  output?: Record<string, unknown>;
  error?: string;
}

export interface HttpRequestInput {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
}

export interface HttpResponseOutput {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface EngineAdapters {
  sleep(ms: number): Promise<void>;
  http(request: HttpRequestInput): Promise<HttpResponseOutput>;
  notify(input: { title: string; body: string }): Promise<void>;
  log(entry: EngineLog): Promise<void>;
}

export interface ExecuteOptions {
  graph: WorkflowGraph;
  input: Record<string, JsonValue>;
  adapters: EngineAdapters;
  delayMaxMs: number;
  allowConditions?: boolean;
  allowRetries?: boolean;
}

export interface ExecuteResult {
  status: "succeeded" | "failed";
  output: Record<string, JsonValue>;
  error?: string;
  steps: EngineStep[];
}
