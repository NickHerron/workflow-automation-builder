import type { AppConfig } from "../config.js";
import { assertHttpUrlAllowed, assertRedirectAllowed, HttpPolicyError } from "./httpPolicy.js";
import type { HttpRequestInput, HttpResponseOutput } from "./types.js";

const BLOCKED_HEADERS = new Set([
  "host",
  "content-length",
  "connection",
  "transfer-encoding",
  "cookie",
  "authorization",
]);

export async function performHttpRequest(
  request: HttpRequestInput,
  config: AppConfig,
): Promise<HttpResponseOutput> {
  let current = await assertHttpUrlAllowed(request.url, config);
  let method = request.method;
  let body = request.body;
  const timeoutMs = Math.min(request.timeoutMs, config.httpTimeoutMs);

  for (let hop = 0; hop < 3; hop += 1) {
    const headers = new Headers();
    for (const [key, value] of Object.entries(request.headers)) {
      if (BLOCKED_HEADERS.has(key.toLowerCase())) continue;
      headers.set(key, value);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetch(current, {
        method,
        headers,
        body: method === "GET" || method === "DELETE" ? undefined : body,
        redirect: "manual",
        signal: controller.signal,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "HTTP request failed.";
      throw new Error(`HTTP request failed: ${message}`);
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new HttpPolicyError("HTTP redirect was missing a Location header.");
      }
      current = await assertRedirectAllowed(location, current, config);
      if (response.status === 303) {
        method = "GET";
        body = "";
      }
      continue;
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > config.httpMaxResponseBytes) {
      throw new Error(`HTTP response exceeded ${config.httpMaxResponseBytes} bytes.`);
    }

    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key] = value;
    });

    if (response.status >= 400) {
      throw new Error(`HTTP ${response.status} from ${current.host}`);
    }

    return {
      status: response.status,
      headers: responseHeaders,
      body: buffer.toString("utf8"),
    };
  }

  throw new HttpPolicyError("HTTP action exceeded the redirect limit.");
}
