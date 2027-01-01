import test from "node:test";
import assert from "node:assert/strict";
import {
  createHarnessContext,
  deriveMessagesFromEvents,
  getHarnessConfigStatus,
  runHarnessTurn,
  sanitizeMessage,
  sanitizeModelId,
  sanitizeReasoningEffort,
  sanitizeSessionId,
  validateSafeBaseUrl,
} from "./deepseek-harness.js";
import { deleteSession, getSessionDetail } from "./deepseek-harness.js";

test("validateSafeBaseUrl accepts https public endpoints and blocks SSRF targets", () => {
  assert.equal(validateSafeBaseUrl("https://api.deepseek.com/"), "https://api.deepseek.com");
  assert.equal(validateSafeBaseUrl("https://api.deepseek.com/v1"), "https://api.deepseek.com/v1");
  assert.throws(() => validateSafeBaseUrl("http://api.deepseek.com"), /https/i);
  assert.throws(() => validateSafeBaseUrl("https://localhost:8080"), /loopback|private/i);
  assert.throws(() => validateSafeBaseUrl("https://127.0.0.1/v1"), /loopback|private/i);
  assert.throws(() => validateSafeBaseUrl("https://169.254.169.254/latest"), /loopback|private/i);
  assert.throws(() => validateSafeBaseUrl("https://10.0.0.5"), /loopback|private/i);
  assert.throws(() => validateSafeBaseUrl("https://192.168.1.1"), /loopback|private/i);
});

test("getHarnessConfigStatus never leaks raw API keys", () => {
  const status = getHarnessConfigStatus({
    DEEPSEEK_API_KEY: "sk-secret-deepseek-value-12345",
    DEEPSEEK_MODEL: "deepseek-reasoner",
  });
  assert.equal(status.deepseek_configured, true);
  assert.equal(status.active_provider, "deepseek-official");
  assert.equal(status.default_model, "deepseek-reasoner");
  assert.equal(JSON.stringify(status).includes("sk-secret-deepseek-value-12345"), false);

  const emptyStatus = getHarnessConfigStatus({});
  assert.equal(emptyStatus.deepseek_configured, false);
  assert.equal(emptyStatus.active_provider, "dsh-local-plugins");
});

test("input sanitizers enforce strict safe bounds", () => {
  assert.equal(sanitizeSessionId("ultron-123_abc"), "ultron-123_abc");
  assert.match(sanitizeSessionId("../evil/path"), /^dsh-[a-f0-9]{12}$/);
  assert.equal(sanitizeMessage("  hello\u0000world  "), "hello world");
  assert.equal(sanitizeModelId("bad model; rm -rf"), "deepseek-chat");
  assert.equal(sanitizeReasoningEffort("MAX"), "max");
  assert.equal(sanitizeReasoningEffort("invalid"), "high");
});

test("createHarnessContext runs plugin hook waterfalls and blocks unsafe tool args", async () => {
  const ctx = createHarnessContext();
  ctx.registerPlugin({
    id: "guard-test",
    name: "Guard Test",
    setup({ on, registerTool }) {
      on("agent/pre-step", async (payload, _meta, next) => {
        if (payload.message === "block-me") return { rejected: true, reason: "Blocked." };
        return await next({ ...payload, message: payload.message.toUpperCase() });
      });
      on("tools/pre-execute", async (payload, _meta, next) => {
        if (payload.args.bad) return { blocked: true, reason: "Unsafe arg." };
        return await next(payload);
      });
      registerTool({
        name: "echo",
        description: "Echo input",
        execute: async ({ value }) => ({ ok: true, echoed: value }),
      });
    },
  });

  const okPre = await ctx.runWaterfall("agent/pre-step", { message: "hi" });
  assert.equal(okPre.message, "HI");
  const badPre = await ctx.runWaterfall("agent/pre-step", { message: "block-me" });
  assert.equal(badPre.rejected, true);

  const toolOk = await ctx.executeTool("echo", { value: 42 });
  assert.deepEqual(toolOk, { ok: true, echoed: 42 });
  const toolBlocked = await ctx.executeTool("echo", { bad: true });
  assert.equal(toolBlocked.ok, false);
});

test("deriveMessagesFromEvents attaches tool calls and results to assistant turns", () => {
  const derived = deriveMessagesFromEvents([
    { seq: 1, type: "user/message", content: "Check balance", ts: "2027-01-01T00:00:00Z" },
    { seq: 2, type: "tool/call", tool: "get_treasury_status", plugin_id: "ledger-inspector", args: {}, ts: "2027-01-01T00:00:01Z" },
    { seq: 3, type: "tool/result", tool: "get_treasury_status", ok: true, result: { unallocated_cash: 100 }, ts: "2027-01-01T00:00:02Z" },
    { seq: 4, type: "assistant/message", content: "Balance is 100.", agent_name: "Ultron", ts: "2027-01-01T00:00:03Z" },
  ]);
  assert.equal(derived.length, 2);
  assert.equal(derived[0].role, "user");
  assert.equal(derived[1].tools.length, 1);
  assert.equal(derived[1].tools[0].tool, "get_treasury_status");
  assert.equal(derived[1].tools[0].result.unallocated_cash, 100);
});

test("runHarnessTurn executes local plugins, records durable session events, and cleans up", async () => {
  const sid = "test-dsh-local-session";
  deleteSession(sid);
  try {
    const res = await runHarnessTurn({
      sessionId: sid,
      message: "What is the treasury balance and which MCP tools do you have?",
      agentId: 11,
      connectedUltron: true,
      env: {},
    });
    assert.equal(res.success, true);
    assert.equal(res.provider, "dsh-local-plugins");
    assert.equal(res.session_id, sid);
    assert.equal(res.agent.id, 11);
    assert.ok(res.tools_used.some((t) => t.tool === "get_treasury_status"));
    assert.ok(res.tools_used.some((t) => t.tool === "get_agent_mcps"));
    assert.ok(res.events.some((e) => e.type === "turn/start"));
    assert.ok(res.events.some((e) => e.type === "turn/end"));

    const detail = getSessionDetail(sid);
    assert.ok(detail);
    assert.equal(detail.messages.length, 2);
  } finally {
    deleteSession(sid);
  }
});

test("runHarnessTurn runs multi-turn tool calling against mocked DeepSeek API", async () => {
  const sid = "test-dsh-deepseek-mock";
  deleteSession(sid);
  let callCount = 0;
  const mockFetch = async (_url, init) => {
    callCount += 1;
    assert.match(init.headers.Authorization, /^Bearer sk-mock-key$/);
    if (callCount === 1) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "tc_1",
                    type: "function",
                    function: {
                      name: "get_treasury_status",
                      arguments: "{}",
                    },
                  },
                ],
              },
            },
          ],
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              role: "assistant",
              content: "Treasury hash chain is intact and verified.",
            },
          },
        ],
      }),
    };
  };

  try {
    const res = await runHarnessTurn({
      sessionId: sid,
      message: "Verify the treasury hash chain",
      env: { DEEPSEEK_API_KEY: "sk-mock-key", DEEPSEEK_MODEL: "deepseek-chat" },
      fetchImpl: mockFetch,
    });
    assert.equal(callCount, 2);
    assert.equal(res.provider, "deepseek-official");
    assert.equal(res.response, "Treasury hash chain is intact and verified.");
    assert.equal(res.tools_used.length, 1);
    assert.equal(res.tools_used[0].tool, "get_treasury_status");
  } finally {
    deleteSession(sid);
  }
});
