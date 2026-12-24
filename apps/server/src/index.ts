import { loadConfig } from "./config.js";
import { createPool } from "./db.js";
import { migrate } from "./migrate.js";
import { buildApp } from "./app.js";

const config = loadConfig();
const pool = createPool(config.databaseUrl);

await migrate(pool);
const app = await buildApp(pool, config, { inlineRuns: process.env.INLINE_RUNS === "1" });

await app.listen({ host: config.host, port: config.port });
console.log(`Helmsman API listening on http://${config.host}:${config.port}`);
