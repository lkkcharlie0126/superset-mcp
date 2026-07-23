import { z } from "zod";

const bool = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((value) => (value === undefined ? fallback : value.toLowerCase() === "true"));

const schema = z
  .object({
    SUPERSET_URL: z.string().url(),
    SUPERSET_ACCESS_TOKEN: z.string().optional(),
    SUPERSET_API_KEY: z.string().optional(),
    SUPERSET_COOKIE: z.string().optional(),
    SUPERSET_HEADERS_JSON: z.string().optional(),
    SUPERSET_ENABLE_WRITES: bool(false),
    SUPERSET_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  })
  .superRefine((value, ctx) => {
    if (!value.SUPERSET_ACCESS_TOKEN && !value.SUPERSET_API_KEY && !value.SUPERSET_COOKIE && !value.SUPERSET_HEADERS_JSON) {
      ctx.addIssue({ code: "custom", message: "Set at least one Superset authentication method" });
    }
  });

export type Config = {
  baseUrl: string;
  accessToken?: string;
  apiKey?: string;
  cookie?: string;
  extraHeaders: Record<string, string>;
  enableWrites: boolean;
  timeoutMs: number;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.parse(env);
  let extraHeaders: Record<string, string> = {};
  if (parsed.SUPERSET_HEADERS_JSON) {
    const candidate: unknown = JSON.parse(parsed.SUPERSET_HEADERS_JSON);
    extraHeaders = z.record(z.string()).parse(candidate);
  }
  return {
    baseUrl: parsed.SUPERSET_URL.replace(/\/+$/, ""),
    accessToken: parsed.SUPERSET_ACCESS_TOKEN,
    apiKey: parsed.SUPERSET_API_KEY,
    cookie: parsed.SUPERSET_COOKIE,
    extraHeaders,
    enableWrites: parsed.SUPERSET_ENABLE_WRITES,
    timeoutMs: parsed.SUPERSET_TIMEOUT_MS,
  };
}
