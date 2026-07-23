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
});
