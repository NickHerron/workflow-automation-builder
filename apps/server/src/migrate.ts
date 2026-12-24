import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.js";
import { createPool, type Db } from "./db.js";

const here = dirname(fileURLToPath(import.meta.url));

export async function migrate(pool: Db): Promise<string[]> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  const sqlDir = join(here, "sql");
  const files = (await readdir(sqlDir)).filter((name) => name.endsWith(".sql")).sort();
  const applied: string[] = [];

  for (const file of files) {
    const existing = await pool.query("SELECT 1 FROM schema_migrations WHERE id = $1", [file]);
    if ((existing.rowCount ?? 0) > 0) continue;
    const sql = await readFile(join(sqlDir, file), "utf8");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (id) VALUES ($1)", [file]);
      await client.query("COMMIT");
      applied.push(file);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  return applied;
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isDirectRun) {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);
  migrate(pool)
    .then((applied) => {
      console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Schema already up to date.");
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await pool.end();
    });
}
