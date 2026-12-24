import { getPath, type ConditionConfig, type JsonValue } from "@helmsman/schema";

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function equal(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left === "number" || typeof right === "number") {
    const a = asNumber(left);
    const b = asNumber(right);
    return a !== null && b !== null && a === b;
  }
  return JSON.stringify(left) === JSON.stringify(right);
}

export function evaluateCondition(payload: Record<string, unknown>, config: ConditionConfig): boolean {
  const actual = getPath(payload, config.field);
  const expected = config.value as JsonValue | undefined;

  switch (config.operator) {
    case "exists":
      return actual !== undefined;
    case "not_exists":
      return actual === undefined;
    case "truthy":
      return Boolean(actual);
    case "falsy":
      return !actual;
    case "eq":
      return equal(actual, expected);
    case "neq":
      return !equal(actual, expected);
    case "contains":
      if (typeof actual === "string") return actual.includes(String(expected ?? ""));
      if (Array.isArray(actual)) return actual.some((item) => equal(item, expected));
      return false;
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      const left = asNumber(actual);
      const right = asNumber(expected);
      if (left === null || right === null) return false;
      if (config.operator === "gt") return left > right;
      if (config.operator === "gte") return left >= right;
      if (config.operator === "lt") return left < right;
      return left <= right;
    }
    default:
      return false;
  }
}
