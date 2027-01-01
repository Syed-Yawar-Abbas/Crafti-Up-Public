import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assignMcpsToAllAgents } from "./mcps.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SNAPSHOT_PATH = path.resolve(__dirname, "..", "data", "crafti_agents_snapshot.json");
const DEFAULT_DB_PATH = path.resolve(__dirname, "..", "data", "crafti_up_db.json");
const GENESIS_HASH = "GENESIS_CRAFTI_UP_ROOT";

export const DB_PATH = path.resolve(process.env.CRAFTI_DB_PATH?.trim() || DEFAULT_DB_PATH);
export const DATABASE_LABEL = path.basename(DB_PATH);

const nowIso = () => new Date().toISOString();

function loadSnapshot() {
  const raw = fs.readFileSync(SNAPSHOT_PATH, "utf-8");
  return JSON.parse(raw);
}

function hashLedgerPayload(payload) {
  const sorted = {
    account_id: payload.account_id,
    bot_id: payload.bot_id,
    cash_delta: payload.cash_delta,
    created_at: payload.created_at,
    entry_type: payload.entry_type,
    fee_amount: payload.fee_amount,
    invested_delta: payload.invested_delta,
    prev_hash: payload.prev_hash,
    realized_pnl: payload.realized_pnl,
    seq_no: payload.seq_no,
  };
  return crypto.createHash("sha256").update(JSON.stringify(sorted), "utf-8").digest("hex");
}

function createInitialState() {
  const snapshot = loadSnapshot();
  const createdAt = nowIso();

  const accounts = [
    {
      id: 1,
      name: "Main Trading Treasury",
      mode: "DRY_RUN",
      currency: "USDT",
      unallocated_cash: 0.0,
      allocated_cash: 0.0,
      realized_pnl_total: 0.0,
      daily_loss_limit_pct: 0.03,
      kill_switch_active: 0,
      created_at: createdAt,
      updated_at: createdAt,
    },
  ];

  // Mirror org_hierarchy.py seed_initial_org()
  const bots = [
    {
      id: 1,
      bot_key: "bot_boardroom_ceo",
      display_name: "Yawar (CEO)",
      department: "BOARDROOM",
      hierarchy_level: "MANAGER",
      parent_bot_id: null,
      role_title: "Chief Executive Officer",
      status: "ACTIVE",
      dry_run: 1,
      allocated_capital: 0.0,
      max_risk_per_trade: 0.01,
      trainee_score: 0.0,
      config_json: "{}",
      created_at: createdAt,
      updated_at: createdAt,
    },
    ["bot_trading_manager", "Alpha Manager", "TRADING", "MANAGER", "Trading Ops Orchestrator", "ACTIVE"],
    ["bot_research_manager", "R&D Director", "RESEARCH_RD", "MANAGER", "Quantitative Research Lead", "ACTIVE"],
    ["bot_finance_manager", "Zack (Finance)", "FINANCE", "MANAGER", "Treasury Manager & CFO", "ACTIVE"],
    ["bot_cybersec_manager", "Sarah (Security)", "CYBERSEC", "MANAGER", "Head of Cyber Security", "ACTIVE"],
    ["bot_software_manager", "Alex (Tech)", "SOFTWARE_DEV", "MANAGER", "Chief Technical Officer", "ACTIVE"],
    ["bot_compliance_officer", "Elena (Compliance)", "FINANCE", "TEAM_LEAD", "Risk & Compliance Auditor", "ACTIVE"],
  ].map((entry, idx) => {
    if (idx === 0) return entry;
    const [bot_key, display_name, department, hierarchy_level, role_title, status] = entry;
    return {
      id: idx + 1,
      bot_key,
      display_name,
      department,
      hierarchy_level,
      parent_bot_id: 1,
      role_title,
      status,
      dry_run: 1,
      allocated_capital: 0.0,
      max_risk_per_trade: 0.01,
      trainee_score: 0.0,
      config_json: "{}",
      created_at: createdAt,
      updated_at: createdAt,
    };
  });

  const departments = (snapshot.departments || []).map((d) => ({
    id: d.id,
    name: d.name,
  }));

  const agents = (snapshot.agents || []).map((a) => ({
    id: a.id,
    name: a.name,
    dept_id: a.dept_id,
    dept: a.dept,
    role: a.role,
    tier: a.tier,
    reports_to: a.reports_to ?? null,
    efficiency: a.efficiency ?? null,
    status: a.status || "registered",
    voice: { ...(a.voice || {}) },
    skills: {
      technical: a.skills?.technical ?? null,
      comms: a.skills?.comms ?? null,
      compliance: a.skills?.compliance ?? null,
      tags: Array.isArray(a.skills?.tags) ? [...a.skills.tags] : [],
    },
    mcp: Array.isArray(a.mcp) ? [...a.mcp] : [],
    connected: Array.isArray(a.connected) ? [...a.connected] : [],
    pipelines: Array.isArray(a.pipelines) ? [...a.pipelines] : [],
    runtime_bot_id: null,
  }));
  assignMcpsToAllAgents(agents);

  return {
    accounts,
    bots,
    departments,
    agents,
    ledgerEntries: [],
    boardMeetings: [],
    securityAudits: [],
    chairmanCommands: [],
    assistantExamples: [],
    assistantLog: [],
    agencyMemory: [],
    autoPilot: true,
    autonomousQueue: [
      { id: 1, objective: "Perform continuous security audit across all microservices and patch dependency vulnerabilities.", status: "queued", assigned: "Security Sarah" },
      { id: 2, objective: "Optimize database indexes and query performance for real-time multi-agent sync.", status: "queued", assigned: "Tech Lead James" },
      { id: 3, objective: "Generate high-conversion marketing campaign copy for the upcoming AI Agentic OS release.", status: "queued", assigned: "Marketing Daniel" }
    ],
    autonomousActivityLog: [],
    activeTasks: [],
    harnessSessions: [],
    nextAccountId: accounts.length + 1,
    nextMeetingId: 1,
  };
}

function writeAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf-8");
  fs.renameSync(tmpPath, filePath);
}

function loadOrInitState() {
  if (fs.existsSync(DB_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(DB_PATH, "utf-8"));
      if (parsed && Array.isArray(parsed.agents) && Array.isArray(parsed.departments) && Array.isArray(parsed.accounts)) {
        const mcpCheck = assignMcpsToAllAgents(parsed.agents);
        const state = {
          accounts: parsed.accounts,
          bots: Array.isArray(parsed.bots) ? parsed.bots : [],
          departments: parsed.departments,
          agents: parsed.agents,
          ledgerEntries: Array.isArray(parsed.ledgerEntries) ? parsed.ledgerEntries : [],
          boardMeetings: Array.isArray(parsed.boardMeetings) ? parsed.boardMeetings : [],
          securityAudits: Array.isArray(parsed.securityAudits) ? parsed.securityAudits : [],
          chairmanCommands: Array.isArray(parsed.chairmanCommands) ? parsed.chairmanCommands : [],
          assistantExamples: Array.isArray(parsed.assistantExamples) ? parsed.assistantExamples : [],
          assistantLog: Array.isArray(parsed.assistantLog) ? parsed.assistantLog : [],
          agencyMemory: Array.isArray(parsed.agencyMemory) ? parsed.agencyMemory : [],
          autoPilot: parsed.autoPilot !== undefined ? Boolean(parsed.autoPilot) : true,
          autonomousQueue: Array.isArray(parsed.autonomousQueue) ? parsed.autonomousQueue : [],
          autonomousActivityLog: Array.isArray(parsed.autonomousActivityLog) ? parsed.autonomousActivityLog : [],
          activeTasks: Array.isArray(parsed.activeTasks) ? parsed.activeTasks : [],
          harnessSessions: Array.isArray(parsed.harnessSessions) ? parsed.harnessSessions : [],
          nextAccountId: Number(parsed.nextAccountId) || parsed.accounts.length + 1,
          nextMeetingId: Number(parsed.nextMeetingId) || (parsed.boardMeetings?.length || 0) + 1,
        };
        if (mcpCheck.updatedCount > 0) {
          try {
            writeAtomic(DB_PATH, state);
          } catch (err) {
            console.warn(`Could not persist MCP updates to ${DB_PATH}:`, err.message);
          }
        }
        return state;
      }
    } catch (err) {
      console.warn(`Failed to parse existing database at ${DB_PATH}; re-initializing:`, err.message);
    }
  }
  const initial = createInitialState();
  try {
    writeAtomic(DB_PATH, initial);
  } catch (err) {
    console.warn(`Could not persist database to ${DB_PATH}:`, err.message);
  }
  return initial;
}

export const store = loadOrInitState();

export function persistStore() {
  try {
    writeAtomic(DB_PATH, store);
    return true;
  } catch (err) {
    console.error(`Failed to persist Crafti-Up DB to ${DB_PATH}:`, err.message);
    return false;
  }
}

export function setActiveTask(taskEntry, { replace = false } = {}) {
  if (!Array.isArray(store.activeTasks)) store.activeTasks = [];
  if (replace) {
    store.activeTasks = [taskEntry];
  } else {
    // Replace any previous task targeting the exact same objective text to avoid duplicates
    const norm = String(taskEntry.objective || "").trim().toLowerCase();
    store.activeTasks = store.activeTasks.filter(
      (t) => String(t.objective || "").trim().toLowerCase() !== norm
    );
    store.activeTasks.unshift(taskEntry);
    if (store.activeTasks.length > 12) store.activeTasks.pop();
  }
  persistStore();
  return store.activeTasks;
}

export function clearActiveTask(taskId) {
  if (!Array.isArray(store.activeTasks)) store.activeTasks = [];
  const before = store.activeTasks.length;
  store.activeTasks = store.activeTasks.filter((t) => String(t.id) !== String(taskId));
  persistStore();
  return before !== store.activeTasks.length;
}

export function clearAllActiveTasks() {
  store.activeTasks = [];
  persistStore();
  return true;
}

export function setActiveTaskStage(taskId, stage) {
  const valid = ["boardroom", "lead_briefing", "executing"];
  if (!valid.includes(stage)) return null;
  if (!Array.isArray(store.activeTasks)) store.activeTasks = [];
  const task = store.activeTasks.find((t) => String(t.id) === String(taskId));
  if (!task) return null;
  task.stage = stage;
  task.stage_label =
    stage === "boardroom"
      ? "Boardroom & SOPs"
      : stage === "lead_briefing"
      ? "Team Lead Briefing"
      : "Employees Executing";
  persistStore();
  return task;
}

export function updateActiveTask(task) {
  if (!task || !task.id) return null;
  if (!Array.isArray(store.activeTasks)) store.activeTasks = [];
  const idx = store.activeTasks.findIndex((t) => String(t.id) === String(task.id));
  if (idx >= 0) {
    store.activeTasks[idx] = task;
  } else {
    store.activeTasks.unshift(task);
  }
  persistStore();
  return task;
}

export function getDbStatus() {
  let exists = false;
  let bytes = 0;
  let updatedAt = null;
  try {
    const stat = fs.statSync(DB_PATH);
    exists = true;
    bytes = stat.size;
    updatedAt = stat.mtime.toISOString();
  } catch {
    exists = false;
  }
  return {
    db_path: DB_PATH,
    relative_path: path.relative(process.cwd(), DB_PATH) || DB_PATH,
    exists,
    bytes,
    updated_at: updatedAt,
    backend: "file-json-pipeline",
    tables: getTablesSummary(),
  };
}

export function createOrGetAccount(name, mode = "DRY_RUN", limitPct = 0.03) {
  let account = store.accounts.find((a) => a.name === name);
  if (account) return account;
  const now = nowIso();
  account = {
    id: store.nextAccountId++,
    name,
    mode,
    currency: "USDT",
    unallocated_cash: 0.0,
    allocated_cash: 0.0,
    realized_pnl_total: 0.0,
    daily_loss_limit_pct: limitPct,
    kill_switch_active: 0,
    created_at: now,
    updated_at: now,
  };
  store.accounts.push(account);
  persistStore();
  return account;
}

export function getPrimaryAccount() {
  return store.accounts[0] || null;
}

export function getSystemBotId() {
  return store.bots[0]?.id ?? null;
}

export function addLedgerEntry({
  account_id,
  bot_id = null,
  entry_type,
  cash_delta,
  invested_delta = 0.0,
  fee_amount = 0.0,
  realized_pnl = 0.0,
  symbol = null,
  side = null,
  quantity = null,
  price = null,
  metadata = {},
  client_order_id = null,
}) {
  const account = store.accounts.find((a) => a.id === account_id);
  if (!account) {
    throw new Error(`Account ${account_id} not found.`);
  }

  const latest = store.ledgerEntries[store.ledgerEntries.length - 1];
  const nextSeq = latest ? latest.seq_no + 1 : 1;
  const prevHash = latest ? latest.entry_hash : GENESIS_HASH;
  const runningCash = Number(((latest ? latest.running_cash_balance : 0) + cash_delta).toFixed(2));
  const createdAt = nowIso();

  const entryHash = hashLedgerPayload({
    seq_no: nextSeq,
    account_id,
    bot_id,
    entry_type,
    cash_delta,
    invested_delta,
    fee_amount,
    realized_pnl,
    prev_hash: prevHash,
    created_at: createdAt,
  });

  const entry = {
    id: nextSeq,
    seq_no: nextSeq,
    account_id,
    bot_id,
    client_order_id,
    entry_type,
    symbol,
    side,
    quantity,
    price,
    fee_amount,
    realized_pnl,
    cash_delta,
    invested_delta,
    running_cash_balance: runningCash,
    prev_hash: prevHash,
    entry_hash: entryHash,
    metadata_json: JSON.stringify(metadata || {}),
    created_at: createdAt,
  };

  store.ledgerEntries.push(entry);
  account.unallocated_cash = Number((account.unallocated_cash + cash_delta).toFixed(2));
  account.allocated_cash = Number((account.allocated_cash + invested_delta).toFixed(2));
  account.realized_pnl_total = Number((account.realized_pnl_total + realized_pnl).toFixed(2));
  account.updated_at = createdAt;

  persistStore();
  return nextSeq;
}

export function getChainIntegrity() {
  let expectedPrevHash = GENESIS_HASH;
  for (const entry of store.ledgerEntries) {
    if (entry.prev_hash !== expectedPrevHash) {
      return {
        integrity_pass: false,
        message: `Hash chain broken at seq ${entry.seq_no}. Prev hash mismatch.`,
      };
    }
    const calcHash = hashLedgerPayload({
      seq_no: entry.seq_no,
      account_id: entry.account_id,
      bot_id: entry.bot_id,
      entry_type: entry.entry_type,
      cash_delta: entry.cash_delta,
      invested_delta: entry.invested_delta,
      fee_amount: entry.fee_amount,
      realized_pnl: entry.realized_pnl,
      prev_hash: entry.prev_hash,
      created_at: entry.created_at,
    });
    if (calcHash !== entry.entry_hash) {
      return {
        integrity_pass: false,
        message: `Record integrity failure at seq ${entry.seq_no}. Data changed!`,
      };
    }
    expectedPrevHash = entry.entry_hash;
  }
  return {
    integrity_pass: true,
    message: "Integrity verified: all double-entry logs chain cryptographically without errors.",
  };
}

export function getTablesSummary() {
  return [
    { name: "accounts", rows: store.accounts.length },
    { name: "assistant_examples", rows: store.assistantExamples.length },
    { name: "assistant_log", rows: store.assistantLog.length },
    { name: "board_meetings", rows: store.boardMeetings.length },
    { name: "bots", rows: store.bots.length },
    { name: "chairman_commands", rows: store.chairmanCommands.length },
    { name: "ledger_entries", rows: store.ledgerEntries.length },
    { name: "org_agent_bot_links", rows: store.agents.filter((a) => a.runtime_bot_id !== null).length },
    { name: "org_agent_department_links", rows: store.agents.reduce((s, a) => s + a.connected.length, 0) },
    { name: "org_agent_mcp_tools", rows: store.agents.reduce((s, a) => s + a.mcp.length, 0) },
    { name: "org_agent_pipelines", rows: store.agents.reduce((s, a) => s + a.pipelines.length, 0) },
    { name: "org_agent_skills", rows: store.agents.length },
    { name: "org_agents", rows: store.agents.length },
    { name: "org_departments", rows: store.departments.length },
    { name: "harness_sessions", rows: Array.isArray(store.harnessSessions) ? store.harnessSessions.length : 0 },
    { name: "security_audits", rows: store.securityAudits.length },
  ];
}
