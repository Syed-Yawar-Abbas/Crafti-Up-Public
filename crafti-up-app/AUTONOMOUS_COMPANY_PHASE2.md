# Autonomous company phase 2 — operator deployment

## New capabilities in this phase
- MCP supports stdio and remote Streamable HTTP over HTTPS.
- Remote authorization headers are supplied only from deployment secrets.
- Tool access requires a global allowlist and can additionally be constrained by CRAFTI_MCP_AGENT_GRANTS.
- A durable SQLite objective/task queue persists objectives, task state, leases, retries, and event history.

## Environment configuration
- CRAFTI_MCP_ADMIN_TOKEN: secret bearer token for the management endpoints.
- CRAFTI_MCP_SERVERS: JSON array. For remote servers use {"name":"provider","transport":"streamable_http","url":"https://mcp.example.com/mcp","headers":{"Authorization":"Bearer YOUR_SECRET"}}. Put the real token in a secret-managed environment value; do not commit it.
- CRAFTI_MCP_ALLOWED_TOOLS: JSON array of "server.tool" grants.
- CRAFTI_MCP_AGENT_GRANTS: optional JSON object {"roles":{"developer":["github.search_repositories"]},"agents":{"agent-17":["github.create_issue"]}}. A non-empty policy denies unspecified agents/roles.
- CRAFTI_AUTONOMY_DB: durable writable path for task state. Persistent storage/backup must be configured by the hosting environment.

## Limitations that must not be mistaken for completion
- The task queue is an orchestration primitive, not a complete AI planner or worker fleet. It needs a trusted LLM planning adapter, worker process supervision, and department-specific execution handlers.
- Streamable HTTP support uses bearer/custom headers configured by the operator. Full interactive OAuth authorization-code flow and refresh-token lifecycle are not implemented in this phase.
- Health checks are active MCP initialize/list-tools probes, not background persistent sessions.
- SQLite is suitable only when the deployed runtime provides durable attached storage and a single-writer strategy. Multi-instance production requires managed PostgreSQL and backups.
- No third-party server is enabled by default. Never mark a connector live until its connection test succeeds.
- Payment endpoints remain simulated unless a separate, signed, idempotent payment provider integration is implemented and independently tested.
