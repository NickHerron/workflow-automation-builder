import { createNode, CURRENT_SCHEMA_VERSION, type WorkflowGraph } from "@helmsman/schema";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.js";
import { createPool } from "./db.js";
import { migrate } from "./migrate.js";
import { createAndMaybeQueueRun, executeStoredRun, scheduleConfigFromGraph } from "./runner.js";
import { computeNextRunAt } from "./schedule.js";
import { createWorkflow, listWorkflows, upsertSchedule } from "./store.js";

function linearNotify(): WorkflowGraph {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    nodes: [
      {
        ...createNode("trigger.manual", "trigger-manual-1", { x: 40, y: 140 }),
        config: { defaultPayload: { name: "Nicholas", orderId: "A-19" } },
      },
      {
        ...createNode("action.transform", "action-transform-1", { x: 300, y: 140 }),
        config: {
          assignments: [
            { path: "greeting", value: "Order {{payload.orderId}} is ready for {{payload.name}}" },
            { path: "status", value: "ready" },
          ],
        },
      },
      {
        ...createNode("action.notify", "action-notify-1", { x: 580, y: 140 }),
        config: { title: "Order ready", body: "{{payload.greeting}}" },
      },
    ],
    edges: [
      { id: "e1", source: "trigger-manual-1", target: "action-transform-1", sourceHandle: "out" },
      { id: "e2", source: "action-transform-1", target: "action-notify-1", sourceHandle: "out" },
    ],
  };
}

function branchGraph(): WorkflowGraph {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    nodes: [
      {
        ...createNode("trigger.manual", "trigger-manual-1", { x: 40, y: 160 }),
        config: { defaultPayload: { amount: 140, account: "north-dock" } },
      },
      {
        ...createNode("logic.condition", "logic-condition-1", { x: 300, y: 160 }),
        config: { field: "amount", operator: "gte", value: 100 },
      },
      {
        ...createNode("action.notify", "action-notify-1", { x: 580, y: 60 }),
        config: { title: "High-value order", body: "{{payload.account}} submitted {{payload.amount}}" },
      },
      {
        ...createNode("action.log", "action-log-1", { x: 580, y: 260 }),
        config: { message: "Amount {{payload.amount}} stayed below the review threshold", level: "info" },
      },
    ],
    edges: [
      { id: "e1", source: "trigger-manual-1", target: "logic-condition-1", sourceHandle: "out" },
      { id: "e2", source: "logic-condition-1", target: "action-notify-1", sourceHandle: "true" },
      { id: "e3", source: "logic-condition-1", target: "action-log-1", sourceHandle: "false" },
    ],
  };
}

function retryGraph(): WorkflowGraph {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    nodes: [
      createNode("trigger.manual", "trigger-manual-1", { x: 40, y: 140 }),
      {
        ...createNode("action.http", "action-http-1", { x: 300, y: 140 }),
        retry: { maxAttempts: 3, backoffMs: 200 },
        config: {
          method: "GET",
          url: "http://127.0.0.1:8787/demo/flaky?key=seed-retry&failUntil=2",
          headers: {},
          body: "",
          timeoutMs: 3000,
        },
      },
      {
        ...createNode("action.log", "action-log-1", { x: 580, y: 140 }),
        config: { message: "Loopback call succeeded after retries: {{payload.http.status}}", level: "info" },
      },
    ],
    edges: [
      { id: "e1", source: "trigger-manual-1", target: "action-http-1", sourceHandle: "out" },
      { id: "e2", source: "action-http-1", target: "action-log-1", sourceHandle: "out" },
    ],
  };
}

function scheduleGraph(): WorkflowGraph {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    nodes: [
      {
        ...createNode("trigger.schedule", "trigger-schedule-1", { x: 40, y: 140 }),
        config: {
          mode: "interval",
          intervalSeconds: 60,
          defaultPayload: { source: "schedule", line: "pack-2" },
        },
      },
      {
        ...createNode("action.delay", "action-delay-1", { x: 300, y: 140 }),
        config: { durationMs: 200 },
      },
      {
        ...createNode("action.log", "action-log-1", { x: 560, y: 140 }),
        config: { message: "Heartbeat for {{payload.line}}", level: "info" },
      },
    ],
    edges: [
      { id: "e1", source: "trigger-schedule-1", target: "action-delay-1", sourceHandle: "out" },
      { id: "e2", source: "action-delay-1", target: "action-log-1", sourceHandle: "out" },
    ],
  };
}

const DEMOS = [
  {
    name: "Order ready notice",
    description: "Linear manual flow: set fields, then write an in-app notification.",
    graph: linearNotify(),
  },
  {
    name: "High-value branch",
    description: "If amount is at least 100, notify. Otherwise write a log line.",
    graph: branchGraph(),
  },
  {
    name: "Retry a flaky loopback call",
    description: "HTTP action against the local demo endpoint. The first two attempts fail, the third succeeds.",
    graph: retryGraph(),
  },
  {
    name: "Minute heartbeat",
    description: "Scheduled trigger that logs once a minute while the worker is running.",
    graph: scheduleGraph(),
  },
];

export async function seed(): Promise<void> {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);
  await migrate(pool);
  const existing = await listWorkflows(pool);
  if (existing.length > 0) {
    console.log("Seed skipped because workflows already exist.");
    await pool.end();
    return;
  }

  for (const demo of DEMOS) {
    const workflow = await createWorkflow(pool, demo);
    const schedule = scheduleConfigFromGraph(demo.graph);
    if (schedule) {
      await upsertSchedule(pool, {
        workflowId: workflow.id,
        mode: schedule.mode,
        intervalSeconds: schedule.intervalSeconds ?? null,
        dailyAtUtc: schedule.dailyAtUtc ?? null,
        enabled: true,
        nextRunAt: computeNextRunAt(
          {
            mode: schedule.mode,
            intervalSeconds: schedule.intervalSeconds ?? null,
            dailyAtUtc: schedule.dailyAtUtc ?? null,
          },
          new Date(),
        ),
      });
    }
  }

  const created = await listWorkflows(pool);
  const linear = created.find((item) => item.name === "Order ready notice");
  if (linear) {
    const run = await createAndMaybeQueueRun(pool, {
      workflowId: linear.id,
      triggerType: "manual",
      payload: { name: "Nicholas", orderId: "A-19" },
    });
    await executeStoredRun(pool, config, run.id);
  }

  console.log(`Seeded ${DEMOS.length} demo workflows.`);
  await pool.end();
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isDirectRun || process.argv[1]?.includes("seed")) {
  seed().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
