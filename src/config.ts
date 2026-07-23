import { z } from "zod";

const bool = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((value) => (value === undefined ? fallback : value.toLowerCase() === "true"));

const schema = z
  .object({
    SUPERSET_URL: z.string().url(),
    SUPERSET_CONNECT_IP: z.string().ip().optional(),
    SUPERSET_ACCESS_TOKEN: z.string().optional(),
    SUPERSET_API_KEY: z.string().optional(),
    SUPERSET_COOKIE: z.string().optional(),
    SUPERSET_HEADERS_JSON: z.string().optional(),
    SUPERSET_CLIENT_CERT_PATH: z.string().optional(),
    SUPERSET_CLIENT_KEY_PATH: z.string().optional(),
    SUPERSET_CLIENT_KEY_PASSPHRASE: z.string().optional(),
    SUPERSET_CLIENT_PFX_PATH: z.string().optional(),
    SUPERSET_CLIENT_PFX_PASSPHRASE: z.string().optional(),
    SUPERSET_CA_PATH: z.string().optional(),
    SUPERSET_ENABLE_WRITES: bool(false),
    SUPERSET_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  })
  .superRefine((value, ctx) => {
    if (!value.SUPERSET_ACCESS_TOKEN && !value.SUPERSET_API_KEY && !value.SUPERSET_COOKIE && !value.SUPERSET_HEADERS_JSON) {
      ctx.addIssue({ code: "custom", message: "Set at least one Superset authentication method" });
    }
    if ((value.SUPERSET_CLIENT_CERT_PATH && !value.SUPERSET_CLIENT_KEY_PATH) || (!value.SUPERSET_CLIENT_CERT_PATH && value.SUPERSET_CLIENT_KEY_PATH)) {
      ctx.addIssue({ code: "custom", message: "SUPERSET_CLIENT_CERT_PATH and SUPERSET_CLIENT_KEY_PATH must be set together" });
    }
    if (value.SUPERSET_CLIENT_PFX_PATH && value.SUPERSET_CLIENT_CERT_PATH) {
      ctx.addIssue({ code: "custom", message: "Choose either PFX or PEM client certificate configuration, not both" });
    }
  });

export type Config = {
  baseUrl: string;
  connectIp?: string;
  accessToken?: string;
  apiKey?: string;
  cookie?: string;
  extraHeaders: Record<string, string>;
  clientCertPath?: string;
  clientKeyPath?: string;
  clientKeyPassphrase?: string;
  clientPfxPath?: string;
  clientPfxPassphrase?: string;
  caPath?: string;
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
    connectIp: parsed.SUPERSET_CONNECT_IP,
    accessToken: parsed.SUPERSET_ACCESS_TOKEN,
    apiKey: parsed.SUPERSET_API_KEY,
    cookie: parsed.SUPERSET_COOKIE,
    extraHeaders,
    clientCertPath: parsed.SUPERSET_CLIENT_CERT_PATH,
    clientKeyPath: parsed.SUPERSET_CLIENT_KEY_PATH,
    clientKeyPassphrase: parsed.SUPERSET_CLIENT_KEY_PASSPHRASE,
    clientPfxPath: parsed.SUPERSET_CLIENT_PFX_PATH,
    clientPfxPassphrase: parsed.SUPERSET_CLIENT_PFX_PASSPHRASE,
    caPath: parsed.SUPERSET_CA_PATH,
    enableWrites: parsed.SUPERSET_ENABLE_WRITES,
    timeoutMs: parsed.SUPERSET_TIMEOUT_MS,
  };
}
