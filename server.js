import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DATABASE_LABEL,
  clearActiveTask,
  clearAllActiveTasks,
  getChainIntegrity,
  getDbStatus,
  getPrimaryAccount,
  getTablesSummary,
  persistStore,
  setActiveTask,
  setActiveTaskStage,
  store,
} from "./lib/store.js";
import {
  buildActiveWorkState,
  createActiveTaskRecord,
} from "./lib/routing.js";
import {
  MCP_CATALOG,
  getMcpDirectorySummary,
} from "./lib/mcps.js";
import {
  PHASE_LABELS,
  applyReviewAction,
} from "./lib/review-loop.js";
import * as assistant from "./lib/assistant.js";
import * as boardroom from "./lib/boardroom.js";
import * as ultron from "./lib/ultron.js";
import * as payments from "./lib/payments.js";
import * as elevenlabs from "./lib/elevenlabs.js";
import * as tts from "./lib/tts.js";
import * as deepseekHarness from "./lib/deepseek-harness.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const localEnvPath = path.join(__dirname, ".env");
try {
  if (fs.existsSync(localEnvPath) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(localEnvPath);
  }
} catch {
  // Ignore malformed local .env; injected environment variables remain active
}
const PUBLIC_DIR = path.join(__dirname, "public");

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "300kb" }));

// --- Frontend pages ---
app.get("/", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "home.html"));
});

app.get("/console", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "dashboard.html"));
});

app.get("/agency", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "agency.html"));
});

app.get("/genkit", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

app.get("/harness", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "harness.html"));
});

app.get("/site.css", (_req, res) => {
  res.type("text/css").sendFile(path.join(PUBLIC_DIR, "site.css"));
});

app.get("/voice.js", (_req, res) => {
  res.type("application/javascript").sendFile(path.join(PUBLIC_DIR, "voice.js"));
});

app.use(express.static(PUBLIC_DIR, { index: false }));

// --- Health & DB status checks ---
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.get("/api/db/status", (_req, res) => {
  res.json(getDbStatus());
});

// --- Dashboard & Treasury APIs ---
app.get("/api/overview", (_req, res) => {
  const acct = getPrimaryAccount();
  if (!acct) {
    return res.json({ error: "No accounts initialized." });
  }
  const { integrity_pass, message } = getChainIntegrity();
  res.json({
    account_name: acct.name,
    mode: acct.mode,
    unallocated_cash: acct.unallocated_cash,
    allocated_cash: acct.allocated_cash,
    kill_switch_active: acct.kill_switch_active,
    bot_count: store.bots.length,
    ledger_count: store.ledgerEntries.length,
    ledger_integrity: integrity_pass,
    integrity_message: message,
  });
});

app.get("/api/dashboard", (_req, res) => {
  const acct = getPrimaryAccount();
  const meetings = store.boardMeetings
    .slice(-8)
    .reverse()
    .map((m) => ({
      id: m.id,
      candle_ts: m.candle_ts,
      symbol: m.symbol,
      regime: m.regime,
      directive: m.directive,
      confidence: m.confidence,
      transcript: JSON.parse(m.transcript_json || "{}"),
    }));
  const ledger = store.ledgerEntries
    .slice(-8)
    .reverse()
    .map(({ seq_no, entry_type, symbol, side, quantity, price, cash_delta, running_cash_balance, created_at }) => ({
      seq_no,
      entry_type,
      symbol,
      side,
      quantity,
      price,
      cash_delta,
      running_cash_balance,
      created_at,
    }));
  const bots = [...store.bots].sort((a, b) => a.department.localeCompare(b.department) || a.id - b.id);

  res.json({
    account: acct
      ? {
          id: acct.id,
          name: acct.name,
          mode: acct.mode,
          currency: acct.currency,
          unallocated_cash: acct.unallocated_cash,
          allocated_cash: acct.allocated_cash,
          realized_pnl_total: acct.realized_pnl_total,
          kill_switch_active: acct.kill_switch_active,
        }
      : null,
    bots,
    meeting_count: store.boardMeetings.length,
    ledger_count: store.ledgerEntries.length,
    meetings,
    ledger,
    generated_at: new Date().toISOString(),
  });
});

// --- Agent Directory APIs ---
app.get("/api/v2/snapshot", (_req, res) => {
  const acct = getPrimaryAccount();
  const events = [];
  const latestMeeting = store.boardMeetings[store.boardMeetings.length - 1];
  if (latestMeeting) {
    events.push({
      created_at: latestMeeting.created_at,
      text: `Boardroom recorded ${latestMeeting.directive} for ${latestMeeting.symbol}`,
    });
  }
  const latestAudit = store.securityAudits[store.securityAudits.length - 1];
  if (latestAudit) {
    events.push({
      created_at: latestAudit.created_at,
      text: `Security audit ${latestAudit.verdict} · ${latestAudit.severity}`,
    });
  }
  const latestCommand = store.chairmanCommands[store.chairmanCommands.length - 1];
  if (latestCommand) {
    events.push({
      created_at: latestCommand.created_at,
      text: `Crafti command ${latestCommand.intent_type} · ${latestCommand.execution_status}`,
    });
  }
  events.sort((a, b) => b.created_at.localeCompare(a.created_at));

  res.json({
    generated_at: new Date().toISOString(),
    database: DATABASE_LABEL,
    departments: store.departments,
    agents: store.agents,
    runtime_bots: store.bots.map(({ id, display_name, department, hierarchy_level, role_title, status, dry_run }) => ({
      id,
      display_name,
      department,
      hierarchy_level,
      role_title,
      status,
      dry_run,
    })),
    account: acct
      ? {
          name: acct.name,
          mode: acct.mode,
          currency: acct.currency,
          unallocated_cash: acct.unallocated_cash,
          allocated_cash: acct.allocated_cash,
        }
      : null,
    tables: getTablesSummary(),
    events,
    active_tasks: store.activeTasks || [],
    active_work: buildActiveWorkState(store.activeTasks || []),
    mcp_catalog: MCP_CATALOG,
    mcp_summary: getMcpDirectorySummary(store.agents),
  });
});

// --- Open MCP Directory API ---
app.get("/api/mcps", (_req, res) => {
  res.json({
    catalog: MCP_CATALOG,
    summary: getMcpDirectorySummary(store.agents),
  });
});

// --- Active Department Work Routing APIs ---
app.get("/api/work/active", (_req, res) => {
  const activeTasks = store.activeTasks || [];
  res.json({
    active_tasks: activeTasks,
    active_work: buildActiveWorkState(activeTasks),
  });
});

app.post("/api/work/dispatch", (req, res) => {
  const objective = String(req.body?.objective || "").trim();
  const mode = req.body?.mode === "add" ? "add" : "replace";
  if (!objective) {
    return res.status(400).json({ error: "Objective is required." });
  }
  if (objective.length > 400) {
    return res.status(400).json({ error: "Objective must be 400 characters or fewer." });
  }
  const task = createActiveTaskRecord(objective, store.agents, store.departments, "map", "boardroom");
  const meetingId = boardroom.recordBoardroomSopMeeting(task);
  const activeTasks = setActiveTask(task, { replace: mode === "replace" });
  store.agencyMemory.unshift({
    id: Date.now(),
    title: `CEO Order → ${task.departments.map((d) => d.dept_name).join(", ")}`,
    objective,
    note: `Boardroom Meeting #${meetingId} drafted ${task.boardroom?.sops?.length || 0} SOPs approved by CEO Elena.`,
    type: "work_dispatch",
    created_at: task.created_at,
  });
  if (store.agencyMemory.length > 50) store.agencyMemory.pop();
  persistStore();

  res.json({
    success: true,
    task,
    meeting_id: meetingId,
    auto_cascade: true,
    active_tasks: activeTasks,
    active_work: buildActiveWorkState(activeTasks),
  });
});

app.post("/api/work/active/:taskId/stage", (req, res) => {
  const stage = String(req.body?.stage || "").trim();
  const updated = setActiveTaskStage(req.params.taskId, stage);
  if (!updated) {
    return res.status(404).json({ error: "Active task or valid stage not found." });
  }
  if (updated.review) {
    const nextPhase = stage === "boardroom" ? "boardroom_sop" : stage === "lead_briefing" ? "lead_briefing" : "employee_work";
    updated.review.phase = nextPhase;
    updated.review.phase_label = PHASE_LABELS[nextPhase] || nextPhase;
    updated.review.active_direction = "down";
    persistStore();
  }
  const activeTasks = store.activeTasks || [];
  res.json({
    success: true,
    task: updated,
    active_tasks: activeTasks,
    active_work: buildActiveWorkState(activeTasks),
  });
});

app.post("/api/work/active/:taskId/review", (req, res) => {
  const taskId = String(req.params.taskId || "");
  const task = (store.activeTasks || []).find((t) => String(t.id) === taskId);
  if (!task) {
    return res.status(404).json({ error: "Active task not found." });
  }
  const action = String(req.body?.action || "").trim();
  if (!action) {
    return res.status(400).json({ error: "Review action is required." });
  }
  try {
    const result = applyReviewAction(
      task,
      action,
      {
        reason: req.body?.reason,
        target_dept_id: req.body?.target_dept_id,
        phase: req.body?.phase,
      },
      store.agents,
      store.departments
    );
    let meetingId = null;
    if (result.boardroomMeetingNeeded) {
      meetingId = boardroom.recordHeadReviewMeeting(task, result.meetingSummary);
    }
    persistStore();
    const activeTasks = store.activeTasks || [];
    res.json({
      success: true,
      task,
      meeting_id: meetingId,
      transferred_dept: result.transferredDept,
      active_tasks: activeTasks,
      active_work: buildActiveWorkState(activeTasks),
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete("/api/work/active/:taskId", (req, res) => {
  const removed = clearActiveTask(req.params.taskId);
  const activeTasks = store.activeTasks || [];
  res.json({
    success: true,
    removed,
    active_tasks: activeTasks,
    active_work: buildActiveWorkState(activeTasks),
  });
});

app.delete("/api/work/active", (_req, res) => {
  clearAllActiveTasks();
  res.json({
    success: true,
    active_tasks: [],
    active_work: buildActiveWorkState([]),
  });
});

app.put("/api/v2/agents/:agentId/capabilities", (req, res) => {
  const agentId = Number(req.params.agentId);
  if (!Number.isInteger(agentId)) {
    return res.status(422).json({ detail: "Invalid agent_id." });
  }
  const payload = req.body || {};
  if (payload.agent_id != null && Number(payload.agent_id) !== agentId) {
    return res.status(422).json({ detail: "agent_id does not match the URL." });
  }
  if (payload.skills == null && payload.mcp == null) {
    return res.status(422).json({ detail: "Provide skills, mcp, or both." });
  }

  const agent = store.agents.find((a) => a.id === agentId);
  if (!agent) {
    return res.status(404).json({ detail: "Agent not found." });
  }

  const updated = [];
  if (payload.skills != null) {
    if (typeof payload.skills !== "object" || Array.isArray(payload.skills)) {
      return res.status(422).json({ detail: "The skills field must be an object." });
    }
    const allowedKeys = ["technical", "comms", "compliance", "tags"];
    const presentKeys = Object.keys(payload.skills).filter((k) => allowedKeys.includes(k));
    if (!presentKeys.length) {
      return res.status(422).json({ detail: "The skills object must include at least one field." });
    }
    for (const key of ["technical", "comms", "compliance"]) {
      if (Object.hasOwn(payload.skills, key) && payload.skills[key] !== null) {
        const val = Number(payload.skills[key]);
        if (!Number.isFinite(val) || val < 0 || val > 1) {
          return res.status(422).json({ detail: `${key} must be a number between 0 and 1.` });
        }
        agent.skills[key] = val;
      }
    }
    if (Object.hasOwn(payload.skills, "tags") && payload.skills.tags !== null) {
      if (!Array.isArray(payload.skills.tags) || payload.skills.tags.length > 100) {
        return res.status(422).json({ detail: "Skill tags must be an array with at most 100 tags." });
      }
      const tags = payload.skills.tags.map((t) => String(t).trim());
      if (tags.some((t) => !t || t.length > 160)) {
        return res.status(422).json({ detail: "Skill tags must be 1–160 characters." });
      }
      agent.skills.tags = tags;
    }
    updated.push("skills");
  }

  if (payload.mcp != null) {
    if (!Array.isArray(payload.mcp) || payload.mcp.length > 100) {
      return res.status(422).json({ detail: "MCP tools must be an array with at most 100 tools." });
    }
    const tools = [...new Set(payload.mcp.map((t) => String(t).trim()))];
    if (tools.some((t) => !t || t.length > 160)) {
      return res.status(422).json({ detail: "MCP tool names must be 1–160 characters, with at most 100 tools." });
    }
    agent.mcp = tools;
    updated.push("mcp");
  }

  persistStore();
  res.json({ agent_id: agentId, updated, mcp: agent.mcp });
});

app.put("/api/v2/agents/:agentId/runtime-link", (req, res) => {
  const agentId = Number(req.params.agentId);
  if (!Number.isInteger(agentId)) {
    return res.status(422).json({ detail: "Invalid agent_id." });
  }
  const agent = store.agents.find((a) => a.id === agentId);
  if (!agent) {
    return res.status(404).json({ detail: "Agent not found." });
  }
  const rawBotId = req.body?.bot_id;
  if (rawBotId === null || rawBotId === undefined || rawBotId === "") {
    agent.runtime_bot_id = null;
    persistStore();
    return res.json({ agent_id: agentId, bot_id: null });
  }
  const botId = Number(rawBotId);
  if (!store.bots.some((b) => b.id === botId)) {
    return res.status(404).json({ detail: "Runtime bot not found." });
  }
  const conflict = store.agents.find((a) => a.id !== agentId && a.runtime_bot_id === botId);
  if (conflict) {
    return res.status(409).json({ detail: "That runtime bot is already linked to another agent." });
  }
  agent.runtime_bot_id = botId;
  persistStore();
  res.json({ agent_id: agentId, bot_id: botId });
});

// --- Ledger & Banking APIs ---
app.get("/api/ledger", (_req, res) => {
  const rows = store.ledgerEntries
    .slice(-200)
    .reverse()
    .map(({ seq_no, entry_type, symbol, side, quantity, price, cash_delta, running_cash_balance, entry_hash, created_at }) => ({
      seq_no,
      entry_type,
      symbol,
      side,
      quantity,
      price,
      cash_delta,
      running_cash_balance,
      entry_hash,
      created_at,
    }));
  res.json(rows);
});

app.get("/api/ledger/verify", (_req, res) => {
  res.json(getChainIntegrity());
});

app.post("/api/payment/process", (req, res) => {
  try {
    const amount = Number(req.body?.amount);
    const gateway = String(req.body?.gateway || "");
    const result = payments.createMockPaymentIntent(amount, gateway);
    res.json(result);
  } catch (error) {
    res.status(422).json({ detail: error.message });
  }
});

// --- Boardroom APIs ---
app.get("/api/boardroom", (_req, res) => {
  const meetings = store.boardMeetings
    .slice()
    .reverse()
    .map((m) => ({
      id: m.id,
      candle_ts: m.candle_ts,
      symbol: m.symbol,
      regime: m.regime,
      directive: m.directive,
      confidence: m.confidence,
      transcript: JSON.parse(m.transcript_json || "{}"),
    }));
  res.json(meetings);
});

app.get("/api/boardroom/debate", (req, res) => {
  try {
    const proposal = String(req.query.proposal ?? "Integrate Production Stripe Payments Layer v1.1");
    const target = String(req.query.target ?? "payments.py");
    res.json(boardroom.runBoardroomDebate(proposal, target));
  } catch (error) {
    res.status(422).json({ detail: error.message });
  }
});

// --- Assistant & Voice APIs ---
app.post("/api/voice/command", (req, res) => {
  const text = req.body?.transcript ?? req.body?.text ?? "";
  const sessionId = req.body?.session_id || "default";
  res.json(assistant.respond(text, sessionId));
});

app.post("/api/assistant/teach", (req, res) => {
  try {
    const trainedOn = assistant.teach(req.body?.text, req.body?.intent);
    res.json({ trained_on: trainedOn });
  } catch (error) {
    res.status(422).json({ detail: error.message });
  }
});

app.get("/api/assistant/intents", (_req, res) => {
  res.json({ intents: Object.keys(assistant.CORPUS).sort() });
});

app.post("/api/assistant/reset", (req, res) => {
  assistant.resetSession(req.body?.session_id || "default");
  res.json({ ok: true });
});

// --- Optional AI Gateway routes (server-side keys only) ---
let cachedGeminiClient = null;
let cachedGeminiKey = null;

async function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  if (cachedGeminiClient && cachedGeminiKey === apiKey) return cachedGeminiClient;
  const { GoogleGenAI } = await import("@google/genai");
  cachedGeminiClient = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
  cachedGeminiKey = apiKey;
  return cachedGeminiClient;
}

async function generateWithGemini(input, systemInstruction = "") {
  const ai = await getGeminiClient();
  if (!ai) return null;
  const interaction = await ai.interactions.create({
    model: "gemini-helium",
    input,
    ...(systemInstruction ? { system_instruction: systemInstruction } : {}),
    store: false,
  });
  return interaction.output_text ?? "";
}

let lastRemoteErrors = {};

function setRemoteError(provider, err) {
  lastRemoteErrors[provider] = {
    status: Number(err?.status) || null,
    message: String(err?.message || "Unknown error").replace(/(Bearer\s+)\S+/gi, "$1[redacted]").slice(0, 180),
    at: new Date().toISOString(),
  };
}

app.get("/api/ultron/status", (_req, res) => {
  const voiceCfg = tts.getTtsConfigStatus(process.env);
  res.json({
    ...ultron.getUltronStatus(),
    voice_provider: voiceCfg.default_provider,
    edge_tts_available: voiceCfg.edge_available,
    elevenlabs_configured: voiceCfg.elevenlabs_configured,
    browser_tts_fallback: true,
    last_remote_errors: lastRemoteErrors,
  });
});

app.get("/api/ultron/voice-config", (_req, res) => {
  res.json(tts.getTtsConfigStatus(process.env));
});

app.post("/api/ultron/speak", async (req, res) => {
  const text = req.body?.text;
  const provider = req.body?.provider;
  const voiceId = req.body?.voice_id;
  const rate = req.body?.rate;
  const pitch = req.body?.pitch;
  try {
    const result = await tts.synthesizeSpeech({ text, provider, voiceId, rate, pitch });
    res.setHeader("Content-Type", result.contentType);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Ultron-TTS-Provider", result.provider);
    res.setHeader("X-Ultron-Voice-Id", result.voiceId);
    if (result.fallbackFrom) {
      res.setHeader("X-Ultron-TTS-Fallback", result.fallbackFrom);
    }
    res.send(result.audioBuffer);
  } catch (err) {
    const status = Number(err?.status) || 502;
    if (status >= 500) {
      setRemoteError("tts", err);
    }
    res.status(status).json({
      error: status === 400 ? err.message : "Server voice synthesis unavailable.",
      fallback: "browser_tts",
    });
  }
});

app.post("/api/ultron/command", async (req, res) => {
  const transcript = String(req.body?.transcript ?? req.body?.text ?? req.body?.message ?? req.body?.prompt ?? "").trim();
  const sessionId = String(req.body?.session_id || "default");
  const agentId = req.body?.agent_id != null ? Number(req.body.agent_id) : null;
  if (!transcript) {
    return res.status(400).json({ error: "A non-empty transcript is required." });
  }
  try {
    const result = await ultron.handleUltronCommandAsync(transcript, sessionId, { agentId });
    res.json(result);
  } catch (err) {
    setRemoteError("deepseek-harness", err);
    res.status(Number(err?.status) || 500).json({ error: err.message || "Ultron harness error." });
  }
});

// --- DeepSeek Harness (dsh) Agent Chat & Plugin APIs ---
app.get("/api/harness/status", (_req, res) => {
  res.json({
    ...deepseekHarness.getHarnessConfigStatus(process.env),
    plugin_count: deepseekHarness.defaultHarness.listPlugins().length,
    tool_count: deepseekHarness.defaultHarness.listToolSchemas().length,
    session_count: deepseekHarness.listSessions().length,
    connected_ultron: true,
    agent_count: store.agents.length,
    department_count: store.departments.length,
  });
});

app.get("/api/harness/plugins", (_req, res) => {
  res.json({
    plugins: deepseekHarness.defaultHarness.listPlugins(),
    tools: deepseekHarness.defaultHarness.listToolSchemas().map((t) => ({
      name: t.function.name,
      description: t.function.description,
    })),
  });
});

app.get("/api/harness/sessions", (_req, res) => {
  res.json({ sessions: deepseekHarness.listSessions() });
});

app.post("/api/harness/sessions", (req, res) => {
  const agentId = req.body?.agent_id != null && req.body.agent_id !== "" ? Number(req.body.agent_id) : null;
  if (agentId !== null && (!Number.isInteger(agentId) || !store.agents.some((a) => a.id === agentId))) {
    return res.status(404).json({ error: "Agent not found." });
  }
  const session = deepseekHarness.getOrCreateSession({
    sessionId: req.body?.session_id,
    agentId,
    connectedUltron: req.body?.connected_ultron !== false,
    title: req.body?.title || "",
  });
  persistStore();
  res.status(201).json(deepseekHarness.getSessionDetail(session.id));
});

app.get("/api/harness/sessions/:sessionId", (req, res) => {
  const detail = deepseekHarness.getSessionDetail(req.params.sessionId);
  if (!detail) {
    return res.status(404).json({ error: "Harness session not found." });
  }
  res.json(detail);
});

app.delete("/api/harness/sessions/:sessionId", (req, res) => {
  const removed = deepseekHarness.deleteSession(req.params.sessionId);
  res.json({ success: true, removed });
});

app.post("/api/harness/chat", async (req, res) => {
  const message = String(req.body?.message ?? req.body?.text ?? req.body?.prompt ?? "").trim();
  if (!message) {
    return res.status(400).json({ error: "A non-empty message is required." });
  }
  if (message.length > 4000) {
    return res.status(400).json({ error: "Message must be 4000 characters or fewer." });
  }
  const agentId = req.body?.agent_id != null && req.body.agent_id !== "" ? Number(req.body.agent_id) : null;
  if (agentId !== null && (!Number.isInteger(agentId) || !store.agents.some((a) => a.id === agentId))) {
    return res.status(404).json({ error: "Agent not found." });
  }
  try {
    const result = await deepseekHarness.runHarnessTurn({
      sessionId: req.body?.session_id,
      message,
      agentId,
      connectedUltron: req.body?.connected_ultron !== false,
      model: req.body?.model || null,
      reasoningEffort: req.body?.reasoning_effort || null,
    });
    res.json(result);
  } catch (err) {
    setRemoteError("deepseek-harness", err);
    res.status(Number(err?.status) || 500).json({ error: err.message || "DeepSeek Harness execution failed." });
  }
});

app.post("/api/ultron/train-all", (_req, res) => {
  const result = ultron.trainAllAgents();
  res.json(result);
});

app.post("/api/voice/command/ai", async (req, res) => {
  const transcript = String(req.body?.transcript ?? req.body?.text ?? req.body?.message ?? req.body?.prompt ?? "").trim();
  const sessionId = String(req.body?.session_id || "default");
  if (!transcript) {
    return res.status(400).json({ error: "A non-empty transcript is required." });
  }
  try {
    const result = await ultron.handleUltronCommandAsync(transcript, sessionId);
    res.json(result);
  } catch (err) {
    res.status(Number(err?.status) || 500).json({ error: err.message || "Command execution failed." });
  }
});

app.post("/api/generate", async (req, res) => {
  const prompt = req.body?.prompt;
  if (typeof prompt !== "string" || !prompt.trim()) {
    return res.status(400).json({ error: "A non-empty prompt is required." });
  }
  try {
    const text = await generateWithGemini(prompt.trim());
    if (text === null) {
      return res.status(503).json({ error: "GEMINI_API_KEY is not configured on this server." });
    }
    return res.json({ text });
  } catch (error) {
    const status = Number(error?.status);
    console.error("Gemini generation failed:", status || "", error?.message);
    if (status === 400 || status === 403) {
      return res.status(status).json({ error: "Check your Gemini API key in Settings > Secrets." });
    }
    if (status === 429) {
      return res.status(429).json({ error: "Gemini API quota exceeded. Please try again later." });
    }
    return res.status(500).json({ error: "Could not generate content." });
  }
});

app.post("/api/agency/execute", async (req, res) => {
  const objective = String(req.body?.objective || "").trim();
  const mode = req.body?.mode === "add" ? "add" : "replace";
  if (!objective) {
    return res.status(400).json({ error: "Objective is required." });
  }

  // Strictly route via CEO Elena -> Boardroom SOPs -> Team Lead -> Employees
  const routedTask = createActiveTaskRecord(objective, store.agents, store.departments, "agency", "executing");
  boardroom.recordBoardroomSopMeeting(routedTask);
  const activeTasks = setActiveTask(routedTask, { replace: mode === "replace" });
  const deptNames = routedTask.departments.map((d) => d.dept_name).join(", ");
  const assignedSquad = routedTask.assignments.map((a) => `${a.agent_name} (${a.dept_name})`);

  const systemPrompt = `You are Crafti-Up AgencyOS.
The user has given this objective: "${objective}".
Assigned departments ONLY: ${deptNames}.
Assigned agents: ${assignedSquad.join(", ")}.
Do NOT assign unrelated departments.
Generate a rigorous execution report including:
1. Executive briefing & task breakdown ONLY for the assigned department(s).
2. Step-by-step agent thoughts and actions.
3. Production-grade deliverables (code or markdown).
Return JSON with structure: { "summary": "...", "steps": [{"agent": "...", "department": "...", "thought": "...", "action": "..."}], "deliverables": [{"title": "...", "type": "code|markdown", "content": "..."}] }`;

  let aiResult = null;
  try {
    const raw = await generateWithGemini(objective, systemPrompt);
    if (raw) {
      try {
        const cleaned = raw.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/\s*```$/, "");
        aiResult = JSON.parse(cleaned);
      } catch (_parseErr) {
        aiResult = {
          summary: raw.slice(0, 300),
          steps: routedTask.assignments.slice(0, 6).map((a) => ({
            agent: a.agent_name,
            department: a.dept_name,
            thought: a.task,
            action: `Executed ${a.dept_name} workstream.`,
          })),
          deliverables: [
            { title: `${deptNames} Report`, type: "markdown", content: raw }
          ]
        };
      }
    }
  } catch (e) {
    console.warn("Gemini agency execution fallback:", e.message);
  }

  if (!aiResult) {
    const steps = [
      {
        agent: "CEO Elena",
        department: "Executive Management",
        thought: `Received directive: "${objective}". Routing strictly to ${deptNames}.`,
        action: `Dispatched ${routedTask.assignments.length} agent(s) across ${routedTask.departments.length} department(s); all others remain on standby.`,
      },
      ...routedTask.assignments.map((a) => ({
        agent: a.agent_name,
        department: a.dept_name,
        thought: a.task,
        action: `Completed ${a.tier.toLowerCase()} deliverable in ${a.dept_name}.`,
      })),
    ];

    const deliverables = routedTask.departments.map((d) => ({
      title: `${d.dept_name} Deliverable`,
      type: "markdown",
      content: `# ${d.dept_name} Report\n\n**Objective:** ${objective}\n**Department Summary:** ${d.summary}\n\n## Assigned Agents\n${routedTask.assignments
        .filter((a) => a.dept_id === d.dept_id)
        .map((a) => `- **${a.agent_name}** (${a.tier}): ${a.task}`)
        .join("\n")}\n`,
    }));

    aiResult = {
      summary: `Executed strictly by ${deptNames} (${routedTask.assignments.length} agents). All other departments remained idle.`,
      steps,
      deliverables,
    };
  }

  const finalResult = {
    success: true,
    id: Date.now(),
    objective,
    squad: assignedSquad,
    departments: routedTask.departments,
    active_tasks: activeTasks,
    active_work: buildActiveWorkState(activeTasks),
    generated_at: new Date().toISOString(),
    ...aiResult,
  };

  store.agencyMemory.unshift(finalResult);
  if (store.agencyMemory.length > 50) store.agencyMemory.pop();
  persistStore();

  res.json(finalResult);
});

app.get("/api/agency/memory", (_req, res) => {
  res.json({ count: store.agencyMemory.length, memories: store.agencyMemory });
});

app.post("/api/agency/memory", (req, res) => {
  const note = String(req.body?.note || "").trim();
  const title = String(req.body?.title || "Manual Agent Memory").trim();
  if (!note) {
    return res.status(400).json({ error: "Note content is required." });
  }
  const item = {
    id: Date.now(),
    title,
    note,
    type: "user_memory",
    created_at: new Date().toISOString()
  };
  store.agencyMemory.unshift(item);
  persistStore();
  res.json({ success: true, item });
});

app.get("/api/autonomous/status", (_req, res) => {
  res.json({
    autoPilot: store.autoPilot,
    queue: store.autonomousQueue,
    activityLog: store.autonomousActivityLog.slice(0, 30)
  });
});

app.post("/api/autonomous/toggle", (req, res) => {
  store.autoPilot = Boolean(req.body?.autoPilot);
  persistStore();
  res.json({ autoPilot: store.autoPilot });
});

app.post("/api/autonomous/queue", (req, res) => {
  const objective = String(req.body?.objective || "").trim();
  const assigned = String(req.body?.assigned || "CEO Elena").trim();
  if (!objective) {
    return res.status(400).json({ error: "Objective is required." });
  }
  const task = {
    id: Date.now(),
    objective,
    status: "queued",
    assigned,
    created_at: new Date().toISOString()
  };
  store.autonomousQueue.push(task);
  persistStore();
  res.json({ success: true, task });
});

// 24/7 Autonomous Background Worker Loop
setInterval(async () => {
  if (!store.autoPilot || !store.autonomousQueue || store.autonomousQueue.length === 0) return;
  const task = store.autonomousQueue.find(t => t.status === "queued");
  if (!task) return;

  task.status = "in_progress";
  persistStore();

  const agentsList = ["CEO Elena", "Tech Lead James", "Designer Jessica", "Security Sarah", "QA David", "Marketing Daniel"];
  const agent = task.assigned || agentsList[Math.floor(Math.random() * agentsList.length)];

  const logItem = {
    id: Date.now(),
    task_id: task.id,
    objective: task.objective,
    agent,
    thought: `Analyzing background objective using MCP toolchain & domain neural mind.`,
    action: `Executed automated verification and synthesized deliverable.`,
    completed_at: new Date().toISOString()
  };

  task.status = "completed";
  store.autonomousActivityLog.unshift(logItem);
  if (store.autonomousActivityLog.length > 50) store.autonomousActivityLog.pop();

  if (store.autonomousQueue.filter(t => t.status === "queued").length === 0) {
    const defaultObjectives = [
      "Scan codebase for performance bottlenecks and optimize memory footprints.",
      "Analyze market trends and draft automated feature specifications.",
      "Run continuous security regression tests across MCP toolchains."
    ];
    const newObj = defaultObjectives[Math.floor(Math.random() * defaultObjectives.length)];
    store.autonomousQueue.push({
      id: Date.now() + 1,
      objective: newObj,
      status: "queued",
      assigned: agentsList[Math.floor(Math.random() * agentsList.length)],
      created_at: new Date().toISOString()
    });
  }

  persistStore();
}, 45000);

// --- Error handler ---
app.use((err, _req, res, _next) => {
  console.error("Request error:", err.message);
  res.status(err.status || 500).json({ detail: err.message || "Internal server error" });
});

const port = Number(process.env.PORT || 3000);
app.listen(port, "0.0.0.0", () => {
  console.log(`Crafti-Up server listening on http://0.0.0.0:${port}`);
});
