import { getChainIntegrity, getPrimaryAccount, persistStore, store } from "./store.js";
import * as payments from "./payments.js";
import * as boardroom from "./boardroom.js";

export const CORPUS = {
  greeting: ["hello", "hi", "hey there", "good morning", "good evening", "hey yawar", "hi yawar how are you", "salam", "assalamualaikum", "what's up", "yo"],
  thanks: ["thanks", "thank you", "thanks a lot", "great job", "perfect thank you", "awesome thanks", "cheers", "appreciate it"],
  goodbye: ["bye", "goodbye", "see you later", "that is all", "talk to you later", "i am done for today"],
  help: ["help", "what can you do", "what are your capabilities", "how do i use you", "show me commands", "what can i ask you", "guide me", "list your features"],
  status: ["status", "system status", "how is the firm doing", "give me a briefing", "status report", "is everything running", "are all systems green", "check the system", "health check", "any problems", "brief me"],
  balance: ["what is the balance", "how much cash do we have", "treasury balance", "show me the treasury", "how much money is in the account", "available funds", "what is our cash position", "how much capital", "show account balance"],
  ledger: ["show the ledger", "recent transactions", "last transactions", "latest ledger entries", "what was the last payment", "show transaction history", "recent deposits", "list the ledger"],
  integrity: ["verify the ledger", "is the ledger intact", "check hash chain", "audit the ledger integrity", "has the ledger been tampered", "verify cryptographic chain", "is the chain valid"],
  deposit: ["deposit money", "make a payment", "pay 250 dollars via nayapay", "send funds through meezan", "add funds to the treasury", "process a payment", "transfer 500 usd", "top up the treasury", "deposit 100 with stripe", "i want to pay", "fund the account"],
  fees: ["what are the fees", "how much is the fee", "payment fee rate", "what do you charge", "transaction fees", "how much commission"],
  gateways: ["which payment channels are available", "what gateways do we support", "list payment methods", "can we pay with nayapay", "supported banks"],
  debate: ["run a boardroom debate", "start a board meeting", "debate this proposal", "hold a meeting about the stripe upgrade", "let the directors vote", "convene the board", "boardroom session about security", "simulate a board discussion"],
  last_meeting: ["what happened in the last meeting", "latest board decision", "show previous board meetings", "what did the board decide", "last boardroom result", "meeting history"],
  agent_lookup: ["who is elena", "tell me about the cto", "what does the head of security do", "find agent yawar", "show me details of an agent", "who handles compliance", "who leads finance", "look up agent", "who is the ceo", "who reports to the cto"],
  department_info: ["tell me about the finance department", "which departments exist", "list the departments", "how many agents in software development", "who works in cybersecurity", "show department structure", "what departments do we have"],
  agent_count: ["how many agents do we have", "total number of agents", "count the bots", "how large is the organisation", "how many employees", "size of the team"],
  navigate: ["open the boardroom page", "take me to banking", "go to the treasury", "show me the agent map", "go home", "open the console", "navigate to the bank page", "switch to the boardroom tab"],
  kill_switch: ["is the kill switch on", "kill switch status", "has trading been halted", "is trading enabled", "risk limits status", "drawdown protection"],
  capabilities_agent: ["what skills does the cto have", "which mcp tools are assigned", "show skills for an agent", "who is the most efficient agent", "top performing agents", "best agent by efficiency", "highest compliance score"],
  repeat: ["do it again", "repeat that", "same again", "say that again", "run it once more", "one more time"],
  confirm: ["yes", "yes please", "confirm", "go ahead", "do it", "proceed", "sure", "approved", "yep", "okay do it"],
  cancel: ["no", "cancel", "cancel that", "stop", "never mind", "abort", "don't do it", "forget it", "nope"],
  who_are_you: ["who are you", "what is your name", "what are you", "are you a bot", "introduce yourself", "tell me about yourself"],
};

const STOP = new Set(
  "the a an is are was were to of in on for me my us our please can you could would do does did it this that and or with about at by be i we show tell give".split(" ")
);
const TOKEN = /[a-z0-9']+/g;

const GATEWAY_ALIASES = {
  "meezan bank": "Meezan Bank",
  "naya pay": "NayaPay",
  meezan: "Meezan Bank",
  nayapay: "NayaPay",
  naya: "NayaPay",
  stripe: "Stripe Integration",
};

const PAGES = {
  boardroom: ["/console#boardroom", "the Boardroom"],
  board: ["/console#boardroom", "the Boardroom"],
  bank: ["/console#bank", "Banking"],
  banking: ["/console#bank", "Banking"],
  payment: ["/console#bank", "Banking"],
  treasury: ["/console#org", "the Treasury overview"],
  console: ["/console#org", "the Treasury overview"],
  overview: ["/console#org", "the Treasury overview"],
  map: ["/", "the agent map"],
  home: ["/", "the agent map"],
  agents: ["/", "the agent map"],
};

const ROLE_ALIASES = {
  ceo: "chief executive",
  cto: "chief technology",
  cfo: "chief financial",
  ciso: "chief information security",
  coo: "chief operating",
  cmo: "chief marketing",
  founder: "founder",
  owner: "owner",
};

const ROLE_DEPT = {
  cto: "software development",
  cfo: "finance",
  ciso: "cyber security",
  cmo: "marketing",
  coo: "operations",
};

const SUGGEST = [
  "Give me a status briefing",
  "What is the treasury balance?",
  "Who is the CTO?",
  "Deposit 250 via NayaPay",
  "Run a boardroom debate about the Stripe upgrade",
];

function tokens(text) {
  return (text || "").toLowerCase().match(TOKEN) || [];
}

function features(toks) {
  const filtered = toks.filter((t) => !STOP.has(t));
  const content = filtered.length ? filtered : toks;
  const feats = [...content];
  for (let i = 0; i < content.length - 1; i++) {
    feats.push(`${content[i]}_${content[i + 1]}`);
  }
  for (const t of content) {
    const w = `^${t}$`;
    for (let i = 0; i < w.length - 2; i++) {
      feats.push("c:" + w.slice(i, i + 3));
    }
  }
  return feats;
}

function similarity(a, b) {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return 1 - dp[a.length][b.length] / Math.max(a.length, b.length);
}

function closeMatch(word, candidates, cutoff = 0.8) {
  let best = null;
  let bestScore = cutoff;
  for (const cand of candidates) {
    const s = similarity(word, cand);
    if (s >= bestScore) {
      best = cand;
      bestScore = s;
    }
  }
  return best;
}

class IntentModel {
  constructor() {
    this.reset();
  }

  reset() {
    this.classDocs = new Map();
    this.featCounts = new Map();
    this.classTotals = new Map();
    this.vocab = new Set();
    this.words = new Set();
    this.totalDocs = 0;
  }

  train(examples) {
    this.reset();
    for (const [intent, text] of examples) {
      const toks = tokens(text);
      for (const t of toks) this.words.add(t);
      const feats = features(toks);
      this.classDocs.set(intent, (this.classDocs.get(intent) || 0) + 1);
      this.totalDocs += 1;
      let fc = this.featCounts.get(intent);
      if (!fc) {
        fc = new Map();
        this.featCounts.set(intent, fc);
      }
      for (const f of feats) {
        fc.set(f, (fc.get(f) || 0) + 1);
        this.vocab.add(f);
      }
    }
    for (const [intent, fc] of this.featCounts.entries()) {
      let total = 0;
      for (const v of fc.values()) total += v;
      this.classTotals.set(intent, total);
    }
  }

  correct(toks) {
    return toks.map((t) => {
      if (this.words.has(t) || /^\d+$/.test(t) || t.length < 4) return t;
      return closeMatch(t, this.words, 0.8) || t;
    });
  }

  predict(text) {
    const toks = this.correct(tokens(text));
    const feats = features(toks);
    if (!feats.length) return { ranked: [], toks };
    const V = this.vocab.size + 1;
    const scores = [];
    for (const [c, docCount] of this.classDocs.entries()) {
      let lp = Math.log(docCount / this.totalDocs);
      const denom = (this.classTotals.get(c) || 0) + V;
      const fc = this.featCounts.get(c);
      for (const f of feats) {
        lp += Math.log(((fc.get(f) || 0) + 1) / denom);
      }
      scores.push([c, lp]);
    }
    const maxScore = Math.max(...scores.map((s) => s[1]));
    const exps = scores.map(([c, s]) => [c, Math.exp(s - maxScore)]);
    const z = exps.reduce((sum, [, v]) => sum + v, 0);
    const ranked = exps.map(([c, v]) => [c, v / z]).sort((a, b) => b[1] - a[1]);
    return { ranked, toks };
  }
}

const MODEL = new IntentModel();
const SESSIONS = new Map();
const SESSION_TTL_MS = 3600_000;
const MAX_SESSIONS = 500;

function getSession(sid) {
  const now = Date.now();
  if (SESSIONS.size > MAX_SESSIONS) {
    for (const [k, v] of SESSIONS.entries()) {
      if (now - v.touched > SESSION_TTL_MS) SESSIONS.delete(k);
    }
  }
  let s = SESSIONS.get(sid);
  if (!s) {
    s = {
      turns: [],
      slots: {},
      pending: null,
      last_intent: null,
      last_action: null,
      touched: now,
    };
    SESSIONS.set(sid, s);
  }
  s.touched = now;
  return s;
}

export function trainModel() {
  const examples = [];
  for (const [intent, list] of Object.entries(CORPUS)) {
    for (const text of list) examples.push([intent, text]);
  }
  for (const ex of store.assistantExamples) {
    examples.push([ex.intent, ex.text]);
  }
  MODEL.train(examples);
  return examples.length;
}

export function teach(text, intent) {
  const clean = (text || "").trim();
  if (!Object.hasOwn(CORPUS, intent)) {
    throw new Error(`Unknown intent. Choose one of: ${Object.keys(CORPUS).sort().join(", ")}.`);
  }
  if (!clean || clean.length > 200) {
    throw new Error("Example text must be 1-200 characters.");
  }
  const existingIdx = store.assistantExamples.findIndex((e) => e.text === clean);
  const record = { intent, text: clean, created_at: new Date().toISOString() };
  if (existingIdx >= 0) store.assistantExamples[existingIdx] = record;
  else store.assistantExamples.push(record);
  persistStore();
  return trainModel();
}

export function resetSession(sid) {
  SESSIONS.delete(sid || "default");
}

function money(v) {
  return "$" + Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function norm(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ");
}

function extractAmount(text) {
  const re = /(?:\$|usd\s*)?\b(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|m|million)?\s*(?:\$|usd|dollars?|bucks)?/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    const valRaw = parseFloat(m[1].replace(/,/g, ""));
    if (!Number.isFinite(valRaw)) continue;
    const mult = (m[2] || "").toLowerCase();
    const factor = mult === "k" || mult === "thousand" ? 1000 : mult === "m" || mult === "million" ? 1_000_000 : 1;
    const val = valRaw * factor;
    const hasCur = /\$|usd|dollar|buck/i.test(m[0]);
    if (hasCur || mult || val >= 1) return Math.round(val * 100) / 100;
  }
  return null;
}

function extractGateway(text, toks) {
  const low = text.toLowerCase();
  const keys = Object.keys(GATEWAY_ALIASES).sort((a, b) => b.length - a.length);
  for (const k of keys) {
    if (low.includes(k)) return GATEWAY_ALIASES[k];
  }
  for (const t of toks) {
    const match = closeMatch(t, ["meezan", "nayapay", "stripe"], 0.75);
    if (match) return GATEWAY_ALIASES[match];
  }
  return null;
}

function extractProposal(text) {
  const trimmed = text.trim();
  const m =
    trimmed.match(/\b(?:about|regarding|on|for)\s+(?:the\s+)?(.{4,160})$/i) ||
    trimmed.match(/\b(?:proposal(?: to| for)?|debate|discuss)\s+(?:the\s+)?(.{4,160})$/i);
  if (m) {
    const p = m[1].trim().replace(/^[ .?!"']+|[ .?!"']+$/g, "");
    if (p && !["proposal", "it", "this", "that"].includes(p.toLowerCase())) return p;
  }
  return null;
}

function findAgent(text) {
  const words = new Set(norm(text).split(/\s+/).filter(Boolean));
  let best = null;
  let bestScore = 0;
  for (const a of store.agents) {
    const nameWords = norm(a.name).split(/\s+/).filter((w) => w.length > 2 && w !== "the" && w !== "head");
    let hit = 0;
    for (const w of nameWords) {
      if (words.has(w)) hit += 1;
      else {
        for (const x of words) {
          if (x.length > 3 && similarity(w, x) >= 0.85) {
            hit += 1;
            break;
          }
        }
      }
    }
    let score = hit * 2;
    const role = norm(a.role);
    for (const [abbr, full] of Object.entries(ROLE_ALIASES)) {
      if (words.has(abbr) && role.includes(full)) score += 3;
    }
    if (score > bestScore) {
      best = a;
      bestScore = score;
    }
  }
  return bestScore >= 2 ? best : null;
}

function findDepartment(text) {
  const low = norm(text);
  let best = null;
  let bestScore = 0;
  for (const d of store.departments) {
    const dw = norm(d.name).split(/\s+/).filter((w) => w.length > 2 && !["and", "the", "of"].includes(w));
    const hit = dw.filter((w) => low.includes(w) || (w.length > 5 && low.includes(w.slice(0, 5)))).length;
    if (hit > bestScore) {
      best = d.name;
      bestScore = hit;
    }
  }
  return bestScore > 0 ? best : null;
}

function replyStatus() {
  const acct = getPrimaryAccount();
  const { integrity_pass: ok, message } = getChainIntegrity();
  const nLed = store.ledgerEntries.length;
  const nBots = store.bots.length;
  const nAg = store.agents.length;
  const nMeet = store.boardMeetings.length;
  const parts = [
    `${nAg} directory agents and ${nBots} runtime bots are registered.`,
    `The ledger has ${nLed} entr${nLed === 1 ? "y" : "ies"} and its hash chain is ${ok ? "intact" : "BROKEN: " + message}.`,
    `The board has held ${nMeet} meeting${nMeet !== 1 ? "s" : ""}.`,
  ];
  if (acct) {
    parts.push(
      `Treasury holds ${money(acct.unallocated_cash)} unallocated in ${acct.mode} mode, kill switch ${acct.kill_switch_active ? "ACTIVE" : "off"}.`
    );
  }
  return { reply: parts.join(" "), data: { ledger_ok: ok } };
}

function replyBalance() {
  const acct = getPrimaryAccount();
  if (!acct) {
    return { reply: "No treasury account exists yet. Make a first deposit and I will create it.", data: {} };
  }
  const total = acct.unallocated_cash + acct.allocated_cash;
  if (total === 0) {
    return {
      reply: `The ${acct.name} is empty. You can fund it by saying, for example, deposit 500 via NayaPay.`,
      data: {},
    };
  }
  return {
    reply: `${acct.name} holds ${money(total)}: ${money(acct.unallocated_cash)} free and ${money(acct.allocated_cash)} allocated. Realised P and L is ${money(acct.realized_pnl_total)}.`,
    data: { balance: total },
  };
}

function replyLedger(n = 5) {
  const rows = store.ledgerEntries.slice(-n).reverse();
  if (!rows.length) {
    return { reply: "The ledger is empty. No transactions have been recorded yet.", data: {} };
  }
  const lines = rows.map((r) => {
    const meta = JSON.parse(r.metadata_json || "{}");
    const gw = meta.gateway || "internal";
    return `#${r.seq_no} ${r.entry_type.toLowerCase()} ${money(r.cash_delta)} via ${gw}`;
  });
  return {
    reply: `Latest ${rows.length} ledger entr${rows.length === 1 ? "y" : "ies"}: ${lines.join("; ")}.`,
    data: { rows },
  };
}

function replyLastMeeting() {
  const r = store.boardMeetings[store.boardMeetings.length - 1];
  if (!r) {
    return { reply: "The board has not met yet. Say 'run a boardroom debate about <topic>' and I will convene it.", data: {} };
  }
  const t = JSON.parse(r.transcript_json || "{}");
  const topic = t.proposal || r.symbol;
  return {
    reply: `Meeting ${r.id} on '${topic}' ended with directive ${r.directive} at ${Math.floor(r.confidence * 100)}% agreement.`,
    data: { meeting_id: r.id },
  };
}

function formatAgent(agent) {
  const boss = store.agents.find((a) => a.id === agent.reports_to);
  const reports = store.agents.filter((a) => a.reports_to === agent.id);
  let s = `${agent.name} is ${agent.role} in ${agent.dept}, tier ${agent.tier}.`;
  if (boss) s += ` Reports to ${boss.name}.`;
  if (reports.length) s += ` Leads ${reports.length} direct report${reports.length > 1 ? "s" : ""}.`;
  if (agent.skills?.technical != null) {
    s += ` Technical ${Math.round(agent.skills.technical * 100)}, communication ${Math.round(agent.skills.comms * 100)}, compliance ${Math.round(agent.skills.compliance * 100)}, efficiency ${Math.round(agent.efficiency * 100)}.`;
  }
  return s;
}

function formatDepartment(deptName) {
  const members = store.agents.filter((a) => a.dept === deptName);
  const head = members.find((a) => a.tier === "Executive" || a.tier === "Director") || members[0];
  let s = `${deptName} has ${members.length} agent${members.length !== 1 ? "s" : ""}.`;
  if (head) s += ` It is led by ${head.name}, ${head.role}.`;
  return s;
}

function pack(sess, text, intent, conf, reply, data, suggestions, action = null, entities = null, ranked = null) {
  if (intent !== "empty") {
    sess.turns.push({ user: text, assistant: reply, intent });
    if (sess.turns.length > 12) sess.turns.shift();
  }
  return {
    spoken_response: reply,
    reply,
    intent,
    confidence: Math.round(conf * 1000) / 1000,
    entities: entities || {},
    alternatives: (ranked || []).map(([c, p]) => ({ intent: c, p: Math.round(p * 1000) / 1000 })),
    suggestions: suggestions || [],
    action,
    data: data || {},
    awaiting_confirmation: Boolean(sess.pending),
  };
}

export function respond(rawText, sessionId = "default") {
  const text = String(rawText || "").trim().slice(0, 500);
  const sess = getSession(sessionId || "default");
  if (!text) {
    return pack(sess, text, "empty", 0.0, "I did not hear anything. Try asking for a status briefing.", {}, SUGGEST.slice(0, 3));
  }

  const { ranked, toks } = MODEL.predict(text);
  let [intent, conf] = ranked[0] || ["unknown", 0.0];
  const low = toks.join(" ");

  let amount = extractAmount(text);
  let gateway = extractGateway(text, toks);
  const pageKey = toks.find((w) => Object.hasOwn(PAGES, w));
  const page = pageKey ? PAGES[pageKey] : null;

  if (/\b(who are you|what are you|what is your name|introduce yourself|tell me about yourself|openjarvis)\b/i.test(text)) {
    intent = "who_are_you";
    conf = 1.0;
  }
  const hasDepositKeyword = /\b(deposit|pay|fund|transfer|top up)\b/i.test(text);
  if (hasDepositKeyword && amount && gateway && intent !== "confirm" && intent !== "cancel") {
    intent = "deposit";
    conf = Math.max(conf, 0.9);
  }
  if (page && /\b(open|go|take|navigate|switch|visit)\b/.test(low) && intent !== "debate") {
    intent = "navigate";
    conf = Math.max(conf, 0.85);
  }
  if (/\b(website|landing page|code|app|application|audit|security|research|build|create|design)\b/i.test(text) && !/\b(deposit|balance|ledger)\b/i.test(text)) {
    intent = "agency_task";
    conf = 1.0;
  }
  if (/\b(it|that|same)\b/.test(low) && /\b(make|change|instead|but|actually)\b/.test(low) && amount && sess.pending) {
    intent = "deposit";
    conf = 0.9;
  }
  if (intent === "integrity" && !/verif|integr|tamper|chain|audit|valid|intact/.test(low)) {
    intent = "ledger";
  }

  const entities = {};
  if (amount) entities.amount = amount;
  if (gateway) entities.gateway = gateway;

  const content = toks.filter((t) => !STOP.has(t));
  if (content.length && !content.some((t) => MODEL.words.has(t) || /^\d+$/.test(t)) && !(amount || gateway || page)) {
    if (!findAgent(text) && !findDepartment(text)) {
      intent = "unknown";
      conf = 0.0;
    }
  }

  if (sess.pending && (intent === "confirm" || intent === "cancel")) {
    const pend = sess.pending;
    sess.pending = null;
    if (intent === "cancel") {
      return pack(sess, text, "cancel", conf, "Cancelled. Nothing was recorded.", {}, SUGGEST.slice(0, 2));
    }
    try {
      const res = payments.createMockPaymentIntent(pend.amount, pend.gateway);
      sess.slots = { ...sess.slots, ...pend };
      sess.last_action = ["deposit", { ...pend }];
      return pack(
        sess,
        text,
        "deposit",
        conf,
        `Done. ${money(res.amount)} via ${res.gateway} recorded as ledger entry ${res.ledger_seq}, reference ${res.reference_id}. Fee ${money(res.fee)}, net credited ${money(res.net_credited)}.`,
        { payment: res },
        ["Show the ledger", "What is the balance?"]
      );
    } catch (e) {
      return pack(sess, text, "deposit", conf, `I could not process that: ${e.message}`, {}, []);
    }
  }

  if ((intent === "confirm" || intent === "cancel") && !sess.pending) {
    return pack(sess, text, intent, conf, "There is nothing waiting for confirmation right now.", {}, SUGGEST.slice(0, 3));
  }

  if (sess.pending && intent !== "deposit") {
    sess.pending = null;
  }

  let understood = conf >= 0.34;
  if (!understood && ["deposit", "balance", "ledger"].includes(sess.last_intent) && toks.length <= 4 && /\b(more|again|and|else)\b/.test(low)) {
    intent = sess.last_intent;
    understood = true;
  }
  if (!understood) {
    store.assistantLog.push({
      session_id: sessionId,
      text: text.slice(0, 300),
      intent,
      confidence: conf,
      understood: 0,
      created_at: new Date().toISOString(),
    });
    persistStore();
    return pack(
      sess,
      text,
      "unknown",
      conf,
      "I am not sure what you mean. I can brief you on status, balances, the ledger, agents and departments, process payments, or run board debates. Rephrase, or teach me with the teach endpoint.",
      { guesses: ranked.slice(0, 2).map(([c]) => c) },
      SUGGEST.slice(0, 4)
    );
  }

  let reply = "";
  let data = {};
  let sugg = [];
  let action = null;

  if (intent === "greeting") {
    const h = new Date().getHours();
    const part = h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
    reply = `Good ${part}. What would you like me to work on?`;
    sugg = SUGGEST.slice(0, 3);
  } else if (intent === "thanks") {
    reply = "Any time. Tell me what to do next.";
    sugg = SUGGEST.slice(0, 2);
  } else if (intent === "goodbye") {
    reply = "Understood. I will keep monitoring the ledger. Goodbye.";
  } else if (intent === "help") {
    reply =
      "I answer from live data. Ask for a status briefing, treasury balance, recent ledger entries or a ledger integrity check. Look up any of the agents or departments, rank agents by efficiency, review the last board meeting, or run a new debate. I can also take a payment, but I always ask you to confirm first.";
    sugg = SUGGEST;
  } else if (intent === "who_are_you") {
    reply = "I am Yawar, the Chief of Operations assistant. I read the firm's database directly, remember our conversation, and never move money without your confirmation.";
  } else if (intent === "status" || intent === "kill_switch") {
    const r = replyStatus();
    reply = r.reply;
    data = r.data;
    if (intent === "kill_switch") {
      const acct = getPrimaryAccount();
      reply = acct
        ? `Kill switch is ${acct.kill_switch_active ? "ACTIVE, trading is halted" : "off, trading is permitted"}.`
        : "No account exists yet, so no kill switch is configured.";
    }
    sugg = ["What is the balance?", "Verify the ledger"];
  } else if (intent === "balance") {
    ({ reply, data } = replyBalance());
    sugg = ["Show the ledger", "Deposit 500 via Meezan"];
  } else if (intent === "ledger") {
    ({ reply, data } = replyLedger());
    sugg = ["Verify the ledger", "What is the balance?"];
  } else if (intent === "integrity") {
    const { integrity_pass: ok, message } = getChainIntegrity();
    reply = (ok ? "Ledger verified. " : "WARNING. ") + message;
    data = { ledger_ok: ok };
  } else if (intent === "fees") {
    reply = amount
      ? `On ${money(amount)} the fee is ${money(amount * payments.FEE_RATE)} and the treasury receives ${money(amount * (1 - payments.FEE_RATE))}.`
      : `Every deposit carries a ${(payments.FEE_RATE * 100).toFixed(0)}% fee, deducted before the treasury is credited. A 1,000 dollar payment credits ${money(1000 * (1 - payments.FEE_RATE))}.`;
  } else if (intent === "gateways") {
    reply = "Supported channels are Meezan Bank, NayaPay and Stripe Integration. Say, for example, deposit 250 via NayaPay.";
  } else if (intent === "deposit") {
    let pend = { ...(sess.pending || {}) };
    if (!Object.keys(pend).length && sess.last_action && /\b(again|same|repeat)\b/.test(low)) {
      pend = { ...sess.last_action[1] };
    }
    amount = amount || pend.amount || sess.slots.amount;
    gateway = gateway || pend.gateway || sess.slots.gateway;
    if (!amount) {
      sess.slots.gateway = gateway || sess.slots.gateway;
      reply = "How much would you like to deposit?" + (gateway ? ` I will use ${gateway}.` : "");
      sugg = ["250", "1000"];
      sess.pending = null;
      sess.slots.awaiting = "amount";
    } else if (!gateway) {
      sess.slots.amount = amount;
      reply = `Which channel for ${money(amount)}: Meezan Bank, NayaPay or Stripe?`;
      sugg = ["Meezan", "NayaPay", "Stripe"];
    } else if (amount <= 0 || amount > payments.MAX_AMOUNT) {
      reply = `Amounts must be above zero and at most ${money(payments.MAX_AMOUNT)}.`;
    } else {
      sess.pending = { amount, gateway };
      const fee = amount * payments.FEE_RATE;
      reply = `I will deposit ${money(amount)} via ${gateway}. Fee ${money(fee)}, net ${money(amount - fee)}. Shall I go ahead?`;
      sugg = ["Yes", "Cancel"];
      action = "confirm";
    }
  } else if (intent === "debate") {
    const proposal = extractProposal(text) || sess.slots.proposal;
    if (!proposal) {
      reply = "What should the board debate? For example: run a boardroom debate about upgrading the payments layer.";
      sess.slots.awaiting = "proposal";
    } else {
      try {
        const res = boardroom.runBoardroomDebate(
          proposal,
          /payment|stripe|bank/i.test(proposal) ? "payments.py" : "general"
        );
        const t = res.tally;
        reply = `The board debated '${proposal}'. ${t.approve} approved, ${t.reject} rejected, ${t.abstain} abstained. Result: ${res.status}.`;
        data = { meeting: res };
        sess.slots.proposal = proposal;
        sugg = ["What did the board decide?", "Do it again"];
        action = "open_boardroom";
      } catch (e) {
        reply = e.message;
      }
    }
  } else if (intent === "last_meeting") {
    ({ reply, data } = replyLastMeeting());
  } else if (intent === "agent_count") {
    reply = `The directory has ${store.agents.length} agents across ${store.departments.length} departments, plus the runtime bots that execute work.`;
  } else if (intent === "agent_lookup" || intent === "department_info" || intent === "capabilities_agent") {
    const ag = findAgent(text);
    const dp = findDepartment(text);
    const roleKey = toks.find((k) => Object.hasOwn(ROLE_DEPT, k));
    if (intent === "capabilities_agent" && /top|best|most|highest/.test(low)) {
      const key = low.includes("compliance") ? "compliance" : low.includes("technical") ? "technical" : "efficiency";
      const rankedAgents = store.agents
        .map((a) => ({ name: a.name, score: key === "efficiency" ? a.efficiency : a.skills?.[key] }))
        .filter((x) => x.score != null)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);
      const label = { efficiency: "efficiency", compliance: "compliance score", technical: "technical score" }[key];
      reply = `Top ${label}: ${rankedAgents.map((a) => `${a.name} (${Math.round(a.score * 100)})`).join(", ")}.`;
    } else if (roleKey && !ag) {
      const dpt = findDepartment(ROLE_DEPT[roleKey]);
      const head = dpt ? store.agents.find((x) => x.dept === dpt && x.tier === "Director") : null;
      reply = `There is no agent titled ${roleKey.toUpperCase()} in the directory. ` + (head ? `The closest is ${head.name}, ${head.role} of ${dpt}.` : "");
      if (head) sess.slots.agent = head.name;
    } else if (ag && (intent !== "department_info" || !dp)) {
      sess.slots.agent = ag.name;
      reply = formatAgent(ag);
      if (ag.reports_to) sugg = [`Who does ${ag.name.split(/\s+/).pop()} report to?`];
    } else if (dp) {
      sess.slots.department = dp;
      reply = formatDepartment(dp);
    } else if (/\b(list|which|what|all)\b/.test(low) && intent === "department_info") {
      const shown = store.departments.slice(0, 12).map((d) => d.name).join(", ");
      reply = `There are ${store.departments.length} departments: ${shown}${store.departments.length > 12 ? ` and ${store.departments.length - 12} more.` : "."}`;
    } else if (sess.slots.agent && /\b(he|she|they|his|her|their|report|reports)\b/.test(low)) {
      const mem = store.agents.find((x) => x.name === sess.slots.agent);
      reply = mem ? formatAgent(mem) : "I lost track of who you mean. Name the agent again.";
    } else {
      reply = "I could not match that to an agent or department. Try a name like 'Who is Elena?' or a role like 'Who is the CTO?'.";
    }
  } else if (intent === "navigate") {
    if (page) {
      reply = `Opening ${page[1]}.`;
      action = "navigate";
      data = { url: page[0] };
    } else {
      reply = "Which page: the agent map, Treasury, Banking or the Boardroom?";
      sugg = ["Open Banking", "Open the Boardroom"];
    }
  } else if (intent === "agency_task") {
    reply = "CEO Elena here. I have briefed Director Michael of Software Development and Director Sarah of Cybersecurity. We are initiating the autonomous agency workflow to execute your objective.";
    action = "open_agency";
    data = { url: "/agency" };
    sugg = ["View Execution Stream", "Check Deliverables Vault"];
  } else if (intent === "repeat") {
    if (sess.last_action && sess.last_action[0] === "deposit") {
      return respond(`deposit ${sess.last_action[1].amount} via ${sess.last_action[1].gateway}`, sessionId);
    }
    reply = "There is nothing to repeat yet.";
  } else {
    reply = "I understood the topic but have no handler for it yet.";
  }

  sess.last_intent = intent;
  return pack(sess, text, intent, conf, reply, data, sugg, action, entities, ranked.slice(0, 3));
}

trainModel();
