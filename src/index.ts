#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { SupersetClient, SupersetApiError } from "./client.js";
import { loadConfig } from "./config.js";

const config = loadConfig();
const client = new SupersetClient(config);
const server = new McpServer(
  { name: "superset-mcp", version: "0.1.0" },
  {
    instructions:
      "Inspect datasets and charts before changing them. Dataset SQL is commonly in the `sql` field; chart logic is commonly encoded as JSON in `params` and `query_context`. Writes are disabled unless the operator explicitly enables SUPERSET_ENABLE_WRITES.",
  },
);

const jsonObject = z.record(z.unknown()).describe("JSON object accepted by the matching Superset 6.1 REST API");
const listInput = {
  page: z.number().int().min(0).default(0),
  page_size: z.number().int().min(1).max(100).default(25),
  search: z.string().optional(),
};

function result(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] };
}

function apiQuery(page: number, pageSize: number, search?: string) {
  const filters = search
    ? [{ col: "slice_name", opr: "ct", value: search }]
    : [];
  return JSON.stringify({ page, page_size: pageSize, filters });
}

async function call<T>(fn: () => Promise<T>) {
  try {
    return result(await fn());
  } catch (error) {
    if (error instanceof SupersetApiError) {
      return {
        isError: true,
        content: [{ type: "text" as const, text: JSON.stringify({ error: error.message, status: error.status, details: error.body }, null, 2) }],
      };
    }
    return { isError: true, content: [{ type: "text" as const, text: error instanceof Error ? error.message : String(error) }] };
  }
}

server.registerTool("superset_health", { description: "Verify authentication and Superset API access" }, () =>
  call(() => client.request("GET", "/api/v1/me/")),
);

server.registerTool("list_datasets", { description: "List/search datasets (physical or virtual tables)", inputSchema: listInput }, ({ page, page_size, search }) =>
  call(() => {
    const filters = search ? [{ col: "table_name", opr: "ct", value: search }] : [];
    return client.request("GET", "/api/v1/dataset/", undefined, { q: JSON.stringify({ page, page_size, filters }) });
  }),
);

server.registerTool("get_dataset", { description: "Get dataset details including columns, metrics, and virtual dataset SQL", inputSchema: { id: z.union([z.number().int(), z.string()]) } }, ({ id }) =>
  call(() => client.request("GET", `/api/v1/dataset/${encodeURIComponent(String(id))}`)),
);

server.registerTool("create_dataset", { description: "Create a dataset. For a virtual dataset include database, table_name, schema, and sql as required by your Superset API schema.", inputSchema: { payload: jsonObject } }, ({ payload }) =>
  call(() => client.request("POST", "/api/v1/dataset/", payload)),
);

server.registerTool("update_dataset", { description: "Update a dataset's SQL, columns, metrics, metadata, or ownership", inputSchema: { id: z.number().int(), payload: jsonObject } }, ({ id, payload }) =>
  call(() => client.request("PUT", `/api/v1/dataset/${id}`, payload)),
);

server.registerTool("refresh_dataset", { description: "Refresh a dataset's physical columns from its database", inputSchema: { id: z.number().int() } }, ({ id }) =>
  call(() => client.request("PUT", `/api/v1/dataset/${id}/refresh`)),
);

server.registerTool("list_charts", { description: "List/search charts", inputSchema: listInput }, ({ page, page_size, search }) =>
  call(() => client.request("GET", "/api/v1/chart/", undefined, { q: apiQuery(page, page_size, search) })),
);

server.registerTool("get_chart", { description: "Get chart details including datasource, params, and query_context", inputSchema: { id: z.union([z.number().int(), z.string()]) } }, ({ id }) =>
  call(() => client.request("GET", `/api/v1/chart/${encodeURIComponent(String(id))}`)),
);

server.registerTool("inspect_chart_logic", { description: "Get a chart and decode its JSON-encoded params and query_context so an AI can inspect its query and visualization logic", inputSchema: { id: z.union([z.number().int(), z.string()]) } }, ({ id }) =>
  call(async () => {
    const raw = await client.request<{ result?: Record<string, unknown> }>("GET", `/api/v1/chart/${encodeURIComponent(String(id))}`);
    const chart: Record<string, unknown> = raw.result ?? (raw as Record<string, unknown>);
    const parse = (value: unknown) => {
      if (typeof value !== "string") return value;
      try { return JSON.parse(value); } catch { return value; }
    };
    return { ...chart, params: parse(chart.params), query_context: parse(chart.query_context) };
  }),
);

server.registerTool("create_chart", { description: "Create a chart using a Superset 6.1 chart payload", inputSchema: { payload: jsonObject } }, ({ payload }) =>
  call(() => client.request("POST", "/api/v1/chart/", payload)),
);

server.registerTool("update_chart", { description: "Update chart configuration such as params, query_context, datasource, title, or description", inputSchema: { id: z.number().int(), payload: jsonObject } }, ({ id, payload }) =>
  call(() => client.request("PUT", `/api/v1/chart/${id}`, payload)),
);

server.registerTool("get_openapi_schema", { description: "Read this company's live Superset OpenAPI schema to discover exact payload fields supported by its deployment" }, () =>
  call(() => client.request("GET", "/api/v1/_openapi")),
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error(`superset-mcp connected to ${config.baseUrl}; writes=${config.enableWrites}`);
