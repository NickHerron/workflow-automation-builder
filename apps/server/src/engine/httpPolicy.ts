import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { AppConfig } from "../config.js";

export class HttpPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HttpPolicyError";
  }
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function normalizeHost(host: string): string {
  return host.replace(/^\[|\]$/g, "").toLowerCase();
}

function isPrivateOrReserved(ip: string): boolean {
  if (ip === "127.0.0.1" || ip === "::1") return false;
  if (ip.startsWith("10.")) return true;
  if (ip.startsWith("192.168.")) return true;
  if (ip.startsWith("169.254.")) return true;
  if (ip.startsWith("127.")) return true;
  const parts = ip.split(".").map(Number);
  if (parts.length === 4 && parts[0] === 172 && parts[1]! >= 16 && parts[1]! <= 31) return true;
  if (ip === "0.0.0.0" || ip === "::") return true;
  if (ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("fe80")) return true;
  return false;
}

function isLoopbackIp(ip: string): boolean {
  return ip === "127.0.0.1" || ip === "::1" || ip.startsWith("127.");
}

export async function assertHttpUrlAllowed(rawUrl: string, config: AppConfig): Promise<URL> {
  if (config.httpActionMode === "disabled") {
    throw new HttpPolicyError("HTTP actions are disabled in this environment.");
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new HttpPolicyError("HTTP action URL is invalid.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new HttpPolicyError("HTTP actions only allow http and https URLs.");
  }
  if (parsed.username || parsed.password) {
    throw new HttpPolicyError("HTTP action URLs cannot include credentials.");
  }

  const host = normalizeHost(parsed.hostname);
  const loopbackHost = LOOPBACK_HOSTS.has(host) || LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());

  if (config.httpActionMode === "localhost" && !loopbackHost) {
    throw new HttpPolicyError(
      `HTTP actions in the default demo may only call loopback hosts. Refused host "${parsed.hostname}".`,
    );
  }

  if (config.httpActionMode === "allowlist") {
    const allowed = new Set(config.httpAllowedHosts.map(normalizeHost));
    if (!allowed.has(host) && !loopbackHost) {
      throw new HttpPolicyError(`Host "${parsed.hostname}" is not on the HTTP allowlist.`);
    }
  }

  const addresses = isIP(host)
    ? [host]
    : (await lookup(host, { all: true })).map((entry) => entry.address);

  if (addresses.length === 0) {
    throw new HttpPolicyError(`Host "${parsed.hostname}" did not resolve.`);
  }

  for (const address of addresses) {
    if (config.httpActionMode === "localhost" && !isLoopbackIp(address)) {
      throw new HttpPolicyError(`Host "${parsed.hostname}" resolved to non-loopback address ${address}.`);
    }
    if (config.httpActionMode === "allowlist" && isPrivateOrReserved(address) && !isLoopbackIp(address)) {
      throw new HttpPolicyError(
        `Host "${parsed.hostname}" resolved to blocked address ${address}.`,
      );
    }
  }

  return parsed;
}

export async function assertRedirectAllowed(location: string, base: URL, config: AppConfig): Promise<URL> {
  const next = new URL(location, base);
  return assertHttpUrlAllowed(next.toString(), config);
}
