import type {
  ConditionConfig,
  DelayConfig,
  HttpConfig,
  LogConfig,
  ManualTriggerConfig,
  NodeConfig,
  NodeType,
  NotifyConfig,
  ScheduleTriggerConfig,
  TransformConfig,
  WorkflowNode,
} from "./types.js";

export function defaultConfig(type: NodeType): NodeConfig {
  switch (type) {
    case "trigger.manual":
      return { defaultPayload: { source: "manual" } } satisfies ManualTriggerConfig;
    case "trigger.schedule":
      return {
        mode: "interval",
        intervalSeconds: 60,
        defaultPayload: { source: "schedule" },
      } satisfies ScheduleTriggerConfig;
    case "logic.condition":
      return { field: "status", operator: "eq", value: "ok" } satisfies ConditionConfig;
    case "action.transform":
      return {
        assignments: [{ path: "processed", value: true }],
      } satisfies TransformConfig;
    case "action.http":
      return {
        method: "GET",
        url: "http://127.0.0.1:8787/demo/echo",
        headers: {},
        body: "",
        timeoutMs: 5000,
      } satisfies HttpConfig;
    case "action.notify":
      return {
        title: "Workflow notice",
        body: "Run reached the notify step.",
      } satisfies NotifyConfig;
    case "action.log":
      return { message: "Reached log step", level: "info" } satisfies LogConfig;
    case "action.delay":
      return { durationMs: 250 } satisfies DelayConfig;
  }
}

export function createNode(type: NodeType, id: string, position = { x: 80, y: 80 }): WorkflowNode {
  const titles: Record<NodeType, string> = {
    "trigger.manual": "Manual trigger",
    "trigger.schedule": "Schedule trigger",
    "logic.condition": "Condition",
    "action.transform": "Set fields",
    "action.http": "HTTP request",
    "action.notify": "Notify",
    "action.log": "Log",
    "action.delay": "Delay",
  };
  const node: WorkflowNode = {
    id,
    type,
    label: titles[type],
    position,
    config: defaultConfig(type),
  };
  if (type.startsWith("action.") || type === "logic.condition") {
    node.retry = { maxAttempts: type === "action.http" ? 3 : 1, backoffMs: 250 };
    node.onError = "fail";
  }
  return node;
}
