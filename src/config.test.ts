import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

describe("loadConfig", () => {
  it("normalizes URL and defaults to read-only", () => {
    const config = loadConfig({
      SUPERSET_URL: "https://superset.example.com/",
      SUPERSET_ACCESS_TOKEN: "token",
    });
    expect(config.baseUrl).toBe("https://superset.example.com");
    expect(config.enableWrites).toBe(false);
  });

  it("requires authentication", () => {
    expect(() => loadConfig({ SUPERSET_URL: "https://superset.example.com" })).toThrow();
  });

  it("accepts an optional connection IP for a tunnel", () => {
    const config = loadConfig({
      SUPERSET_URL: "https://superset.example.com:18088",
      SUPERSET_CONNECT_IP: "127.0.0.1",
      SUPERSET_ACCESS_TOKEN: "token",
    });
    expect(config.connectIp).toBe("127.0.0.1");
  });

  it("rejects a non-IP tunnel target", () => {
    expect(() =>
      loadConfig({
        SUPERSET_URL: "https://superset.example.com:18088",
        SUPERSET_CONNECT_IP: "localhost",
        SUPERSET_ACCESS_TOKEN: "token",
      }),
    ).toThrow();
  });
});
