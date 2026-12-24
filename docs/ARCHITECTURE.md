# Architecture

Helmsman is a small visual automation platform. The stored workflow graph is the source of truth. The React Flow canvas edits that graph. The engine executes the same JSON.

## Runtime

```text
Browser editor
    |  REST
    v
Fastify API ---- PostgreSQL
    |               ^
    |               |
    +---- job table-+
                    |
              worker process
                    |
                    +--> validate graph
                    +--> walk nodes
                    +--> evaluate conditions
                    +--> run allowlisted actions
                    +--> retry policy
                    +--> append step logs
```

Three local processes run together:

1. **API** (`apps/server`) serves workflows, runs, logs, notifications, and loopback demo endpoints.
2. **Worker** claims rows from the `jobs` table, fires due schedules, and executes runs.
3. **Web** (`apps/web`) is the editor, history, and inbox.

Redis is not used. The job table is enough for a local single-user demo.

## Graph contract

`packages/schema` owns:

- schema version `1`
- allowlisted node types
- structural validation: one trigger, no cycles, no dangling edges, reachable nodes
- payload path helpers used by conditions and transforms

A save writes a new `workflow_versions` row. A run pins `workflow_version`, so later edits do not rewrite history.

## Execution

The engine walks from the trigger:

- linear nodes follow the `out` handle
- condition nodes evaluate a payload field and follow `true` or `false`
- action nodes honor `retry.maxAttempts` and `onError`
- every attempt is stored in `run_steps`
- every notable event is stored in `run_logs`

There are no arbitrary code nodes.

## Scheduling

A schedule trigger stores `next_run_at`. The worker loop selects due rows with `FOR UPDATE SKIP LOCKED`, inserts a run with idempotency key `schedule:{workflowId}:{dueAt}`, enqueues a job, then advances `next_run_at`. The unique key prevents a second fire for the same due timestamp.

## HTTP actions

HTTP is an allowlisted action, not an open proxy. Default demo mode is `HTTP_ACTION_MODE=localhost`, which permits only loopback hosts and rejects redirects off loopback. See [SECURITY.md](./SECURITY.md).
