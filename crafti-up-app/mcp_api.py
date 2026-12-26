"""Authenticated API surface for operator-configured live MCP servers."""
from __future__ import annotations

import hmac
import os
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field

import mcp_runtime

router = APIRouter(prefix="/api/mcp", tags=["live-mcp"])


def require_mcp_operator(authorization: str | None = Header(default=None)) -> None:
    expected = os.getenv("CRAFTI_MCP_ADMIN_TOKEN", "")
    if not expected:
        raise HTTPException(status_code=503, detail="Live MCP administration is disabled: configure CRAFTI_MCP_ADMIN_TOKEN.")
    supplied = authorization or ""
    if not supplied.startswith("Bearer ") or not hmac.compare_digest(supplied[7:], expected):
        raise HTTPException(status_code=401, detail="Valid MCP operator bearer token required.")


class ToolCall(BaseModel):
    model_config = ConfigDict(extra="forbid")
    arguments: dict[str, Any] = Field(default_factory=dict)


@router.get("/servers", dependencies=[Depends(require_mcp_operator)])
def list_servers():
    try:
        servers = mcp_runtime.configured_servers()
        allowed = sorted(mcp_runtime.allowed_tools())
        return {
            "mode": "live_stdio_mcp",
            "servers": [
                {"name": server.name, "transport": "stdio", "configured": True}
                for server in servers.values()
            ],
            "allowlisted_tools": allowed,
            "note": "A configured server is not considered healthy until its tools are successfully listed.",
        }
    except mcp_runtime.MCPConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.get("/servers/{server_name}/tools", dependencies=[Depends(require_mcp_operator)])
async def list_tools(server_name: str):
    try:
        tools = await mcp_runtime.list_server_tools(server_name)
        return {"server": server_name, "connected": True, "tools": tools}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except (mcp_runtime.MCPConfigurationError, Exception) as exc:
        raise HTTPException(status_code=502, detail=f"MCP connection failed: {type(exc).__name__}") from exc


@router.post("/servers/{server_name}/tools/{tool_name}/call", dependencies=[Depends(require_mcp_operator)])
async def call_tool(server_name: str, tool_name: str, payload: ToolCall):
    try:
        return await mcp_runtime.call_server_tool(server_name, tool_name, payload.arguments)
    except mcp_runtime.MCPAccessDenied as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except mcp_runtime.MCPConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"MCP tool execution failed: {type(exc).__name__}") from exc
