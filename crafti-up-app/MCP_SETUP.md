# Crafti-Up live MCP runtime — operator setup

The application now has an opt-in stdio MCP client bridge. It is not connected
to any third-party service until the operator configures servers and secrets
in the Google AI Studio deployment environment.

## Required environment variables

- `CRAFTI_MCP_ADMIN_TOKEN`: long random secret used as a bearer token for the
  MCP administration API. Never put it in frontend JavaScript.
- `CRAFTI_MCP_SERVERS`: JSON array of operator-managed server processes.
- `CRAFTI_MCP_ALLOWED_TOOLS`: JSON array of explicitly approved
  `server_name.tool_name` identifiers. Empty by default.
- `CRAFTI_MCP_CALL_TIMEOUT_SECONDS`: optional tool timeout (default 45).

Example configuration (illustrative only; it does not connect a real provider):

```json
[
  {
    "name": "internal-demo",
    "command": "python",
    "args": ["-m", "your_mcp_server"],
    "env": {}
  }
]
```

## API

All endpoints require `Authorization: Bearer <CRAFTI_MCP_ADMIN_TOKEN>`.

- `GET /api/mcp/servers` — configured server inventory.
- `GET /api/mcp/servers/{server_name}/tools` — starts the configured process,
  negotiates MCP, and returns its live tool list.
- `POST /api/mcp/servers/{server_name}/tools/{tool_name}/call` — invokes a
  tool only when its fully qualified name is allowlisted.

## Safety and limitations

- Server commands and credentials come only from deployment configuration,
  never from browser/API request bodies.
- Tool calls are default-deny. No tool is enabled until explicitly allowlisted.
- The admin token is mandatory; without it, the API returns 503.
- This initial bridge uses stdio and starts a server process for each request.
  Persistent sessions, remote Streamable HTTP transport, OAuth flows, user-
  scoped credentials, approval workflows, and production worker supervision
  are subsequent milestones.
- A server appearing in configuration is not evidence of a healthy connection.
  Only a successful MCP initialize/list-tools exchange establishes connectivity.
- Do not allowlist write, financial, publishing, shell, or deployment tools
  until approval gates and scoped credentials are implemented.
