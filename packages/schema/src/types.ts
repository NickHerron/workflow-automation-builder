export const CURRENT_SCHEMA_VERSION = 1 as const;

export const NODE_TYPES = [
  "trigger.manual",
  "trigger.schedule",
  "logic.condition",
  "action.transform",
  "action.http",
  "action.notify",
  "action.log",
  "action.delay",
] as const;

export type NodeType = (typeof NODE_TYPES)[number];

export const TRIGGER_TYPES = ["trigger.manual", "trigger.schedule"] as const;
export type TriggerType = (typeof TRIGGER_TYPES)[number];

export const ACTION_TYPES = [
  "action.transform",
  "action.http",
  "action.notify",
  "action.log",
  "action.delay",
] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export const CONDITION_OPERATORS = [
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "contains",
  "exists",
  "not_exists",
  "truthy",
  "falsy",
] as const;
export type ConditionOperator = (typeof CONDITION_OPERATORS)[number];

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export interface Position {
  x: number;
  y: number;
}

export interface RetryPolicy {
  maxAttempts: number;
  backoffMs: number;
}

export interface ManualTriggerConfig {
  defaultPayload: Record<string, JsonValue>;
}

export interface ScheduleTriggerConfig {
  mode: "interval" | "daily";
  intervalSeconds?: number;
  dailyAtUtc?: string;
  defaultPayload: Record<string, JsonValue>;
}

export interface ConditionConfig {
  field: string;
  operator: ConditionOperator;
  value?: JsonValue;
}

export interface TransformAssignment {
  path: string;
  value: JsonValue;
}

export interface TransformConfig {
  assignments: TransformAssignment[];
}

export interface HttpConfig {
  method: HttpMethod;
  url: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
}

export interface NotifyConfig {
  title: string;
  body: string;
}

export interface LogConfig {
  message: string;
  level: "info" | "warn" | "error";
}

export interface DelayConfig {
  durationMs: number;
}

export type NodeConfig =
  | ManualTriggerConfig
  | ScheduleTriggerConfig
  | ConditionConfig
  | TransformConfig
  | HttpConfig
  | NotifyConfig
  | LogConfig
  | DelayConfig;

export interface WorkflowNode {
  id: string;
  type: NodeType;
  label: string;
  position: Position;
  config: NodeConfig;
  retry?: RetryPolicy;
  onError?: "fail" | "continue";
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle: "out" | "true" | "false";
}

export interface WorkflowGraph {
  schemaVersion: number;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export interface ValidationSuccess {
  ok: true;
  graph: WorkflowGraph;
}

export interface ValidationFailure {
  ok: false;
  issues: ValidationIssue[];
}

export type ValidationResult = ValidationSuccess | ValidationFailure;

export const DEFAULT_RETRY: RetryPolicy = {
  maxAttempts: 1,
  backoffMs: 250,
};

export const NODE_CATALOG: Record<
  NodeType,
  { title: string; group: "trigger" | "logic" | "action"; description: string }
> = {
  "trigger.manual": {
    title: "Manual trigger",
    group: "trigger",
    description: "Starts a run when an operator presses Run.",
  },
  "trigger.schedule": {
    title: "Schedule trigger",
    group: "trigger",
    description: "Starts a run on an interval or a daily UTC time.",
  },
  "logic.condition": {
    title: "Condition",
    group: "logic",
    description: "Sends the payload down the true or false branch.",
  },
  "action.transform": {
    title: "Set fields",
    group: "action",
    description: "Writes values onto the payload, including {{payload.path}} templates.",
  },
  "action.http": {
    title: "HTTP request",
    group: "action",
    description: "Calls an allowlisted URL. The default demo only permits loopback hosts.",
  },
  "action.notify": {
    title: "Notify",
    group: "action",
    description: "Writes an in-app notification.",
  },
  "action.log": {
    title: "Log",
    group: "action",
    description: "Appends a message to the run log.",
  },
  "action.delay": {
    title: "Delay",
    group: "action",
    description: "Waits for a bounded number of milliseconds.",
  },
};
