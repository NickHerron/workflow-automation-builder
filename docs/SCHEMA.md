# Data schema

Times are stored in UTC.

## Workflow graph JSON

```json
{
  "schemaVersion": 1,
  "nodes": [
    {
      "id": "trigger-manual-1",
      "type": "trigger.manual",
      "label": "Manual trigger",
      "position": { "x": 40, "y": 140 },
      "config": { "defaultPayload": { "orderId": "A-19" } }
    }
  ],
  "edges": [
    {
      "id": "e1",
      "source": "trigger-manual-1",
      "target": "action-log-1",
      "sourceHandle": "out"
    }
  ]
}
```

### Node types

| Type | Role |
| --- | --- |
| `trigger.manual` | Starts a run from the editor |
| `trigger.schedule` | Interval or daily UTC schedule |
| `logic.condition` | Branches on a payload field |
| `action.transform` | Sets payload fields |
| `action.http` | Calls an allowlisted URL |
| `action.notify` | Writes an in-app notification |
| `action.log` | Appends a run log line |
| `action.delay` | Waits up to 30 seconds |

Unknown types, including code nodes, are rejected.

### Versioning

- `schemaVersion` is the graph contract version. Version `0` drafts that used `version` migrate to `1`. Newer versions are rejected.
- `workflows.current_version` is the document revision. Each save inserts `workflow_versions`.

## Tables

| Table | Purpose |
| --- | --- |
| `workflows` | Name, enabled flag, current version |
| `workflow_versions` | Immutable graph snapshots |
| `workflow_runs` | One execution, pinned to a version |
| `run_steps` | Per-node attempts |
| `run_logs` | Append-only execution log |
| `jobs` | Database-backed work queue |
| `schedules` | Next run time for schedule triggers |
| `notifications` | In-app inbox |

Migrations live in `apps/server/src/sql` and apply with `npm run migrate`.
