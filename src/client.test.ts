import { afterEach, describe, expect, it, vi } from "vitest";
import { SupersetClient } from "./client.js";
import type { Config } from "./config.js";

const config: Config = {
  baseUrl: "https://superset.example.com",
  accessToken: "secret",
  extraHeaders: {},
  enableWrites: false,
  timeoutMs: 1000,
};

afterEach(() => vi.restoreAllMocks());

describe("SupersetClient", () => {
  it("adds bearer authentication", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response('{"result":[]}', { status: 200 }));
    await new SupersetClient(config).request("GET", "/api/v1/dataset/");
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get("authorization")).toBe("Bearer secret");
  });

  it("blocks writes by default", async () => {
    await expect(new SupersetClient(config).request("POST", "/api/v1/chart/", {})).rejects.toThrow("disabled");
  });
});
