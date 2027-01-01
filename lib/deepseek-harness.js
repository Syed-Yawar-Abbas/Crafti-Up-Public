/**
 * DeepSeek Harness (dsh) Runtime Adapter for Crafti-Up Agents & OpenUltron
 * Architecture modeled on https://github.com/deepseek-ai/deepseek-harness
 * ("Everything is a Plugin" + Cordis-style hook waterfalls + event-sourced SessionEvent log).
 *
 * Note: The upstream @deepseek-ai/dsh monorepo requires Node >=24.22.3; this adapter runs
 * natively on Node 22+ inside Crafti-Up's Express server while preserving the plugin,
 * lifecycle-hook, tool-execution, and append-only session-event architecture.
 */
import crypto from "node:crypto";
import {
  getChainIntegrity,
  getPrimaryAccount,
  persistStore,
  setActiveTask,
  store,
} from "./store.js";
import {
  buildActiveWorkState,
  createActiveTaskRecord,
  shouldRouteAsWorkCommand,
} from "./routing.js";
import { getMcpDetails, getMcpDirectorySummary } from "./mcps.js";
import { recordBoardroomSopMeeting } from "./boardroom.js";

export const DEFAULT_DEEPSEEK_BASE_URL = "https://api.deepseek.com";
export const DEFAULT_DEEPSEEK_MODEL = "deepseek-chat";
export const MAX_SESSIONS = 40;
export const MAX_EVENTS_PER_SESSION = 240;
export const MAX_TOOL_STEPS = 4;

export const DEEPSEEK_MODELS = [
  { id: "deepseek-chat", label: "DeepSeek Chat (V3)" },
  { id: "deepseek-reasoner", label: "DeepSeek Reasoner (R1)" },
  { id: "deepseek-flash", label: "DeepSeek Flash (dsh)" },
  { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro (dsh)" },
];

export const REASONING_EFFORTS = ["off", "low", "high", "max"];

export const HARNESS_META = {
  name: "DeepSeek Harness",
  short_name: "dsh",
  source_repo: "https://github.com/deepseek-ai/deepseek-harness",
  architecture: "everything-is-a-plugin (Cordis-style hook & tool pipeline)",
  upstream_version: "0.4.1-alpha.2",
  runtime_note:
    "Native Node 22 adapter matching dsh plugin, tool-pipeline, and event-sourced session contracts (upstream @deepseek-ai/dsh requires Node >=24.22.3).",
};

const SAFE_SESSION_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SAFE_MODEL_RE = /^[A-Za-z0-9._:/-]{2,80}$/;

const BLOCKED_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1", "[::1]", "169.254.169.254"]);

function isPrivateIpv4(hostname) {
  const m = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [, a, b] = m.map(Number);
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

export function validateSafeBaseUrl(rawUrl, fallback = DEFAULT_DEEPSEEK_BASE_URL) {
  const candidate = String(rawUrl || "").trim();
  if (!candidate) return fallback;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error("DEEPSEEK_BASE_URL must be a valid absolute URL.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("DEEPSEEK_BASE_URL must use https://.");
  }
  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(host) || host.endsWith(".localhost") || host.endsWith(".local") || isPrivateIpv4(host)) {
    throw new Error("DEEPSEEK_BASE_URL cannot target loopback or private network addresses.");
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, "");
}

export function sanitizeSessionId(rawId) {
  const clean = String(rawId || "").trim();
  if (clean && SAFE_SESSION_ID_RE.test(clean)) return clean;
  return `dsh-${crypto.randomBytes(6).toString("hex")}`;
}

export function sanitizeMessage(rawText) {
  return String(rawText ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, " ")
    .replace(/\r\n/g, "\n")
    .trim()
    .slice(0, 4000);
}

export function sanitizeModelId(rawModel, fallback = DEFAULT_DEEPSEEK_MODEL) {
  const clean = String(rawModel || "").trim();
  if (clean && SAFE_MODEL_RE.test(clean)) return clean;
  return fallback;
}

export function sanitizeReasoningEffort(rawEffort, fallback = "high") {
  const clean = String(rawEffort || "").trim().toLowerCase();
  return REASONING_EFFORTS.includes(clean) ? clean : fallback;
}

export function getHarnessConfigStatus(env = process.env) {
  const deepseekKey = String(env?.DEEPSEEK_API_KEY || "").trim();
  const geminiKey = String(env?.GEMINI_API_KEY || "").trim();
  let baseUrl = DEFAULT_DEEPSEEK_BASE_URL;
  let baseUrlError = null;
  try {
    baseUrl = validateSafeBaseUrl(env?.DEEPSEEK_BASE_URL, DEFAULT_DEEPSEEK_BASE_URL);
  } catch (err) {
    baseUrlError = err.message;
  }
  const defaultModel = sanitizeModelId(env?.DEEPSEEK_MODEL, DEFAULT_DEEPSEEK_MODEL);
  const activeProvider = deepseekKey && !baseUrlError
    ? "deepseek-official"
    : "dsh-local-plugins";

  return {
    ...HARNESS_META,
    node_version: process.version,
    deepseek_configured: Boolean(deepseekKey && !baseUrlError),
    gemini_configured: Boolean(geminiKey),
    active_provider: activeProvider,
    base_url: baseUrl,
    base_url_error: baseUrlError,
    default_model: defaultModel,
    default_reasoning_effort: sanitizeReasoningEffort(env?.DEEPSEEK_REASONING_EFFORT, "high"),
    models: DEEPSEEK_MODELS,
    reasoning_efforts: REASONING_EFFORTS,
  };
}

/**
 * Cordis-style Plugin Context for DeepSeek Harness
 * Supports hook waterfalls (`agent/pre-step`, `tools/pre-execute`, `tools/post-execute`)
 * and registered executable tools.
 */
export function createHarnessContext() {
  const plugins = [];
  const tools = new Map();
  const hooks = new Map();

  function on(eventName, handler) {
    if (!hooks.has(eventName)) hooks.set(eventName, []);
    hooks.get(eventName).push(handler);
  }

  async function runWaterfall(eventName, initialPayload, meta = {}) {
    const handlers = hooks.get(eventName) || [];
    let idx = 0;
    const next = async (currentPayload) => {
      const value = currentPayload === undefined ? initialPayload : currentPayload;
      if (idx >= handlers.length) return value;
      const fn = handlers[idx++];
      return await fn(value, meta, next);
    };
    return await next(initialPayload);
  }

  function registerTool(toolDef) {
    if (!toolDef?.name || typeof toolDef.execute !== "function") {
      throw new Error("Tool must define a name and execute function.");
    }
    tools.set(toolDef.name, toolDef);
  }

  function registerPlugin(plugin) {
    if (!plugin?.id || typeof plugin.setup !== "function") {
      throw new Error("Plugin must define an id and setup function.");
    }
    const api = {
      on,
      registerTool: (toolDef) => registerTool({ ...toolDef, plugin_id: plugin.id }),
    };
    plugin.setup(api);
    plugins.push({
      id: plugin.id,
      name: plugin.name || plugin.id,
      description: plugin.description || "",
      category: plugin.category || "core",
      tools: Array.from(tools.values())
        .filter((t) => t.plugin_id === plugin.id)
        .map((t) => ({ name: t.name, description: t.description })),
    });
  }

  function listPlugins() {
    return plugins.map((p) => ({ ...p, tools: p.tools.map((t) => ({ ...t })) }));
  }

  function listToolSchemas() {
    return Array.from(tools.values()).map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters || { type: "object", properties: {} },
      },
    }));
  }

  async function executeTool(name, rawArgs = {}, execCtx = {}) {
    const tool = tools.get(name);
    if (!tool) {
      return { ok: false, error: `Unknown harness tool: ${name}` };
    }
    const safeArgs = rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs) ? rawArgs : {};
    const pre = await runWaterfall("tools/pre-execute", { name, args: safeArgs }, execCtx);
    if (pre?.blocked) {
      return { ok: false, error: pre.reason || `Tool ${name} blocked by harness guard.` };
    }
    const result = await tool.execute(pre?.args || safeArgs, execCtx);
    const post = await runWaterfall("tools/post-execute", { name, args: pre?.args || safeArgs, result }, execCtx);
    return post?.result ?? result;
  }

  return { registerPlugin, listPlugins, listToolSchemas, executeTool, runWaterfall };
}

function summarizeAgent(agent) {
  if (!agent) return null;
  const activeState = buildActiveWorkState(store.activeTasks || []);
  const currentTask = activeState.agent_tasks?.[agent.id] || null;
  return {
    id: agent.id,
    name: agent.name,
    dept_id: agent.dept_id,
    dept: agent.dept,
    role: agent.role,
    tier: agent.tier,
    efficiency: agent.efficiency,
    mcp_count: (agent.mcp || []).length,
    mcps: agent.mcp || [],
    current_task: currentTask ? currentTask.task : null,
    active_objective: currentTask ? currentTask.objective : null,
    sop_code: currentTask ? currentTask.sop_code : null,
  };
}

/**
 * Default Crafti-Up + OpenUltron Plugin Suite
 */
export function buildCraftiHarnessContext() {
  const ctx = createHarnessContext();

  // Guard plugin (Cordis-style pre-step / tool validation)
  ctx.registerPlugin({
    id: "guard",
    name: "Harness Guard & Policy",
    description: "Validates inputs and sanitizes tool outputs before entering session history.",
    category: "safety",
    setup({ on }) {
      on("agent/pre-step", async (payload, _meta, next) => {
        const cleaned = sanitizeMessage(payload?.message || "");
        if (!cleaned) {
          return { rejected: true, reason: "Message cannot be empty." };
        }
        return await next({ ...payload, message: cleaned });
      });
      on("tools/pre-execute", async (payload, _meta, next) => {
        if (payload?.name === "dispatch_ceo_order") {
          const objective = sanitizeMessage(payload?.args?.objective || "").slice(0, 400);
          if (!objective) {
            return { blocked: true, reason: "A non-empty objective is required for CEO delegation." };
          }
          return await next({ ...payload, args: { ...payload.args, objective } });
        }
        return await next(payload);
      });
    },
  });

  // 1. Agent Directory plugin
  ctx.registerPlugin({
    id: "agent-directory",
    name: "Agent Directory",
    description: "Inspects all 93 Crafti-Up agents, departments, skills, reporting chains, and live tasks.",
    category: "org",
    setup({ registerTool }) {
      registerTool({
        name: "query_agents",
        description: "Search or list Crafti-Up agents by department, name, role, or tier.",
        parameters: {
          type: "object",
          properties: {
            query: { type: "string", description: "Optional search text (name, department, role)." },
            limit: { type: "number", description: "Max agents to return (default 8, max 20)." },
          },
        },
        execute: async ({ query = "", limit = 8 }) => {
          const q = String(query || "").trim().toLowerCase();
          const max = Math.min(20, Math.max(1, Number(limit) || 8));
          const allAgents = store.agents || [];
          const matches = q
            ? allAgents.filter((a) =>
                `${a.name} ${a.dept} ${a.role} ${a.tier}`.toLowerCase().includes(q)
              )
            : allAgents;
          const active = buildActiveWorkState(store.activeTasks || []);
          return {
            ok: true,
            total_agents: allAgents.length,
            total_departments: (store.departments || []).length,
            active_departments: active.active_dept_ids.length,
            matched_count: matches.length,
            agents: matches.slice(0, max).map(summarizeAgent),
          };
        },
      });
    },
  });

  // 2. Open MCP Registry plugin
  ctx.registerPlugin({
    id: "mcp-registry",
    name: "Open MCP Registry",
    description: "Resolves Open MCP servers and tool packages attached to any of the 93 agents.",
    category: "tools",
    setup({ registerTool }) {
      registerTool({
        name: "get_agent_mcps",
        description: "Get the Open MCP servers assigned to a specific agent ID or overall org MCP summary.",
        parameters: {
          type: "object",
          properties: {
            agent_id: { type: "number", description: "Agent ID (optional)." },
          },
        },
        execute: async ({ agent_id }, execCtx) => {
          const targetId = Number(agent_id || execCtx?.agent?.id || 0);
          if (targetId > 0) {
            const agent = (store.agents || []).find((a) => a.id === targetId);
            if (!agent) return { ok: false, error: `Agent ${targetId} not found.` };
            return {
              ok: true,
              agent_id: agent.id,
              agent_name: agent.name,
              dept: agent.dept,
              mcps: getMcpDetails(agent.mcp || []),
            };
          }
          return {
            ok: true,
            summary: getMcpDirectorySummary(store.agents || []),
          };
        },
      });
    },
  });

  // 3. CEO Elena Delegation plugin
  ctx.registerPlugin({
    id: "ceo-delegation",
    name: "CEO & Boardroom Delegation",
    description: "Forwards directives from Ultron -> CEO Elena -> Boardroom SOPs -> Team Lead -> Employees.",
    category: "orchestration",
    setup({ registerTool }) {
      registerTool({
        name: "dispatch_ceo_order",
        description: "Assign a project or task to CEO Elena so she convenes the Boardroom, drafts SOPs, and activates the responsible department.",
        parameters: {
          type: "object",
          properties: {
            objective: { type: "string", description: "Work order objective to delegate." },
            parallel: { type: "boolean", description: "Whether to run alongside current tasks." },
          },
          required: ["objective"],
        },
        execute: async ({ objective, parallel = false }) => {
          const task = createActiveTaskRecord(
            objective,
            store.agents,
            store.departments,
            "deepseek-harness",
            "boardroom"
          );
          const meetingId = recordBoardroomSopMeeting(task);
          const activeTasks = setActiveTask(task, { replace: !parallel });
          return {
            ok: true,
            meeting_id: meetingId,
            task_id: task.id,
            objective: task.objective,
            departments: task.departments.map((d) => ({
              dept_id: d.dept_id,
              dept_name: d.dept_name,
              director_name: d.director_name,
              lead_name: d.lead_name,
              summary: d.summary,
            })),
            sop_count: task.boardroom?.sops?.length || 0,
            assigned_count: task.assignments.length,
            active_tasks: activeTasks,
            active_work: buildActiveWorkState(activeTasks),
            action: "highlight_work",
          };
        },
      });
    },
  });

  // 4. Review Loop & Active Work plugin
  ctx.registerPlugin({
    id: "review-loop",
    name: "Active Work & Review Loop",
    description: "Inspects live department tasks, SOP approvals, send-backs, and cross-department transfers.",
    category: "orchestration",
    setup({ registerTool }) {
      registerTool({
        name: "inspect_active_work",
        description: "Inspect all currently active tasks, department statuses, and review-loop phases.",
        parameters: { type: "object", properties: {} },
        execute: async () => {
          const tasks = store.activeTasks || [];
          const active = buildActiveWorkState(tasks);
          return {
            ok: true,
            active_task_count: tasks.length,
            active_dept_count: active.active_dept_ids.length,
            tasks: tasks.slice(0, 6).map((t) => ({
              id: t.id,
              objective: t.objective,
              stage: t.stage,
              phase: t.review?.phase_label || t.stage,
              departments: t.departments.map((d) => d.dept_name),
              send_backs: t.review?.send_backs || 0,
              transfers: t.review?.transfers || 0,
            })),
          };
        },
      });
    },
  });

  // 5. OpenUltron Memory Vault plugin
  ctx.registerPlugin({
    id: "ultron-memory",
    name: "Ultron Memory Vault",
    description: "Shared persistent memory between DeepSeek Harness agent chats and OpenUltron.",
    category: "memory",
    setup({ registerTool }) {
      registerTool({
        name: "save_memory",
        description: "Save a durable note or priority into the shared OpenUltron & Agency memory vault.",
        parameters: {
          type: "object",
          properties: {
            title: { type: "string" },
            note: { type: "string" },
          },
          required: ["note"],
        },
        execute: async ({ title = "Harness Memory", note }, execCtx) => {
          const cleanNote = sanitizeMessage(note).slice(0, 400);
          if (!cleanNote) return { ok: false, error: "Note content cannot be empty." };
          if (!Array.isArray(store.agencyMemory)) store.agencyMemory = [];
          const item = {
            id: Date.now(),
            title: sanitizeMessage(title).slice(0, 80) || "Harness Memory",
            note: cleanNote,
            source: execCtx?.agent ? `${execCtx.agent.name} (dsh)` : "OpenUltron (dsh)",
            created_at: new Date().toISOString(),
          };
          store.agencyMemory.unshift(item);
          if (store.agencyMemory.length > 60) store.agencyMemory.pop();
          persistStore();
          return { ok: true, saved: item, total_memories: store.agencyMemory.length };
        },
      });
      registerTool({
        name: "recall_memories",
        description: "Recall recent memories stored by OpenUltron or previous agent chats.",
        parameters: {
          type: "object",
          properties: {
            limit: { type: "number" },
          },
        },
        execute: async ({ limit = 5 }) => {
          const max = Math.min(12, Math.max(1, Number(limit) || 5));
          const mems = (store.agencyMemory || []).slice(0, max).map((m) => ({
            title: m.title || "Memory",
            note: m.note || m.objective || "",
            source: m.source || "Agency",
            created_at: m.created_at,
          }));
          return { ok: true, count: (store.agencyMemory || []).length, memories: mems };
        },
      });
    },
  });

  // 6. Boardroom Context plugin
  ctx.registerPlugin({
    id: "boardroom-context",
    name: "Boardroom Minutes",
    description: "Reads recent Boardroom SOP meetings and executive governance decisions.",
    category: "governance",
    setup({ registerTool }) {
      registerTool({
        name: "get_boardroom_meetings",
        description: "Fetch the most recent Boardroom SOP meetings and directives.",
        parameters: {
          type: "object",
          properties: {
            limit: { type: "number" },
          },
        },
        execute: async ({ limit = 4 }) => {
          const max = Math.min(10, Math.max(1, Number(limit) || 4));
          const rows = (store.boardMeetings || []).slice(-max).reverse().map((m) => ({
            id: m.id,
            symbol: m.symbol,
            directive: m.directive,
            confidence: m.confidence,
            created_at: m.created_at || m.candle_ts,
          }));
          return { ok: true, total_meetings: (store.boardMeetings || []).length, meetings: rows };
        },
      });
    },
  });

  // 7. Treasury & Hash-Chain Ledger plugin
  ctx.registerPlugin({
    id: "ledger-inspector",
    name: "Treasury & Ledger Inspector",
    description: "Reads live treasury cash balance and cryptographic hash-chain integrity status.",
    category: "finance",
    setup({ registerTool }) {
      registerTool({
        name: "get_treasury_status",
        description: "Return the primary treasury account balance, mode, and hash-chain integrity check.",
        parameters: { type: "object", properties: {} },
        execute: async () => {
          const acct = getPrimaryAccount();
          const integrity = getChainIntegrity();
          return {
            ok: true,
            account_name: acct?.name || "Main Trading Treasury",
            mode: acct?.mode || "DRY_RUN",
            currency: acct?.currency || "USDT",
            unallocated_cash: acct?.unallocated_cash ?? 0,
            allocated_cash: acct?.allocated_cash ?? 0,
            ledger_entries: (store.ledgerEntries || []).length,
            integrity_pass: integrity.integrity_pass,
            integrity_message: integrity.message,
          };
        },
      });
    },
  });

  return ctx;
}

export const defaultHarness = buildCraftiHarnessContext();

// --- Event-Sourced Durable Session Management ---

function ensureSessionArray() {
  if (!Array.isArray(store.harnessSessions)) store.harnessSessions = [];
  return store.harnessSessions;
}

export function listSessions() {
  return ensureSessionArray().map((s) => ({
    id: s.id,
    title: s.title,
    agent_id: s.agent_id ?? null,
    agent_name: s.agent_name || "Ultron Orchestrator",
    dept: s.dept || "Command Core",
    connected_ultron: s.connected_ultron !== false,
    provider: s.provider || "dsh-local-plugins",
    model: s.model || DEFAULT_DEEPSEEK_MODEL,
    message_count: s.events.filter((e) => e.type === "user/message" || e.type === "assistant/message").length,
    event_count: s.events.length,
    created_at: s.created_at,
    updated_at: s.updated_at,
  }));
}

export function getOrCreateSession({
  sessionId,
  agentId = null,
  connectedUltron = true,
  title = "",
} = {}) {
  const sessions = ensureSessionArray();
  const cleanId = sanitizeSessionId(sessionId);
  let session = sessions.find((s) => s.id === cleanId);
  const parsedAgentId = agentId != null && agentId !== "" ? Number(agentId) : null;
  const agent = parsedAgentId ? (store.agents || []).find((a) => a.id === parsedAgentId) : null;

  if (!session) {
    const now = new Date().toISOString();
    session = {
      id: cleanId,
      title: sanitizeMessage(title).slice(0, 80) || (agent ? `${agent.name} Chat` : "Ultron Harness Session"),
      agent_id: agent ? agent.id : null,
      agent_name: agent ? agent.name : "Ultron Orchestrator",
      dept: agent ? agent.dept : "Command Core",
      connected_ultron: Boolean(connectedUltron),
      provider: getHarnessConfigStatus().active_provider,
      model: DEFAULT_DEEPSEEK_MODEL,
      turn_seq: 0,
      events: [],
      created_at: now,
      updated_at: now,
    };
    sessions.unshift(session);
    while (sessions.length > MAX_SESSIONS) sessions.pop();
  } else if (agent && session.agent_id !== agent.id) {
    session.agent_id = agent.id;
    session.agent_name = agent.name;
    session.dept = agent.dept;
  }
  return session;
}

export function getSessionDetail(sessionId) {
  const cleanId = String(sessionId || "").trim();
  const session = ensureSessionArray().find((s) => s.id === cleanId);
  if (!session) return null;
  return {
    id: session.id,
    title: session.title,
    agent_id: session.agent_id ?? null,
    agent_name: session.agent_name || "Ultron Orchestrator",
    dept: session.dept || "Command Core",
    connected_ultron: session.connected_ultron !== false,
    provider: session.provider,
    model: session.model,
    created_at: session.created_at,
    updated_at: session.updated_at,
    event_count: session.events.length,
    messages: deriveMessagesFromEvents(session.events),
    events: session.events.slice(-80),
  };
}

export function deleteSession(sessionId) {
  const sessions = ensureSessionArray();
  const cleanId = String(sessionId || "").trim();
  const before = sessions.length;
  store.harnessSessions = sessions.filter((s) => s.id !== cleanId);
  if (store.harnessSessions.length !== before) {
    persistStore();
    return true;
  }
  return false;
}

export function appendSessionEvent(session, type, payload = {}) {
  const seq = session.events.length > 0 ? session.events[session.events.length - 1].seq + 1 : 1;
  const event = {
    seq,
    type,
    ts: new Date().toISOString(),
    ...payload,
  };
  session.events.push(event);
  if (session.events.length > MAX_EVENTS_PER_SESSION) {
    session.events = session.events.slice(-MAX_EVENTS_PER_SESSION);
  }
  session.updated_at = event.ts;
  return event;
}

/**
 * Pure projection mirroring dsh-session deriveMessages()
 */
export function deriveMessagesFromEvents(events = []) {
  const messages = [];
  let pendingTools = [];

  for (const ev of events) {
    if (ev.type === "user/message") {
      pendingTools = [];
      messages.push({
        id: `ev-${ev.seq}`,
        role: "user",
        content: ev.content || "",
        ts: ev.ts,
      });
    } else if (ev.type === "tool/call") {
      pendingTools.push({
        tool: ev.tool,
        plugin_id: ev.plugin_id || "core",
        args: ev.args || {},
        result: null,
      });
    } else if (ev.type === "tool/result") {
      const match = [...pendingTools].reverse().find((t) => t.tool === ev.tool && t.result === null);
      if (match) match.result = ev.result;
    } else if (ev.type === "assistant/message") {
      messages.push({
        id: `ev-${ev.seq}`,
        role: "assistant",
        content: ev.content || "",
        provider: ev.provider || "dsh-local-plugins",
        model: ev.model || DEFAULT_DEEPSEEK_MODEL,
        agent_name: ev.agent_name || "Ultron Orchestrator",
        tools: pendingTools.length ? [...pendingTools] : [],
        action: ev.action || null,
        ts: ev.ts,
      });
      pendingTools = [];
    }
  }
  return messages;
}

function buildSystemPrompt(agent, connectedUltron, executionMode = false) {
  const orgStats = `${(store.agents || []).length} agents across ${(store.departments || []).length} departments`;
  if (agent) {
    return [
      `You are ${agent.name} (${agent.role}, ${agent.tier}) in Crafti-Up's ${agent.dept} department.`,
      `You are running inside the DeepSeek Harness plugin runtime (${orgStats}).`,
      connectedUltron
        ? "You are linked to OpenUltron (voice & command orchestrator). Keep responses concise, accurate, and executive-ready so OpenUltron can also speak them aloud."
        : "Keep responses concise, structured, and grounded in tool results.",
      `Your assigned Open MCP tools: ${(agent.mcp || []).join(", ") || "none"}.`,
      executionMode ? "You have already been assigned this task by company management. Do not create a duplicate CEO order or claim external actions happened without a successful tool result. Produce a concrete deliverable, cite tool evidence, and state blockers honestly." : "When asked to build/audit/research/create something, call dispatch_ceo_order so CEO Elena convenes the Boardroom and drafts SOPs.",
      "Always use available harness tools to inspect real data before answering factual questions.",
    ].join(" ");
  }
  return [
    "You are OpenUltron connected to DeepSeek Harness (dsh plugin runtime) orchestrating Crafti-Up's 93-agent enterprise.",
    "Delegate work strictly through dispatch_ceo_order (Ultron -> CEO Elena -> Boardroom SOPs -> Team Lead -> Employees).",
    "Use query_agents, get_agent_mcps, inspect_active_work, save_memory, recall_memories, get_boardroom_meetings, and get_treasury_status to ground every answer in live data.",
    "Keep replies sharp, authoritative, and concise (2-4 sentences unless more detail is requested) so ElevenLabs voice playback sounds natural.",
  ].join(" ");
}

/**
 * Real DeepSeek API OpenAI-compatible tool-calling loop
 */
async function callDeepSeekWithTools({
  messages,
  harnessCtx,
  execCtx,
  model,
  reasoningEffort,
  apiKey,
  baseUrl,
  fetchImpl = globalThis.fetch,
  onToolCall,
  onToolResult,
}) {
  const endpoint = `${validateSafeBaseUrl(baseUrl)}/chat/completions`;
  const toolSchemas = harnessCtx.listToolSchemas();
  const convo = [...messages];
  const executedTools = [];
  let workActionData = null;

  for (let step = 0; step < MAX_TOOL_STEPS; step++) {
    const body = {
      model: model || DEFAULT_DEEPSEEK_MODEL,
      messages: convo,
      tools: toolSchemas,
      tool_choice: "auto",
      max_tokens: 900,
    };
    if (reasoningEffort && reasoningEffort !== "off" && String(model).includes("reason")) {
      body.reasoning_effort = reasoningEffort;
    }

    const resp = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(25000) : undefined,
    });

    if (!resp.ok) {
      const errText = (await resp.text().catch(() => "")).slice(0, 200);
      const err = new Error(`DeepSeek API error (${resp.status}): ${errText || "Upstream error"}`);
      err.status = resp.status;
      throw err;
    }

    const data = await resp.json();
    const msg = data?.choices?.[0]?.message;
    if (!msg) throw new Error("DeepSeek API returned an empty message.");

    const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    if (toolCalls.length === 0) {
      return {
        text: sanitizeMessage(msg.content || "Task processed."),
        toolsUsed: executedTools,
        workActionData,
      };
    }

    convo.push({
      role: "assistant",
      content: msg.content || null,
      tool_calls: toolCalls,
    });

    for (const tc of toolCalls) {
      const name = tc?.function?.name || "";
      let parsedArgs = {};
      try {
        parsedArgs = tc?.function?.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch {
        parsedArgs = {};
      }
      onToolCall?.({ tool: name, args: parsedArgs });
      const result = await harnessCtx.executeTool(name, parsedArgs, execCtx);
      onToolResult?.({ tool: name, result });
      executedTools.push({ tool: name, args: parsedArgs, result });
      if (result?.action === "highlight_work") {
        workActionData = result;
      }
      convo.push({
        role: "tool",
        tool_call_id: tc.id || `call-${step}`,
        content: JSON.stringify(result).slice(0, 4000),
      });
    }
  }

  return {
    text: "DeepSeek Harness reached the step limit after executing tools. Ask a follow-up to continue.",
    toolsUsed: executedTools,
    workActionData,
  };
}

/**
 * Deterministic Local Plugin Loop (zero-key fallback so every chat genuinely executes harness plugins)
 */
async function runLocalPluginLoop({
  userMessage,
  agent,
  harnessCtx,
  execCtx,
  onToolCall,
  onToolResult,
}) {
  const lower = userMessage.toLowerCase();
  const executedTools = [];
  const replyParts = [];
  let workActionData = null;

  async function invoke(name, args = {}) {
    onToolCall?.({ tool: name, args });
    const result = await harnessCtx.executeTool(name, args, execCtx);
    onToolResult?.({ tool: name, result });
    executedTools.push({ tool: name, args, result });
    if (result?.action === "highlight_work") workActionData = result;
    return result;
  }

  // 1. Memory save
  const saveMatch = userMessage.match(/(?:remember that|save to memory|note that|store in memory)\s+(.+)/i);
  if (saveMatch) {
    const note = saveMatch[1].replace(/[?.!]+$/, "").trim();
    const res = await invoke("save_memory", {
      title: agent ? `${agent.name} Note` : "Ultron Harness Memory",
      note,
    });
    if (res?.ok) {
      replyParts.push(`Saved to the shared OpenUltron & Harness memory vault: "${note}".`);
    }
  }

  // 2. Memory recall
  if (/(?:what do you remember|recall memor|my memor|saved notes|where did i park|priorities?)/i.test(lower) && !saveMatch) {
    const res = await invoke("recall_memories", { limit: 4 });
    if (res?.memories?.length) {
      replyParts.push(
        `Shared memory vault (${res.count} total): ` +
          res.memories.map((m) => `"${m.note}"`).join(" · ") +
          "."
      );
    } else {
      replyParts.push("The shared memory vault is currently empty. Say \"remember that ...\" to store a note.");
    }
  }

  // 3. Treasury & ledger status
  if (/(?:ledger|treasury|balance|cash|hash.?chain|bank|account|deposit)/i.test(lower)) {
    const res = await invoke("get_treasury_status");
    replyParts.push(
      `Treasury "${res.account_name}" (${res.mode}): ${res.unallocated_cash} ${res.currency} unallocated across ${res.ledger_entries} ledger entries. Hash chain: ${res.integrity_pass ? "verified intact" : "integrity warning"}.`
    );
  }

  // 4. Boardroom meetings
  if (/(?:boardroom|meeting|sop\b|debate|directive)/i.test(lower) && !shouldRouteAsWorkCommand(userMessage)) {
    const res = await invoke("get_boardroom_meetings", { limit: 3 });
    if (res.meetings.length) {
      replyParts.push(
        `Latest Boardroom (${res.total_meetings} total): ` +
          res.meetings.map((m) => `#${m.id} ${m.directive} (${m.symbol})`).join("; ") +
          "."
      );
    } else {
      replyParts.push("No Boardroom meetings recorded yet.");
    }
  }

  // 5. MCP tools query
  if (/\bmcp|tool(?:s|chain)?|plugin/i.test(lower)) {
    const res = await invoke("get_agent_mcps", agent ? { agent_id: agent.id } : {});
    if (res.mcps) {
      const names = res.mcps.map((m) => m.name).join(", ");
      replyParts.push(`${res.agent_name} (${res.dept}) is wired to ${res.mcps.length} Open MCPs: ${names}.`);
    } else if (res.summary) {
      replyParts.push(
        `Crafti-Up has ${res.summary.total_unique_mcps} unique Open MCP servers mapped across ${res.summary.total_agents} agents (${res.summary.total_assignments} total bindings).`
      );
    }
  }

  // 6. Active work inspection
  if (/(?:working on|active work|active task|status of|what'?s running|review loop|send.?back|transfer)/i.test(lower)) {
    const res = await invoke("inspect_active_work");
    if (res.active_task_count > 0) {
      replyParts.push(
        `Active work (${res.active_task_count} task${res.active_task_count === 1 ? "" : "s"}, ${res.active_dept_count} dept${res.active_dept_count === 1 ? "" : "s"}): ` +
          res.tasks.map((t) => `"${t.objective}" [${t.phase} → ${t.departments.join(", ")}]`).join("; ") +
          "."
      );
    } else {
      replyParts.push("All 24 departments are currently on standby with no active work orders.");
    }
  }

  // 7. CEO delegation / work order
  const wantsDelegate =
    /\b(?:delegate|assign|dispatch|order ceo|send to ceo)\b/i.test(lower) ||
    (shouldRouteAsWorkCommand(userMessage) && !/how many|list|show|what is|who is|remember/i.test(lower));
  if (wantsDelegate) {
    const cleanOrder = userMessage
      .replace(/^(?:ultron|hey ultron|ok ultron|jarvis|hey jarvis|ok jarvis)[\s,]+/i, "")
      .replace(/^(?:please\s+)?(?:delegate|assign|dispatch|order ceo|send to ceo)\s+(?:to\s+)?/i, "")
      .trim() || userMessage;
    const parallel = /\b(?:also|parallel|additionally)\b/i.test(lower);
    const res = await invoke("dispatch_ceo_order", { objective: cleanOrder, parallel });
    if (res?.ok) {
      const deptNames = res.departments.map((d) => d.dept_name).join(", ");
      const directors = res.departments.map((d) => d.director_name).join(", ");
      replyParts.push(
        `Delegated to CEO Elena via DeepSeek Harness. Boardroom Meeting #${res.meeting_id} drafted ${res.sop_count} SOP(s) with ${directors} (${deptNames}) and assigned ${res.assigned_count} agent(s). Watch the Agent Map light up.`
      );
    }
  }

  // 8. Directory lookup (explicit or when nothing matched yet)
  const deptMatch = (store.departments || []).find((d) =>
    lower.includes(d.name.toLowerCase()) ||
    lower.includes(d.name.toLowerCase().split(" ")[0])
  );
  const asksAgents = /(?:how many|who is|list|find|team|department|agent|director|lead|specialist|skill|report)/i.test(lower);
  if ((asksAgents || deptMatch) && !wantsDelegate) {
    const q = agent && !deptMatch && /your|you\b/i.test(lower) ? agent.name : deptMatch ? deptMatch.name : "";
    const res = await invoke("query_agents", { query: q, limit: 6 });
    if (res.agents.length) {
      const names = res.agents.map((a) => `${a.name} (${a.tier}${a.current_task ? " · Active" : ""})`).join(", ");
      replyParts.push(
        q
          ? `Found ${res.matched_count} matching agent(s) for "${q}" out of ${res.total_agents} total: ${names}.`
          : `Crafti-Up operates ${res.total_agents} agents across ${res.total_departments} departments (${res.active_departments} active right now). Sample: ${names}.`
      );
    }
  }

  // 9. Agent persona intro or general fallback
  if (replyParts.length === 0) {
    if (agent) {
      const mcpRes = await invoke("get_agent_mcps", { agent_id: agent.id });
      const activeRes = await invoke("inspect_active_work");
      const mcpList = (mcpRes.mcps || []).map((m) => m.name).join(", ") || "standard org tools";
      replyParts.push(
        `${agent.name} (${agent.role}, ${agent.dept}) online inside DeepSeek Harness, linked to OpenUltron. I'm equipped with ${mcpList}, and ${activeRes.active_dept_count} department(s) are currently active. Give me an objective to delegate through CEO Elena or ask about my team, MCPs, memory, or treasury.`
      );
    } else {
      const status = await invoke("inspect_active_work");
      replyParts.push(
        `OpenUltron × DeepSeek Harness ready (${(store.agents || []).length} agents, ${status.active_dept_count} active department(s)). Ask me about any department, agent MCP tools, treasury balance, saved memories, or say "make a website" to trigger CEO Elena and the Boardroom.`
      );
    }
  }

  return {
    text: replyParts.join(" "),
    toolsUsed: executedTools,
    workActionData,
  };
}

function makeSpokenSummary(text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (clean.length <= 420) return clean;
  return `${clean.slice(0, 417).trim()}...`;
}

/**
 * Execute one full DeepSeek Harness turn (event-sourced log + plugin waterfalls + provider routing).
 */
export async function runHarnessTurn({
  sessionId,
  message,
  agentId = null,
  connectedUltron = true,
  model = null,
  reasoningEffort = null,
  executionMode = false,
  requireRemoteProvider = false,
  harnessCtx = defaultHarness,
  env = process.env,
  fetchImpl = globalThis.fetch,
} = {}) {
  const cleanMessage = sanitizeMessage(message);
  const cfg = getHarnessConfigStatus(env);
  const selectedModel = sanitizeModelId(model, cfg.default_model);
  const selectedEffort = sanitizeReasoningEffort(reasoningEffort, cfg.default_reasoning_effort);
  if (requireRemoteProvider && !cfg.deepseek_configured) {
    const err = new Error("Autonomous execution is paused until DEEPSEEK_API_KEY and a valid DEEPSEEK_BASE_URL are configured.");
    err.status = 503;
    throw err;
  }
  const session = getOrCreateSession({ sessionId, agentId, connectedUltron });
  const agent = session.agent_id
    ? (store.agents || []).find((a) => a.id === session.agent_id) || null
    : null;

  // Pre-step waterfall (dsh agent/pre-step)
  const preStep = await harnessCtx.runWaterfall("agent/pre-step", { message: cleanMessage }, { session, agent });
  if (preStep?.rejected) {
    const err = new Error(preStep.reason || "Message rejected by harness policy.");
    err.status = 400;
    throw err;
  }

  session.turn_seq = (session.turn_seq || 0) + 1;
  const turn = session.turn_seq;
  const step = 1;
  const turnEventsStart = session.events.length;

  // Auto-title session on first user prompt
  if (turn === 1 && session.events.filter((e) => e.type === "user/message").length === 0) {
    session.title = preStep.message.slice(0, 56) + (preStep.message.length > 56 ? "…" : "");
  }

  appendSessionEvent(session, "turn/start", { turn, connected_ultron: Boolean(connectedUltron) });
  appendSessionEvent(session, "step/start", { turn, step, model: selectedModel, reasoning_effort: selectedEffort });

  const systemPrompt = buildSystemPrompt(agent, connectedUltron, executionMode);
  if (!session.events.some((e) => e.type === "system/message")) {
    appendSessionEvent(session, "system/message", { content: systemPrompt });
  }
  appendSessionEvent(session, "user/message", {
    content: preStep.message,
    source: connectedUltron ? "ultron" : "chat",
  });

  const execCtx = { session, agent, turn, step };
  const onToolCall = ({ tool, args }) => {
    const pluginMeta = harnessCtx.listPlugins().find((p) => p.tools.some((t) => t.name === tool));
    appendSessionEvent(session, "tool/call", {
      turn,
      step,
      tool,
      plugin_id: pluginMeta?.id || "core",
      args,
    });
  };
  const onToolResult = ({ tool, result }) => {
    appendSessionEvent(session, "tool/result", {
      turn,
      step,
      tool,
      ok: result?.ok !== false,
      result,
    });
  };

  let providerUsed = "dsh-local-plugins";
  let turnResult = null;
  let fallbackNotice = null;

  const historyMessages = deriveMessagesFromEvents(session.events).map((m) => ({
    role: m.role,
    content: m.content,
  }));
  const llmMessages = [{ role: "system", content: systemPrompt }, ...historyMessages.slice(-12)];

  // 1. Primary: DeepSeek Official API when DEEPSEEK_API_KEY is configured
  const deepseekKey = String(env?.DEEPSEEK_API_KEY || "").trim();
  if (deepseekKey && !cfg.base_url_error) {
    try {
      turnResult = await callDeepSeekWithTools({
        messages: llmMessages,
        harnessCtx,
        execCtx,
        model: selectedModel,
        reasoningEffort: selectedEffort,
        apiKey: deepseekKey,
        baseUrl: cfg.base_url,
        fetchImpl,
        onToolCall,
        onToolResult,
      });
      providerUsed = "deepseek-official";
    } catch (err) {
      if (requireRemoteProvider) throw err;
      fallbackNotice = `DeepSeek API unavailable (${err.status || "error"}); ran local dsh plugin loop.`;
    }
  }

  // 2. Secondary: Local dsh plugin loop (deterministic, executes real plugins with zero key)
  if (!turnResult && requireRemoteProvider) {
    const err = new Error("Remote model execution did not complete; local demo fallback is disabled for autonomous jobs.");
    err.status = 503;
    throw err;
  }
  if (!turnResult) {
    turnResult = await runLocalPluginLoop({
      userMessage: preStep.message,
      agent,
      harnessCtx,
      execCtx,
      onToolCall,
      onToolResult,
    });
    providerUsed = "dsh-local-plugins";
  }

  const finalAction = turnResult.workActionData?.action || null;
  appendSessionEvent(session, "assistant/message", {
    turn,
    step,
    content: turnResult.text,
    provider: providerUsed,
    model: providerUsed === "deepseek-official" ? selectedModel : "dsh-local-plugins",
    agent_name: agent ? agent.name : "Ultron Orchestrator",
    action: finalAction,
  });
  appendSessionEvent(session, "step/end", { turn, step });
  appendSessionEvent(session, "turn/end", { turn, reason: "completed" });

  session.provider = providerUsed;
  session.model = providerUsed === "deepseek-official" ? selectedModel : "dsh-local-plugins";
  persistStore();

  const newEvents = session.events.slice(turnEventsStart);
  const workData = turnResult.workActionData
    ? {
        task: (store.activeTasks || [])[0] || null,
        meeting_id: turnResult.workActionData.meeting_id,
        auto_cascade: true,
        active_tasks: turnResult.workActionData.active_tasks,
        active_work: turnResult.workActionData.active_work,
        agency_url: "/agency",
      }
    : {};

  return {
    success: true,
    session_id: session.id,
    turn,
    provider: providerUsed,
    model: session.model,
    fallback_notice: fallbackNotice,
    connected_ultron: Boolean(connectedUltron),
    agent: agent ? summarizeAgent(agent) : null,
    response: turnResult.text,
    spoken_response: makeSpokenSummary(turnResult.text),
    action: finalAction,
    data: {
      ...workData,
      harness_session_id: session.id,
      harness_url: `/harness?session=${encodeURIComponent(session.id)}${agent ? `&agent=${agent.id}` : ""}`,
    },
    tools_used: turnResult.toolsUsed.map((t) => ({
      tool: t.tool,
      ok: t.result?.ok !== false,
      args: t.args,
      result: t.result,
    })),
    events: newEvents,
    session_summary: getSessionDetail(session.id),
    timestamp: new Date().toISOString(),
  };
}
