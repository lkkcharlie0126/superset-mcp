# Superset MCP

A local, stdio MCP server that lets an AI inspect and manage Apache Superset 6.1 datasets and charts through Superset's REST API.

## Capabilities

- List and inspect datasets, including virtual dataset SQL, columns, and metrics
- Browse database connections, physical tables, and table metadata
- Create physical or SQL-backed virtual datasets; update and refresh datasets
- List and inspect charts
- List dashboards and inspect all datasets and charts used by a dashboard
- Create, update, and copy dashboards, including layout, filters, ownership, roles, and publication state
- Decode chart `params` and `query_context` to expose chart/query logic
- Create and update charts
- Read the deployment's live OpenAPI schema
- Read-only by default; writes require an explicit environment flag
- MCP read/write annotations let compatible hosts prompt before write operations
- Create, search, rename, bind, and unbind custom tags for charts, dashboards, and datasets

## Requirements

- Node.js 20+
- A Superset account with API permissions for the desired datasets/charts
- One authentication method:
  - Superset 6.1 API key (recommended for a dedicated service account)
  - JWT access token
  - Browser session cookie (works with Google SSO, but expires)
  - Company-specific proxy headers
- Optional mTLS client certificate in PKCS#12 (`.p12`/`.pfx`) or PEM format

Superset 6.1 supports long-lived API keys when an administrator enables `FAB_API_KEY_ENABLED` and the matching feature flag. For production, ask your administrator for a least-privilege service account and API key.

## Install

```bash
npm install
npm run build
```

## Configure an MCP host

The MCP host must pass secrets as environment variables. Do not commit `.env`.

```json
{
  "mcpServers": {
    "superset": {
      "command": "node",
      "args": ["/absolute/path/to/superset-mcp/dist/index.js"],
      "env": {
        "SUPERSET_URL": "https://superset.example.com",
        "SUPERSET_API_KEY": "your-api-key",
        "SUPERSET_ENABLE_WRITES": "false"
      }
    }
  }
}
```

### SSH tunnel

To connect through a local TCP tunnel while preserving the Superset hostname
for TLS SNI and the HTTP `Host` header, include the tunnel port in
`SUPERSET_URL` and override only DNS resolution:

```bash
SUPERSET_URL=https://superset.example.com:18088
SUPERSET_CONNECT_IP=127.0.0.1
```

This setting affects only this MCP process and does not require an
`/etc/hosts` entry.

### Google SSO fallback

If your administrator cannot issue an API key, sign in to Superset in your browser, copy the `Cookie` request header from a successful Superset API request in DevTools, and set it as `SUPERSET_COOKIE`. The server automatically requests a CSRF token for writes. Cookies expire and should only be stored in the MCP host's secret/environment configuration.

If the company proxy requires a client certificate, configure either a PKCS#12 file:

```bash
SUPERSET_CLIENT_PFX_PATH=/absolute/path/to/company-certificate.p12
SUPERSET_CLIENT_PFX_PASSPHRASE=your-passphrase
```

or PEM files:

```bash
SUPERSET_CLIENT_CERT_PATH=/absolute/path/to/client.crt
SUPERSET_CLIENT_KEY_PATH=/absolute/path/to/client.key
SUPERSET_CLIENT_KEY_PASSPHRASE=your-passphrase
```

Certificate paths must be absolute. Never commit certificate files or passphrases.

## Safe write workflow

1. Start with `SUPERSET_ENABLE_WRITES=false`.
2. Ask the AI to inspect the target dataset/chart and the live OpenAPI schema.
3. Enable writes only after reviewing the planned payload.
4. Prefer creating a new chart before changing a shared production chart.

## Tools

Dashboard tools: `list_dashboards`, `get_dashboard`, `get_dashboard_datasets`, `get_dashboard_charts`, `create_dashboard`, `update_dashboard`, and `copy_dashboard`.

Dataset discovery and management: `list_databases`, `list_database_tables`, `get_database_table_metadata`, `list_datasets`, `get_dataset`, `create_physical_dataset`, `create_virtual_dataset`, `create_dataset`, `update_dataset`, and `refresh_dataset`.

Chart and system tools: `list_charts`, `get_chart`, `inspect_chart_logic`, `create_chart`, `update_chart`, `superset_health`, and `get_openapi_schema`.

Tag tools: `list_tags`, `get_tag`, `find_assets_by_tag`, `create_tag`, `update_tag`, `add_tags_to_asset`, and `remove_tag_from_asset`.

## Development

```bash
npm run typecheck
npm test
```

## License

MIT
