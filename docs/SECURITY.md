# Security notes

This repository is a local portfolio demo. It is not a multi-tenant automation service.

## What is enforced

- **Allowlisted actions only.** The engine executes a fixed node catalog. There is no JavaScript, shell, or eval node.
- **HTTP is not an open proxy in the default demo.** `HTTP_ACTION_MODE=localhost` allows only `localhost`, `127.0.0.1`, and `::1`. Resolved addresses must also be loopback. Redirects are re-checked. Credentialed URLs are rejected. Response size and timeout are bounded.
- **HTTP can be disabled.** Set `HTTP_ACTION_MODE=disabled` to fail every HTTP node closed.
- **Optional allowlist.** `HTTP_ACTION_MODE=allowlist` permits configured hosts and still blocks private or reserved addresses other than loopback.
- **Parameterized SQL.** All database access uses bound parameters.
- **Graph validation at the API boundary.** Invalid graphs are rejected before they are stored or executed.
- **No secrets in git.** `.env.example` contains only local demo defaults.

## What is not claimed

- There is no user authentication. Anyone who can reach the local API can edit and run workflows. Bind the API to `127.0.0.1`.
- Authorization headers on HTTP nodes are stripped so a demo workflow cannot smuggle credentials through the default client.
- The demo flaky and echo endpoints exist only to exercise retries on loopback.

## Operator checklist

1. Keep `HOST=127.0.0.1`.
2. Leave `HTTP_ACTION_MODE=localhost` unless you have a specific local allowlist.
3. Do not expose this process to a shared network.
4. Treat workflow payloads as untrusted input. They are interpolated into logs and notifications as text, not executed.
