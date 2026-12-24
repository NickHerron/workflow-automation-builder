import type { JsonValue } from "./types.js";

const PATH_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/;

export function isSafePath(path: string): boolean {
  return PATH_PATTERN.test(path);
}

export function getPath(source: unknown, path: string): unknown {
  if (!path) return source;
  const parts = path.split(".");
  let current: unknown = source;
  for (const part of parts) {
    if (current === null || current === undefined) return undefined;
    if (typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

export function setPath(
  target: Record<string, JsonValue>,
  path: string,
  value: JsonValue,
): Record<string, JsonValue> {
  const parts = path.split(".");
  const clone = structuredClone(target);
  let cursor: Record<string, JsonValue> = clone;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const part = parts[i]!;
    const next = cursor[part];
    if (next === null || typeof next !== "object" || Array.isArray(next)) {
      cursor[part] = {};
    }
    cursor = cursor[part] as Record<string, JsonValue>;
  }
  cursor[parts[parts.length - 1]!] = value;
  return clone;
}

const TEMPLATE_PATTERN = /\{\{\s*payload(?:\.([A-Za-z_][A-Za-z0-9_.]*))?\s*\}\}/g;

export function interpolate(template: string, payload: Record<string, unknown>): string {
  return template.replace(TEMPLATE_PATTERN, (_match, path: string | undefined) => {
    const value = path ? getPath(payload, path) : payload;
    if (value === undefined || value === null) return "";
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    return JSON.stringify(value);
  });
}

export function interpolateValue(value: JsonValue, payload: Record<string, unknown>): JsonValue {
  if (typeof value === "string") {
    const exact = value.match(/^\{\{\s*payload(?:\.([A-Za-z_][A-Za-z0-9_.]*))?\s*\}\}$/);
    if (exact) {
      const resolved = exact[1] ? getPath(payload, exact[1]) : payload;
      if (resolved === undefined) return null;
      return resolved as JsonValue;
    }
    return interpolate(value, payload);
  }
  if (Array.isArray(value)) {
    return value.map((item) => interpolateValue(item, payload));
  }
  if (value && typeof value === "object") {
    const next: Record<string, JsonValue> = {};
    for (const [key, nested] of Object.entries(value)) {
      next[key] = interpolateValue(nested, payload);
    }
    return next;
  }
  return value;
}
