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
      "Inspect dashboards, datasets, charts, databases, and physical table metadata before changing them. Before updating a dashboard, call get_dashboard and get_dashboard_charts; preserve position_json and json_metadata unless intentionally changing layout or filters. Dataset SQL is commonly in `sql`; chart logic is commonly in `params` and `query_context`. Writes are disabled unless SUPERSET_ENABLE_WRITES is explicitly enabled.",
  },
);

const jsonObject = z.record(z.unknown()).describe("JSON object accepted by the matching Superset 6.1 REST API");
const listInput = {
  page: z.number().int().min(0).default(0),
  page_size: z.number().int().min(1).max(100).default(25),
  search: z.string().optional(),
};
const readOnlyAnnotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const createAnnotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const updateAnnotations = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true };
const assetTypeSchema = z.enum(["chart", "dashboard", "dataset"]);
const assetTypeIds = { chart: 2, dashboard: 3, dataset: 4 } as const;

function result(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) ?? "null" }] };
}

function apiQuery(page: number, pageSize: number, search?: string) {
  const filters = search
    ? [{ col: "slice_name", opr: "ct", value: search }]
    : [];
  return JSON.stringify({ page, page_size: pageSize, filters });
}

function listQuery(page: number, pageSize: number, search?: string, searchColumn = "name") {
  const filters = search ? [{ col: searchColumn, opr: "ct", value: search }] : [];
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

server.registerTool("superset_health", { description: "Verify authentication and Superset API access", annotations: readOnlyAnnotations }, () =>
  call(() => client.request("GET", "/api/v1/me/")),
);

server.registerTool("list_dashboards", { description: "List or search dashboards by title", inputSchema: listInput, annotations: readOnlyAnnotations }, ({ page, page_size, search }) =>
  call(() => client.request("GET", "/api/v1/dashboard/", undefined, { q: listQuery(page, page_size, search, "dashboard_title") })),
);

server.registerTool("get_dashboard", { description: "Get dashboard metadata, layout, filters, ownership, and configuration", inputSchema: { id_or_slug: z.union([z.number().int(), z.string()]) }, annotations: readOnlyAnnotations }, ({ id_or_slug }) =>
  call(() => client.request("GET", `/api/v1/dashboard/${encodeURIComponent(String(id_or_slug))}`)),
);

server.registerTool("get_dashboard_datasets", { description: "Get every dataset/table used by a dashboard, including columns and metrics", inputSchema: { id_or_slug: z.union([z.number().int(), z.string()]) }, annotations: readOnlyAnnotations }, ({ id_or_slug }) =>
  call(() => client.request("GET", `/api/v1/dashboard/${encodeURIComponent(String(id_or_slug))}/datasets`)),
);

server.registerTool("get_dashboard_charts", { description: "Get every chart in a dashboard, including decoded form_data query and visualization logic", inputSchema: { id_or_slug: z.union([z.number().int(), z.string()]) }, annotations: readOnlyAnnotations }, ({ id_or_slug }) =>
  call(() => client.request("GET", `/api/v1/dashboard/${encodeURIComponent(String(id_or_slug))}/charts`)),
);

server.registerTool(
  "create_dashboard",
  {
    description: "Create a dashboard. Payload may include dashboard_title, slug, published, owners, roles, position_json, json_metadata, css, theme_id, and certification fields.",
    inputSchema: { payload: jsonObject },
    annotations: createAnnotations,
  },
  ({ payload }) => call(() => client.request("POST", "/api/v1/dashboard/", payload)),
);

server.registerTool(
  "update_dashboard",
  {
    description: "Update a dashboard's title, publication state, owners, roles, layout, filters, CSS, slug, theme, or metadata. Inspect it first and preserve position_json/json_metadata unless intentionally replacing them.",
    inputSchema: { id: z.number().int(), payload: jsonObject },
    annotations: updateAnnotations,
  },
  ({ id, payload }) => call(() => client.request("PUT", `/api/v1/dashboard/${id}`, payload)),
);

server.registerTool(
  "copy_dashboard",
  {
    description: "Copy an existing dashboard, optionally duplicating all charts. json_metadata is required by Superset 6.1; obtain it from get_dashboard.",
    inputSchema: {
      id_or_slug: z.union([z.number().int(), z.string()]),
      json_metadata: z.string(),
      dashboard_title: z.string().max(500).optional(),
      duplicate_charts: z.boolean().default(false),
      css: z.string().optional(),
    },
    annotations: createAnnotations,
  },
  ({ id_or_slug, json_metadata, dashboard_title, duplicate_charts, css }) =>
    call(() =>
      client.request("POST", `/api/v1/dashboard/${encodeURIComponent(String(id_or_slug))}/copy/`, {
        json_metadata,
        duplicate_slices: duplicate_charts,
        ...(dashboard_title !== undefined ? { dashboard_title } : {}),
        ...(css !== undefined ? { css } : {}),
      }),
    ),
);

server.registerTool("list_databases", { description: "List or search Superset database connections before browsing or creating datasets", inputSchema: listInput, annotations: readOnlyAnnotations }, ({ page, page_size, search }) =>
  call(() => client.request("GET", "/api/v1/database/", undefined, { q: listQuery(page, page_size, search, "database_name") })),
);

server.registerTool(
  "list_database_tables",
  {
    description: "List physical tables and views in a database and schema",
    annotations: readOnlyAnnotations,
    inputSchema: {
      database_id: z.number().int(),
      schema: z.string(),
      catalog: z.string().optional(),
      page: z.number().int().min(0).default(0),
      page_size: z.number().int().min(1).max(100).default(100),
    },
  },
  ({ database_id, schema, catalog, page, page_size }) =>
    call(() =>
      client.request("GET", `/api/v1/database/${database_id}/tables/`, undefined, {
        q: JSON.stringify({ schema_name: schema, catalog_name: catalog, page, page_size }),
      }),
    ),
);

server.registerTool(
  "get_database_table_metadata",
  {
    description: "Inspect a physical table's columns, keys, indexes, and generated SELECT query before creating a dataset",
    annotations: readOnlyAnnotations,
    inputSchema: {
      database_id: z.number().int(),
      table_name: z.string().min(1),
      schema: z.string().min(1),
      catalog: z.string().optional(),
    },
  },
  ({ database_id, table_name, schema, catalog }) =>
    call(() =>
      client.request(
        "GET",
        `/api/v1/database/${database_id}/table/${encodeURIComponent(table_name)}/${encodeURIComponent(schema)}/`,
        undefined,
        catalog ? { catalog_name: catalog } : undefined,
      ),
    ),
);

server.registerTool("list_datasets", { description: "List/search datasets (physical or virtual tables)", inputSchema: listInput, annotations: readOnlyAnnotations }, ({ page, page_size, search }) =>
  call(() => {
    const filters = search ? [{ col: "table_name", opr: "ct", value: search }] : [];
    return client.request("GET", "/api/v1/dataset/", undefined, { q: JSON.stringify({ page, page_size, filters }) });
  }),
);

server.registerTool("get_dataset", { description: "Get dataset details including columns, metrics, and virtual dataset SQL", inputSchema: { id: z.union([z.number().int(), z.string()]) }, annotations: readOnlyAnnotations }, ({ id }) =>
  call(() => client.request("GET", `/api/v1/dataset/${encodeURIComponent(String(id))}`)),
);

server.registerTool("create_dataset", { description: "Create a dataset. For a virtual dataset include database, table_name, schema, and sql as required by your Superset API schema.", inputSchema: { payload: jsonObject }, annotations: createAnnotations }, ({ payload }) =>
  call(() => client.request("POST", "/api/v1/dataset/", payload)),
);

server.registerTool(
  "create_physical_dataset",
  {
    description: "Register an existing physical database table or view as a Superset dataset",
    annotations: createAnnotations,
    inputSchema: {
      database_id: z.number().int(),
      table_name: z.string().min(1),
      schema: z.string().optional(),
      catalog: z.string().optional(),
      owner_ids: z.array(z.number().int()).optional(),
    },
  },
  ({ database_id, table_name, schema, catalog, owner_ids }) =>
    call(() =>
      client.request("POST", "/api/v1/dataset/", {
        database: database_id,
        table_name,
        ...(schema !== undefined ? { schema } : {}),
        ...(catalog !== undefined ? { catalog } : {}),
        ...(owner_ids !== undefined ? { owners: owner_ids } : {}),
      }),
    ),
);

server.registerTool(
  "create_virtual_dataset",
  {
    description: "Create a virtual Superset dataset backed by SQL. Inspect a similar dataset and validate SQL before calling.",
    annotations: createAnnotations,
    inputSchema: {
      database_id: z.number().int(),
      dataset_name: z.string().min(1),
      sql: z.string().min(1),
      schema: z.string().optional(),
      catalog: z.string().optional(),
      owner_ids: z.array(z.number().int()).optional(),
      template_params: z.string().optional(),
    },
  },
  ({ database_id, dataset_name, sql, schema, catalog, owner_ids, template_params }) =>
    call(() =>
      client.request("POST", "/api/v1/dataset/", {
        database: database_id,
        table_name: dataset_name,
        sql,
        ...(schema !== undefined ? { schema } : {}),
        ...(catalog !== undefined ? { catalog } : {}),
        ...(owner_ids !== undefined ? { owners: owner_ids } : {}),
        ...(template_params !== undefined ? { template_params } : {}),
      }),
    ),
);

server.registerTool("update_dataset", { description: "Update a dataset's SQL, columns, metrics, metadata, or ownership", inputSchema: { id: z.number().int(), payload: jsonObject }, annotations: updateAnnotations }, ({ id, payload }) =>
  call(() => client.request("PUT", `/api/v1/dataset/${id}`, payload)),
);

server.registerTool("refresh_dataset", { description: "Refresh a dataset's physical columns from its database", inputSchema: { id: z.number().int() }, annotations: updateAnnotations }, ({ id }) =>
  call(() => client.request("PUT", `/api/v1/dataset/${id}/refresh`)),
);

server.registerTool("list_charts", { description: "List/search charts", inputSchema: listInput, annotations: readOnlyAnnotations }, ({ page, page_size, search }) =>
  call(() => client.request("GET", "/api/v1/chart/", undefined, { q: apiQuery(page, page_size, search) })),
);

server.registerTool("get_chart", { description: "Get chart details including datasource, params, and query_context", inputSchema: { id: z.union([z.number().int(), z.string()]) }, annotations: readOnlyAnnotations }, ({ id }) =>
  call(() => client.request("GET", `/api/v1/chart/${encodeURIComponent(String(id))}`)),
);

server.registerTool("inspect_chart_logic", { description: "Get a chart and decode its JSON-encoded params and query_context so an AI can inspect its query and visualization logic", inputSchema: { id: z.union([z.number().int(), z.string()]) }, annotations: readOnlyAnnotations }, ({ id }) =>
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

server.registerTool("create_chart", { description: "Create a chart using a Superset 6.1 chart payload", inputSchema: { payload: jsonObject }, annotations: createAnnotations }, ({ payload }) =>
  call(() => client.request("POST", "/api/v1/chart/", payload)),
);

server.registerTool("update_chart", { description: "Update chart configuration such as params, query_context, datasource, title, or description", inputSchema: { id: z.number().int(), payload: jsonObject }, annotations: updateAnnotations }, ({ id, payload }) =>
  call(() => client.request("PUT", `/api/v1/chart/${id}`, payload)),
);

server.registerTool("get_openapi_schema", { description: "Read this company's live Superset OpenAPI schema to discover exact payload fields supported by its deployment", annotations: readOnlyAnnotations }, () =>
  call(() => client.request("GET", "/api/v1/_openapi")),
);

server.registerTool(
  "list_tags",
  {
    description: "List or search tags. By default returns only custom user-managed tags; set include_implicit to include generated owner, type, and favorite tags.",
    inputSchema: {
      page: z.number().int().min(0).default(0),
      page_size: z.number().int().min(1).max(100).default(25),
      search: z.string().optional(),
      include_implicit: z.boolean().default(false),
    },
    annotations: readOnlyAnnotations,
  },
  ({ page, page_size, search, include_implicit }) =>
    call(() => {
      const filters: Array<{ col: string; opr: string; value: string | number }> = [];
      if (search) filters.push({ col: "name", opr: "ct", value: search });
      if (!include_implicit) filters.push({ col: "type", opr: "eq", value: 1 });
      return client.request("GET", "/api/v1/tag/", undefined, {
        q: JSON.stringify({ page, page_size, filters }),
      });
    }),
);

server.registerTool(
  "get_tag",
  {
    description: "Get a tag's details by numeric ID",
    inputSchema: { tag_id: z.number().int().positive() },
    annotations: readOnlyAnnotations,
  },
  ({ tag_id }) => call(() => client.request("GET", `/api/v1/tag/${tag_id}`)),
);

server.registerTool(
  "find_assets_by_tag",
  {
    description: "Find charts, dashboards, or datasets associated with a tag ID or exact tag name",
    inputSchema: {
      tag_id: z.number().int().positive().optional(),
      tag_name: z.string().min(1).optional(),
      asset_types: z.array(assetTypeSchema).optional(),
    },
    annotations: readOnlyAnnotations,
  },
  ({ tag_id, tag_name, asset_types }) =>
    call(() => {
      if (tag_id === undefined && tag_name === undefined) {
        throw new Error("Provide tag_id or tag_name");
      }
      return client.request("GET", "/api/v1/tag/get_objects/", undefined, {
        ...(tag_id !== undefined ? { tagIds: String(tag_id) } : { tags: tag_name! }),
        ...(asset_types?.length ? { types: asset_types.join(",") } : {}),
      });
    }),
);

server.registerTool(
  "create_tag",
  {
    description: "Create a custom tag, optionally binding it to charts, dashboards, or datasets in the same operation",
    inputSchema: {
      name: z.string().min(1).max(250),
      description: z.string().optional(),
      assets: z.array(z.object({ type: assetTypeSchema, id: z.number().int().positive() })).optional(),
    },
    annotations: createAnnotations,
  },
  ({ name, description, assets }) =>
    call(() =>
      client.request("POST", "/api/v1/tag/", {
        name,
        ...(description !== undefined ? { description } : {}),
        ...(assets?.length ? { objects_to_tag: assets.map((asset) => [asset.type, asset.id]) } : {}),
      }),
    ),
);

server.registerTool(
  "update_tag",
  {
    description: "Rename a custom tag or update its description. Existing asset bindings are preserved unless objects_to_tag is supplied through the generic API.",
    inputSchema: {
      tag_id: z.number().int().positive(),
      name: z.string().min(1).max(250).optional(),
      description: z.string().nullable().optional(),
    },
    annotations: updateAnnotations,
  },
  ({ tag_id, name, description }) => {
    if (name === undefined && description === undefined) {
      return call(async () => {
        throw new Error("Provide name or description to update");
      });
    }
    return call(() =>
      client.request("PUT", `/api/v1/tag/${tag_id}`, {
        ...(name !== undefined ? { name } : {}),
        ...(description !== undefined ? { description } : {}),
      }),
    );
  },
);

server.registerTool(
  "add_tags_to_asset",
  {
    description: "Add one or more custom tags to a chart, dashboard, or dataset. Missing tag names are created by Superset.",
    inputSchema: {
      asset_type: assetTypeSchema,
      asset_id: z.number().int().positive(),
      tag_names: z.array(z.string().min(1).max(250)).min(1),
    },
    annotations: createAnnotations,
  },
  ({ asset_type, asset_id, tag_names }) =>
    call(() =>
      client.request("POST", `/api/v1/tag/${assetTypeIds[asset_type]}/${asset_id}/`, {
        properties: { tags: tag_names },
      }),
    ),
);

server.registerTool(
  "remove_tag_from_asset",
  {
    description: "Remove one custom tag binding from a chart, dashboard, or dataset without deleting the tag itself",
    inputSchema: {
      asset_type: assetTypeSchema,
      asset_id: z.number().int().positive(),
      tag_name: z.string().min(1).max(250),
    },
    annotations: updateAnnotations,
  },
  ({ asset_type, asset_id, tag_name }) =>
    call(() =>
      client.request(
        "DELETE",
        `/api/v1/tag/${assetTypeIds[asset_type]}/${asset_id}/${encodeURIComponent(tag_name)}/`,
      ),
    ),
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error(`superset-mcp connected to ${config.baseUrl}; writes=${config.enableWrites}`);
