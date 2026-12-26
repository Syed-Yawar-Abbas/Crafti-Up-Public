"""Controlled live MCP client runtime for Crafti-Up.

MCP servers are operator-configured through CRAFTI_MCP_SERVERS. No server
commands or credentials are accepted from API callers. Tool execution is
default-deny and requires an explicit CRAFTI_MCP_ALLOWED_TOOLS entry.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
from dataclasses import dataclass
from typing import Any

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


class MCPConfigurationError(RuntimeError):
    pass


class MCPAccessDenied(PermissionError):
    pass


@dataclass(frozen=True)
class ServerConfig:
    name: str
    command: str
    args: tuple[str, ...]
    env: dict[str, str]


def _json_env(name: str, default: Any) -> Any:
    raw = os.getenv(name)
    if not raw:
        return default
    try:
        return json.loads(raw)
    except json.JSONDecodeError as exc:
        raise MCPConfigurationError(f"{name} must contain valid JSON") from exc


def configured_servers() -> dict[str, ServerConfig]:
    raw = _json_env("CRAFTI_MCP_SERVERS", [])
    if not isinstance(raw, list):
        raise MCPConfigurationError("CRAFTI_MCP_SERVERS must be a JSON array")
    servers: dict[str, ServerConfig] = {}
    for item in raw:
        if not isinstance(item, dict):
            raise MCPConfigurationError("Each MCP server entry must be an object")
        name, command = item.get("name"), item.get("command")
        if not isinstance(name, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,48}", name):
            raise MCPConfigurationError("MCP server names must be 1-48 safe characters")
        if name in servers:
            raise MCPConfigurationError(f"Duplicate MCP server name: {name}")
        if not isinstance(command, str) or not command.strip():
            raise MCPConfigurationError(f"MCP server {name} has no command")
        args = item.get("args", [])
        env = item.get("env", {})
        if not isinstance(args, list) or not all(isinstance(x, str) for x in args):
            raise MCPConfigurationError(f"MCP server {name} args must be strings")
        if not isinstance(env, dict) or not all(isinstance(k, str) and isinstance(v, str) for k, v in env.items()):
            raise MCPConfigurationError(f"MCP server {name} env must be string pairs")
        servers[name] = ServerConfig(name, command, tuple(args), env)
    return servers


def allowed_tools() -> set[str]:
    raw = _json_env("CRAFTI_MCP_ALLOWED_TOOLS", [])
    if not isinstance(raw, list) or not all(isinstance(x, str) for x in raw):
        raise MCPConfigurationError("CRAFTI_MCP_ALLOWED_TOOLS must be a JSON array of server.tool names")
    return set(raw)


def _parameters(server: ServerConfig) -> StdioServerParameters:
    # Only variables explicitly supplied in the server's operator-managed
    # configuration are passed to the child process.
    child_env = {key: value for key, value in server.env.items()}
    return StdioServerParameters(command=server.command, args=list(server.args), env=child_env or None)


async def list_server_tools(server_name: str) -> list[dict[str, Any]]:
    servers = configured_servers()
    server = servers.get(server_name)
    if server is None:
        raise KeyError("MCP server is not configured")
    async with stdio_client(_parameters(server)) as (read_stream, write_stream):
        async with ClientSession(read_stream, write_stream) as session:
            await asyncio.wait_for(session.initialize(), timeout=20)
            result = await asyncio.wait_for(session.list_tools(), timeout=20)
            return [
                {
                    "name": tool.name,
                    "description": tool.description,
                    "input_schema": tool.inputSchema,
                    "enabled": f"{server_name}.{tool.name}" in allowed_tools(),
                }
                for tool in result.tools
            ]


async def call_server_tool(server_name: str, tool_name: str, arguments: dict[str, Any]) -> dict[str, Any]:
    qualified = f"{server_name}.{tool_name}"
    if qualified not in allowed_tools():
        raise MCPAccessDenied(f"Tool is not allowlisted: {qualified}")
    if not isinstance(arguments, dict):
        raise ValueError("Tool arguments must be a JSON object")
    servers = configured_servers()
    server = servers.get(server_name)
    if server is None:
        raise KeyError("MCP server is not configured")
    async with stdio_client(_parameters(server)) as (read_stream, write_stream):
        async with ClientSession(read_stream, write_stream) as session:
            await asyncio.wait_for(session.initialize(), timeout=20)
            available = await asyncio.wait_for(session.list_tools(), timeout=20)
            if tool_name not in {tool.name for tool in available.tools}:
                raise KeyError("Tool is not exposed by the configured MCP server")
            result = await asyncio.wait_for(
                session.call_tool(tool_name, arguments),
                timeout=float(os.getenv("CRAFTI_MCP_CALL_TIMEOUT_SECONDS", "45")),
            )
            return {
                "server": server_name,
                "tool": tool_name,
                "is_error": bool(result.isError),
                "content": [
                    ({"type": item.type, "text": getattr(item, "text", None)}
                     if getattr(item, "type", None) == "text"
                     else {"type": getattr(item, "type", "unknown")})
                    for item in result.content
                ],
                "structured_content": getattr(result, "structuredContent", None),
            }
