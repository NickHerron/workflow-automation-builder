# Helmsman: Visual Workflow Automation Builder

Helmsman is a local workflow automation tool. You draw a small trigger-condition-action graph, save it as versioned JSON, and a backend engine executes that same graph with logs, retries, and failure handling.

The engineering priority is reliable execution. The canvas is an editor for the stored graph. It does not save drawings the engine cannot run.

This is Project 10 in Nicholas Herron's engineering portfolio. It is a standalone repository. It does not depend on the other portfolio projects.

## Why it exists

Visual automation tools fail in quiet ways: a pretty canvas that the runtime cannot execute, a schedule that fires twice, a retry that hides the failed attempts, or an HTTP node that becomes an open proxy. Helmsman keeps the graph contract, the engine, and the editor on one TypeScript schema, stores every attempt, and limits HTTP actions to loopback hosts in the default demo.

## What you can do

- Drag nodes onto a canvas and connect them.
- Configure a manual trigger or a scheduled trigger.
- Branch with if/then conditions on payload fields.
- Set fields, wait, write a log line, send an in-app notification, or call an allowlisted HTTP URL.
- Run a workflow, inspect history, and read the execution log, including each retry attempt.

There are no arbitrary code nodes.

## Stack

- TypeScript, React, Vite, React Flow
- Node.js, Fastify
- PostgreSQL
- Database-backed job table and a worker process
- Redis is not required

## Requirements

- Node.js 20 or newer
- PostgreSQL 16 locally, or Docker Compose if you already use Docker

PostgreSQL is the database for this project. It runs locally without paid infrastructure. SQLite was not used.

## Install and run

```bash
cp .env.example .env
bash scripts/setup-db.sh
npm install
npm run migrate
npm run seed
npm run dev
```

Then open [http://127.0.0.1:5173](http://127.0.0.1:5173).

`npm run dev` starts the API on port 8787, the worker, and the Vite editor.

If you prefer Docker for the database only:

```bash
docker compose up -d
cp .env.example .env
npm install
npm run migrate
npm run seed
npm run dev
```

The demo database user and password in `.env.example` are local defaults, not production secrets.

## Using the demo

Seed loads four workflows:

1. **Order ready notice** — manual trigger, set fields, notify.
2. **High-value branch** — condition on `amount`. Use the run payload to take either branch.
3. **Retry a flaky loopback call** — HTTP GET to `http://127.0.0.1:8787/demo/flaky`. The first two attempts fail, the third succeeds.
4. **Minute heartbeat** — schedule trigger that logs once a minute while the worker is running.

Open a manual workflow, edit the payload if you want, and press **Run now**. The run page shows steps and the execution log.

The default HTTP policy only allows loopback URLs. A public URL is rejected.

## Tests

```bash
npm test
```

The suite covers:

- schema rejection of cycles, dangling edges, and unknown node types
- linear execution and logs
- true and false condition paths
- retry attempts and exhausted retry budgets
- a due schedule firing once under a controlled clock
- editor save/reload round-trip of the same JSON
- HTTP actions refusing non-loopback hosts in the default demo

API tests use `workflow_automation_test`. Create that database with `scripts/setup-db.sh`.

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/SCHEMA.md](docs/SCHEMA.md).

```text
Editor -> workflow JSON -> API -> PostgreSQL
                                  |
                     worker / scheduler
                                  |
                           execution engine
```

## Security

See [docs/SECURITY.md](docs/SECURITY.md).

- Actions come from an allowlist.
- The default demo is not an open HTTP proxy.
- The API binds to localhost.
- There is no login. This is a single-user local tool, and the interface says so.

## Screenshots

Screenshots below are from the running application.

![Workflow list](docs/screenshots/workflows.png)

![Visual editor](docs/screenshots/editor.png)

![Run history](docs/screenshots/history.png)

![Execution log](docs/screenshots/run-log.png)

## Limitations

- Single-user local demo. No authentication or multi-tenant isolation.
- Schedule support is interval or daily UTC, not a full cron language.
- HTTP actions are for configured URLs under the demo policy. They are not a general integration marketplace.
- Delay is capped at 30 seconds.
- The worker is a single process. That is enough for this local product.
- No paid integrations.

## License

MIT. See [LICENSE](LICENSE).
