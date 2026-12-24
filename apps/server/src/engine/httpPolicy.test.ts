import { describe, expect, it } from "vitest";
import { loadConfig } from "../config.js";
import { assertHttpUrlAllowed } from "./httpPolicy.js";

describe("HTTP action policy", () => {
  it("allows loopback URLs in the default localhost mode", async () => {
    const config = loadConfig({ httpActionMode: "localhost" });
    const url = await assertHttpUrlAllowed("http://127.0.0.1:8787/demo/echo", config);
    expect(url.hostname).toBe("127.0.0.1");
  });

  it("refuses public hosts in the default demo configuration", async () => {
    const config = loadConfig({ httpActionMode: "localhost" });
    await expect(assertHttpUrlAllowed("https://example.com/secret", config)).rejects.toThrow(
      /loopback hosts/,
    );
  });

  it("fails closed when HTTP actions are disabled", async () => {
    const config = loadConfig({ httpActionMode: "disabled" });
    await expect(assertHttpUrlAllowed("http://127.0.0.1:8787/demo/echo", config)).rejects.toThrow(
      /disabled/,
    );
  });

  it("rejects credentialed URLs", async () => {
    const config = loadConfig({ httpActionMode: "localhost" });
    await expect(assertHttpUrlAllowed("http://user:pass@127.0.0.1/demo/echo", config)).rejects.toThrow(
      /credentials/,
    );
  });
});
