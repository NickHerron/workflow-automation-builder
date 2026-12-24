import type { JsonValue, WorkflowNode } from "@helmsman/schema";

interface InspectorProps {
  node: WorkflowNode | null;
  onChange: (node: WorkflowNode) => void;
  onDelete: () => void;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

export function Inspector({ node, onChange, onDelete }: InspectorProps) {
  if (!node) {
    return <div className="inspector muted">Select a node to edit its configuration. The canvas writes the same JSON the engine executes.</div>;
  }

  const config = asRecord(node.config);

  const updateConfig = (patch: Record<string, unknown>) => {
    onChange({ ...node, config: { ...config, ...patch } as unknown as WorkflowNode["config"] });
  };

  return (
    <div className="inspector">
      <label>
        Label
        <input value={node.label} onChange={(event) => onChange({ ...node, label: event.target.value })} />
      </label>

      {node.type === "trigger.manual" && (
        <label>
          Default payload JSON
          <textarea
            rows={6}
            value={JSON.stringify(config.defaultPayload ?? {}, null, 2)}
            onChange={(event) => {
              try {
                updateConfig({ defaultPayload: JSON.parse(event.target.value) });
              } catch {
                /* keep typing */
              }
            }}
          />
        </label>
      )}

      {node.type === "trigger.schedule" && (
        <>
          <label>
            Mode
            <select
              value={String(config.mode ?? "interval")}
              onChange={(event) => updateConfig({ mode: event.target.value })}
            >
              <option value="interval">Interval</option>
              <option value="daily">Daily UTC</option>
            </select>
          </label>
          {config.mode !== "daily" ? (
            <label>
              Interval seconds
              <input
                type="number"
                min={10}
                value={Number(config.intervalSeconds ?? 60)}
                onChange={(event) => updateConfig({ intervalSeconds: Number(event.target.value) })}
              />
            </label>
          ) : (
            <label>
              Daily time UTC
              <input
                value={String(config.dailyAtUtc ?? "09:00")}
                onChange={(event) => updateConfig({ dailyAtUtc: event.target.value })}
              />
            </label>
          )}
        </>
      )}

      {node.type === "logic.condition" && (
        <>
          <label>
            Field
            <input value={String(config.field ?? "")} onChange={(event) => updateConfig({ field: event.target.value })} />
          </label>
          <label>
            Operator
            <select
              value={String(config.operator ?? "eq")}
              onChange={(event) => updateConfig({ operator: event.target.value })}
            >
              {["eq", "neq", "gt", "gte", "lt", "lte", "contains", "exists", "not_exists", "truthy", "falsy"].map(
                (operator) => (
                  <option key={operator} value={operator}>
                    {operator}
                  </option>
                ),
              )}
            </select>
          </label>
          <label>
            Value
            <input
              value={config.value === undefined ? "" : String(config.value)}
              onChange={(event) => updateConfig({ value: event.target.value })}
            />
          </label>
        </>
      )}

      {node.type === "action.transform" && (
        <label>
          Assignments JSON
          <textarea
            rows={8}
            value={JSON.stringify(config.assignments ?? [], null, 2)}
            onChange={(event) => {
              try {
                updateConfig({ assignments: JSON.parse(event.target.value) });
              } catch {
                /* keep typing */
              }
            }}
          />
        </label>
      )}

      {node.type === "action.http" && (
        <>
          <label>
            Method
            <select
              value={String(config.method ?? "GET")}
              onChange={(event) => updateConfig({ method: event.target.value })}
            >
              {["GET", "POST", "PUT", "PATCH", "DELETE"].map((method) => (
                <option key={method}>{method}</option>
              ))}
            </select>
          </label>
          <label>
            URL
            <input value={String(config.url ?? "")} onChange={(event) => updateConfig({ url: event.target.value })} />
          </label>
          <label>
            Body
            <textarea
              rows={4}
              value={String(config.body ?? "")}
              onChange={(event) => updateConfig({ body: event.target.value })}
            />
          </label>
          <p className="muted">Default demo policy only allows loopback URLs.</p>
        </>
      )}

      {node.type === "action.notify" && (
        <>
          <label>
            Title
            <input value={String(config.title ?? "")} onChange={(event) => updateConfig({ title: event.target.value })} />
          </label>
          <label>
            Body
            <textarea
              rows={4}
              value={String(config.body ?? "")}
              onChange={(event) => updateConfig({ body: event.target.value })}
            />
          </label>
        </>
      )}

      {node.type === "action.log" && (
        <>
          <label>
            Message
            <textarea
              rows={4}
              value={String(config.message ?? "")}
              onChange={(event) => updateConfig({ message: event.target.value })}
            />
          </label>
          <label>
            Level
            <select
              value={String(config.level ?? "info")}
              onChange={(event) => updateConfig({ level: event.target.value })}
            >
              <option value="info">info</option>
              <option value="warn">warn</option>
              <option value="error">error</option>
            </select>
          </label>
        </>
      )}

      {node.type === "action.delay" && (
        <label>
          Duration ms
          <input
            type="number"
            min={0}
            max={30000}
            value={Number(config.durationMs ?? 0)}
            onChange={(event) => updateConfig({ durationMs: Number(event.target.value) })}
          />
        </label>
      )}

      {(node.type.startsWith("action.") || node.type === "logic.condition") && (
        <>
          <label>
            Max attempts
            <input
              type="number"
              min={1}
              max={5}
              value={node.retry?.maxAttempts ?? 1}
              onChange={(event) =>
                onChange({
                  ...node,
                  retry: { maxAttempts: Number(event.target.value), backoffMs: node.retry?.backoffMs ?? 250 },
                })
              }
            />
          </label>
          <label>
            On error
            <select
              value={node.onError ?? "fail"}
              onChange={(event) => onChange({ ...node, onError: event.target.value as "fail" | "continue" })}
            >
              <option value="fail">Fail the run</option>
              <option value="continue">Continue</option>
            </select>
          </label>
        </>
      )}

      <button className="btn danger" type="button" onClick={onDelete}>
        Delete node
      </button>
    </div>
  );
}

export function parsePayload(text: string): Record<string, JsonValue> {
  const parsed = JSON.parse(text) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Run payload must be a JSON object.");
  }
  return parsed as Record<string, JsonValue>;
}
