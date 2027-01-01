import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  MCP_CATALOG,
  assignMcpsToAllAgents,
  getMcpDetails,
  getMcpDirectorySummary,
  getMcpsForAgent,
} from "./mcps.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const snapPath = path.resolve(__dirname, "..", "data", "crafti_agents_snapshot.json");
const snapshot = JSON.parse(fs.readFileSync(snapPath, "utf-8"));

test("every one of the 93 agents receives at least 3 valid domain-specific MCPs", () => {
  const agents = structuredClone(snapshot.agents);
  assert.equal(agents.length, 93);

  const result = assignMcpsToAllAgents(agents);
  assert.equal(result.totalAgents, 93);

  for (const agent of agents) {
    assert.ok(Array.isArray(agent.mcp), `Agent ${agent.id} mcp must be an array`);
    assert.ok(agent.mcp.length >= 3, `Agent ${agent.id} (${agent.dept}) should have >= 3 MCPs, got ${agent.mcp.length}`);
    for (const mcpId of agent.mcp) {
      assert.ok(MCP_CATALOG[mcpId], `Unknown MCP id "${mcpId}" on agent ${agent.id}`);
    }
  }
});

test("UI/UX, Software Dev, Cybersecurity, and QA receive flagship open MCPs", () => {
  const agents = structuredClone(snapshot.agents);
  assignMcpsToAllAgents(agents);

  const uxAgent = agents.find((a) => a.dept_id === 3 && a.tier === "Mid");
  assert.ok(uxAgent.mcp.includes("21st-dev-magic-mcp"), "UI/UX must include 21st.dev Magic MCP");
  assert.ok(uxAgent.mcp.includes("figma-developer-mcp"), "UI/UX must include Figma Developer MCP");
  assert.equal(getMcpDetails(["21st-dev-magic-mcp"])[0].package, "@21st-dev/magic");

  const sdAgent = agents.find((a) => a.dept_id === 2 && a.tier === "Mid");
  assert.ok(sdAgent.mcp.includes("github-mcp"), "Software Dev must include GitHub MCP");
  assert.ok(sdAgent.mcp.includes("context7-mcp"), "Software Dev must include Context7 MCP");

  const secAgent = agents.find((a) => a.dept_id === 4);
  assert.ok(secAgent.mcp.includes("semgrep-mcp"), "Cybersecurity must include Semgrep MCP");

  const qaAgent = agents.find((a) => a.dept_id === 5);
  assert.ok(qaAgent.mcp.includes("playwright-mcp"), "QA must include Playwright MCP");
});

test("assignMcpsToAllAgents is idempotent and preserves custom MCPs", () => {
  const agents = structuredClone(snapshot.agents);
  agents[0].mcp = ["custom-internal-mcp"];
  assignMcpsToAllAgents(agents);
  assert.ok(agents[0].mcp.includes("custom-internal-mcp"));
  const beforeLen = agents[0].mcp.length;

  const secondPass = assignMcpsToAllAgents(agents);
  assert.equal(secondPass.updatedCount, 0);
  assert.equal(agents[0].mcp.length, beforeLen);
});

test("getMcpDirectorySummary covers all 24 departments and 93 agents", () => {
  const agents = structuredClone(snapshot.agents);
  assignMcpsToAllAgents(agents);
  const summary = getMcpDirectorySummary(agents);
  assert.equal(summary.total_agents, 93);
  assert.equal(summary.agents_with_mcps, 93);
  assert.equal(summary.by_department.length, 24);
  assert.ok(summary.unique_mcps_assigned >= 30);
});

test("getMcpsForAgent returns unique catalog entries", () => {
  const list = getMcpsForAgent({ dept_id: 3, tier: "Lead" });
  assert.equal(new Set(list).size, list.length);
  assert.ok(list.includes("21st-dev-magic-mcp"));
});
