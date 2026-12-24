import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";

loadEnv({ path: resolve(process.cwd(), "../../.env") });
loadEnv();

export type HttpActionMode = "disabled" | "localhost" | "allowlist";

function readInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`${name} must be a number.`);
  }
  return value;
}

export interface AppConfig {
  nodeEnv: string;
  host: string;
  port: number;
  webOrigin: string;
  databaseUrl: string;
  workerId: string;
  workerPollMs: number;
  schedulerPollMs: number;
  httpActionMode: HttpActionMode;
  httpAllowedHosts: string[];
  httpTimeoutMs: number;
  httpMaxResponseBytes: number;
  delayMaxMs: number;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const mode = (process.env.HTTP_ACTION_MODE ?? "localhost") as HttpActionMode;
  if (!["disabled", "localhost", "allowlist"].includes(mode)) {
    throw new Error("HTTP_ACTION_MODE must be disabled, localhost, or allowlist.");
  }

  const allowed = (process.env.HTTP_ALLOWED_HOSTS ?? "localhost,127.0.0.1,::1")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

  return {
    nodeEnv: process.env.NODE_ENV ?? "development",
    host: process.env.HOST ?? "127.0.0.1",
    port: readInt("PORT", 8787),
    webOrigin: process.env.WEB_ORIGIN ?? "http://127.0.0.1:5173",
    databaseUrl:
      process.env.DATABASE_URL ??
      "postgres://workflow:workflow@127.0.0.1:5432/workflow_automation",
    workerId: process.env.WORKER_ID ?? `worker-${process.pid}`,
    workerPollMs: readInt("WORKER_POLL_MS", 400),
    schedulerPollMs: readInt("SCHEDULER_POLL_MS", 1000),
    httpActionMode: mode,
    httpAllowedHosts: allowed,
    httpTimeoutMs: readInt("HTTP_TIMEOUT_MS", 5000),
    httpMaxResponseBytes: readInt("HTTP_MAX_RESPONSE_BYTES", 65_536),
    delayMaxMs: readInt("DELAY_MAX_MS", 30_000),
    ...overrides,
  };
}
