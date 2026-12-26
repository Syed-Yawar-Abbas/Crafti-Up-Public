"""MCP operator endpoints. Configure secrets and servers only in deployment settings."""
from __future__ import annotations
import hmac, os
from typing import Any
from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field
import mcp_runtime
router=APIRouter(prefix="/api/mcp",tags=["live-mcp"])
def require_operator(authorization: str|None=Header(default=None)):
    expected=os.getenv("CRAFTI_MCP_ADMIN_TOKEN","")
    supplied=authorization or ""
    if not expected: raise HTTPException(503,"MCP administration is disabled")
    if not supplied.startswith("Bearer ") or not hmac.compare_digest(supplied[7:],expected): raise HTTPException(401,"Operator token required")
class ToolCall(BaseModel):
    model_config=ConfigDict(extra="forbid")
    arguments: dict[str,Any]=Field(default_factory=dict)
    agent_id: str|None=None
    role: str|None=None
@router.get("/servers",dependencies=[Depends(require_operator)])
def servers():
    try:
        return {"mode":"live_mcp","servers":[{"name":s.name,"transport":s.transport} for s in mcp_runtime.configured_servers().values()],
                "allowlisted_tools":sorted(mcp_runtime.allowed_tools())}
    except mcp_runtime.MCPConfigurationError as e: raise HTTPException(503,str(e))
@router.get("/servers/{server_name}/tools",dependencies=[Depends(require_operator)])
async def tools(server_name:str):
    try: return {"server":server_name,"connected":True,"tools":await mcp_runtime.list_server_tools(server_name)}
    except KeyError as e: raise HTTPException(404,str(e))
    except Exception as e: raise HTTPException(502,f"MCP connection failed: {type(e).__name__}")
@router.post("/servers/{server_name}/tools/{tool_name}/call",dependencies=[Depends(require_operator)])
async def call(server_name:str,tool_name:str,payload:ToolCall):
    try: return await mcp_runtime.call_server_tool(server_name,tool_name,payload.arguments,payload.agent_id,payload.role)
    except mcp_runtime.MCPAccessDenied as e: raise HTTPException(403,str(e))
    except KeyError as e: raise HTTPException(404,str(e))
    except Exception as e: raise HTTPException(502,f"MCP execution failed: {type(e).__name__}")
