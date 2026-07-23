import type { Config } from "./config.js";
import { readFileSync } from "node:fs";
import { isIP, type LookupFunction } from "node:net";
import { Agent, fetch } from "undici";

export class SupersetApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body: unknown,
  ) {
    super(message);
  }
}

export class SupersetClient {
  private csrfToken?: string;
  private readonly dispatcher?: Agent;

  constructor(private readonly config: Config) {
    if (config.clientPfxPath || config.clientCertPath || config.caPath || config.connectIp) {
      const family = config.connectIp ? isIP(config.connectIp) : 0;
      const lookup: LookupFunction | undefined = config.connectIp
        ? (_hostname, options, callback) => {
            if (options.all) {
              callback(null, [{ address: config.connectIp!, family }]);
            } else {
              callback(null, config.connectIp!, family);
            }
          }
        : undefined;
      this.dispatcher = new Agent({
        connect: {
          ...(lookup ? { lookup } : {}),
          ...(config.clientPfxPath
            ? { pfx: readFileSync(config.clientPfxPath), passphrase: config.clientPfxPassphrase }
            : config.clientCertPath && config.clientKeyPath
              ? {
                  cert: readFileSync(config.clientCertPath),
                  key: readFileSync(config.clientKeyPath),
                  passphrase: config.clientKeyPassphrase,
                }
              : {}),
          ...(config.caPath ? { ca: readFileSync(config.caPath) } : {}),
        },
      });
    }
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...this.config.extraHeaders,
    };
    if (this.config.accessToken) headers.Authorization = `Bearer ${this.config.accessToken}`;
    if (this.config.apiKey) headers["X-API-Key"] = this.config.apiKey;
    if (this.config.cookie) headers.Cookie = this.config.cookie;
    return headers;
  }

  private async getCsrfToken(): Promise<string> {
    if (this.csrfToken) return this.csrfToken;
    const response = await this.request<{ result: string }>("GET", "/api/v1/security/csrf_token/");
    this.csrfToken = response.result;
    return this.csrfToken;
  }

  async request<T>(
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body?: unknown,
    query?: Record<string, string>,
  ): Promise<T> {
    const isWrite = method !== "GET";
    if (isWrite && !this.config.enableWrites) {
      throw new Error("Write operations are disabled. Set SUPERSET_ENABLE_WRITES=true to enable them.");
    }
    const url = new URL(`${this.config.baseUrl}${path}`);
    for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
    const headers = this.headers();
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (isWrite && this.config.cookie) headers["X-CSRFToken"] = await this.getCsrfToken();

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);
    try {
      const request = {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      };
      const response = this.dispatcher
        ? await fetch(url, { ...request, dispatcher: this.dispatcher })
        : await globalThis.fetch(url, request);
      const text = await response.text();
      let data: unknown = undefined;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = text;
        }
      }
      if (!response.ok) {
        throw new SupersetApiError(`Superset API ${method} ${path} failed (${response.status})`, response.status, data);
      }
      return data as T;
    } finally {
      clearTimeout(timeout);
    }
  }
}
