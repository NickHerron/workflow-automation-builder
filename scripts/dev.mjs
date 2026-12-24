import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname);
if (!existsSync(resolve(root, ".env")) && existsSync(resolve(root, ".env.example"))) {
  console.log("No .env file found. Using process environment and .env.example defaults.");
}

const children = [
  spawn("npm", ["run", "dev", "-w", "@helmsman/server"], { stdio: "inherit", cwd: root }),
  spawn("npm", ["run", "worker", "-w", "@helmsman/server"], { stdio: "inherit", cwd: root }),
  spawn("npm", ["run", "dev", "-w", "@helmsman/web"], { stdio: "inherit", cwd: root }),
];

function shutdown() {
  for (const child of children) child.kill("SIGTERM");
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
