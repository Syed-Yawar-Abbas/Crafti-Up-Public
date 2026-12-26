"""MCP client supporting operator-configured stdio and Streamable HTTP servers.

Remote credentials are deployment secrets, never accepted from API payloads.
Tool execution is deny-by-default and can be restricted per agent/role.
"""
from __future__ import annotations
import asyncio, json, os, re
from dataclasses import dataclass
from typing import Any
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from mcp.client.streamable_http import streamablehttp_client

class MCPConfigurationError(RuntimeError): pass
class MCPAccessDenied(PermissionError): pass

@dataclass(frozen=True)
class ServerConfig:
    name: str
    transport: str
    command: str = ""
    args: tuple[str, ...] = ()
    env: dict[str, str] | None = None
    url: str = ""
    headers: dict[str, str] | None = None

def _json_env(name: str, default: Any) -> Any:
    try: return json.loads(os.getenv(name, "") or json.dumps(default))
    except json.JSONDecodeError as exc: raise MCPConfigurationError(f"{name} must contain valid JSON") from exc

def configured_servers() -> dict[str, ServerConfig]:
    raw = _json_env("CRAFTI_MCP_SERVERS", [])
    if not isinstance(raw, list): raise MCPConfigurationError("CRAFTI_MCP_SERVERS must be a JSON array")
    result = {}
    for item in raw:
        if not isinstance(item, dict): raise MCPConfigurationError("Each MCP server must be an object")
        name=item.get("name"); transport=item.get("transport","stdio")
        if not isinstance(name,str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,48}",name): raise MCPConfigurationError("Invalid MCP server name")
        if name in result: raise MCPConfigurationError(f"Duplicate MCP server: {name}")
        if transport == "stdio":
            command=item.get("command"); args=item.get("args",[]); env=item.get("env",{})
            if not isinstance(command,str) or not command: raise MCPConfigurationError(f"{name}: command required")
            if not isinstance(args,list) or not all(isinstance(x,str) for x in args): raise MCPConfigurationError(f"{name}: args must be strings")
            if not isinstance(env,dict) or not all(isinstance(k,str) and isinstance(v,str) for k,v in env.items()): raise MCPConfigurationError(f"{name}: env must be string pairs")
            result[name]=ServerConfig(name,transport,command,tuple(args),env=env)
        elif transport == "streamable_http":
            url=item.get("url"); headers=item.get("headers",{})
            if not isinstance(url,str) or not url.startswith("https://"): raise MCPConfigurationError(f"{name}: remote MCP URL must use HTTPS")
            if not isinstance(headers,dict) or not all(isinstance(k,str) and isinstance(v,str) for k,v in headers.items()): raise MCPConfigurationError(f"{name}: headers must be string pairs")
            result[name]=ServerConfig(name,transport,url=url,headers=headers)
        else: raise MCPConfigurationError(f"{name}: transport must be stdio or streamable_http")
    return result

def allowed_tools() -> set[str]:
    value=_json_env("CRAFTI_MCP_ALLOWED_TOOLS",[])
    if not isinstance(value,list) or not all(isinstance(x,str) for x in value): raise MCPConfigurationError("CRAFTI_MCP_ALLOWED_TOOLS must be an array")
    return set(value)

def _agent_policy(agent_id: str | None, role: str | None, qualified: str) -> bool:
    # Global allowlist is necessary but not sufficient. Optional JSON grants
    # are keyed by role and agent; explicit agent grants take precedence.
    grants=_json_env("CRAFTI_MCP_AGENT_GRANTS",{})
    if not grants: return True
    if agent_id and qualified in grants.get("agents",{}).get(str(agent_id),[]): return True
    if role and qualified in grants.get("roles",{}).get(role,[]): return True
    return False

def _stdio_parameters(server: ServerConfig):
    env=os.environ.copy()
    env.update(server.env or {})
    return StdioServerParameters(command=server.command,args=list(server.args),env=env)

async def _session(server: ServerConfig):
    """Async context manager yielding initialized session; transport is short-lived per request."""
    from contextlib import asynccontextmanager
    @asynccontextmanager
    async def manager():
        if server.transport == "stdio":
            async with stdio_client(_stdio_parameters(server)) as (read,write):
                async with ClientSession(read,write) as session:
                    await asyncio.wait_for(session.initialize(),timeout=25)
                    yield session
        else:
            async with streamablehttp_client(server.url,headers=server.headers or {}) as (read,write,_):
                async with ClientSession(read,write) as session:
                    await asyncio.wait_for(session.initialize(),timeout=25)
                    yield session
    return manager()

async def list_server_tools(server_name: str) -> list[dict[str,Any]]:
    server=configured_servers().get(server_name)
    if not server: raise KeyError("MCP server is not configured")
    async with await _session(server) as session:
        result=await asyncio.wait_for(session.list_tools(),timeout=25)
        allow=allowed_tools()
        return [{"name":t.name,"description":t.description,"input_schema":t.inputSchema,
                 "enabled":f"{server_name}.{t.name}" in allow} for t in result.tools]

async def call_server_tool(server_name: str,tool_name: str,arguments: dict[str,Any],
                           agent_id: str|None=None,role: str|None=None) -> dict[str,Any]:
    qualified=f"{server_name}.{tool_name}"
    if qualified not in allowed_tools() or not _agent_policy(agent_id,role,qualified):
        raise MCPAccessDenied(f"Tool not granted to this principal: {qualified}")
    if not isinstance(arguments,dict): raise ValueError("Tool arguments must be an object")
    server=configured_servers().get(server_name)
    if not server: raise KeyError("MCP server is not configured")
    async with await _session(server) as session:
        available=await asyncio.wait_for(session.list_tools(),timeout=25)
        if tool_name not in {t.name for t in available.tools}: raise KeyError("Tool is not exposed by MCP server")
        result=await asyncio.wait_for(session.call_tool(tool_name,arguments),timeout=float(os.getenv("CRAFTI_MCP_CALL_TIMEOUT_SECONDS","45")))
        return {"server":server_name,"tool":tool_name,"is_error":bool(result.isError),
                "content":[{"type":getattr(c,"type","unknown"),"text":getattr(c,"text",None)} for c in result.content],
                "structured_content":getattr(result,"structuredContent",None)}
