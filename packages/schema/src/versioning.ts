import { CURRENT_SCHEMA_VERSION } from "./types.js";

export class SchemaVersionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SchemaVersionError";
  }
}

type Migrator = (graph: Record<string, unknown>) => Record<string, unknown>;

/**
 * Version 0 is accepted only as a documented migration source: older drafts
 * stored `version` instead of `schemaVersion`. New saves always write
 * `schemaVersion: 1`.
 */
const MIGRATIONS: Record<number, Migrator> = {
  0: (graph) => {
    const next = { ...graph };
    delete next.version;
    next.schemaVersion = 1;
    return next;
  },
};

export function readSchemaVersion(input: unknown): number {
  if (!input || typeof input !== "object") {
    throw new SchemaVersionError("Workflow graph must be an object.");
  }
  const record = input as Record<string, unknown>;
  if (typeof record.schemaVersion === "number") return record.schemaVersion;
  if (typeof record.version === "number") return record.version;
  throw new SchemaVersionError("Workflow graph is missing schemaVersion.");
}

export function migrateGraph(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new SchemaVersionError("Workflow graph must be an object.");
  }
  let graph = { ...(input as Record<string, unknown>) };
  let version = readSchemaVersion(graph);
  if (!Number.isInteger(version) || version < 0) {
    throw new SchemaVersionError("schemaVersion must be a non-negative integer.");
  }
  if (version > CURRENT_SCHEMA_VERSION) {
    throw new SchemaVersionError(
      `schemaVersion ${version} is newer than this engine supports (${CURRENT_SCHEMA_VERSION}).`,
    );
  }
  while (version < CURRENT_SCHEMA_VERSION) {
    const migrator = MIGRATIONS[version];
    if (!migrator) {
      throw new SchemaVersionError(`No migration is defined from schemaVersion ${version}.`);
    }
    graph = migrator(graph);
    version = readSchemaVersion(graph);
  }
  graph.schemaVersion = CURRENT_SCHEMA_VERSION;
  return graph;
}
