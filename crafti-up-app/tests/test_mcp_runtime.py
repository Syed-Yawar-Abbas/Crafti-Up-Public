import os
import pytest

import mcp_runtime


def test_unconfigured_server_is_not_available(monkeypatch):
    monkeypatch.setenv("CRAFTI_MCP_SERVERS", "[]")
    assert mcp_runtime.configured_servers() == {}


def test_invalid_server_configuration_is_rejected(monkeypatch):
    monkeypatch.setenv("CRAFTI_MCP_SERVERS", "{bad json")
    with pytest.raises(mcp_runtime.MCPConfigurationError):
        mcp_runtime.configured_servers()


def test_tool_execution_is_default_deny(monkeypatch):
    monkeypatch.setenv("CRAFTI_MCP_SERVERS", '[{"name":"demo","command":"python","args":["server.py"]}]')
    monkeypatch.setenv("CRAFTI_MCP_ALLOWED_TOOLS", "[]")
    with pytest.raises(mcp_runtime.MCPAccessDenied):
        import asyncio
        asyncio.run(mcp_runtime.call_server_tool("demo", "dangerous_tool", {}))


def test_allowlist_requires_qualified_tool_names(monkeypatch):
    monkeypatch.setenv("CRAFTI_MCP_ALLOWED_TOOLS", '["demo.read_status"]')
    assert mcp_runtime.allowed_tools() == {"demo.read_status"}
