import type { Config } from "./config.js";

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

  constructor(private readonly config: Config) {}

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
      const response = await fetch(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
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
