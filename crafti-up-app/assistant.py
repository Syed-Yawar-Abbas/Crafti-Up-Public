"""Yawar, the Crafti-Up operations assistant.

Pipeline for every message:
  1. normalise + typo-correct against the model vocabulary (difflib),
  2. classify intent with a multinomial Naive Bayes trained at startup on a
     labelled corpus (word uni/bi-grams + character tri-grams), plus any
     examples taught through the API and stored in SQLite,
  3. extract entities (amount, gateway, agent, department, proposal),
  4. resolve follow-ups against per-session memory (slots, pending action),
  5. build a reply from live database facts. Money actions need confirmation.
Pure Python: no model download, trains in a few milliseconds.
"""
import math
import re
import sqlite3
import threading
import time
from collections import Counter, defaultdict, deque
from datetime import datetime, timezone
from difflib import get_close_matches

import firm_db

# ----------------------------------------------------------------- corpus
CORPUS = {
    "greeting": ["hello", "hi", "hey there", "good morning", "good evening", "hey yawar", "hi yawar how are you", "salam", "assalamualaikum", "what's up", "yo"],
    "thanks": ["thanks", "thank you", "thanks a lot", "great job", "perfect thank you", "awesome thanks", "cheers", "appreciate it"],
    "goodbye": ["bye", "goodbye", "see you later", "that is all", "talk to you later", "i am done for today"],
    "help": ["help", "what can you do", "what are your capabilities", "how do i use you", "show me commands", "what can i ask you", "guide me", "list your features"],
    "status": ["status", "system status", "how is the firm doing", "give me a briefing", "status report", "is everything running", "are all systems green", "check the system", "health check", "any problems", "brief me"],
    "balance": ["what is the balance", "how much cash do we have", "treasury balance", "show me the treasury", "how much money is in the account", "available funds", "what is our cash position", "how much capital", "show account balance"],
    "ledger": ["show the ledger", "recent transactions", "last transactions", "latest ledger entries", "what was the last payment", "show transaction history", "recent deposits", "list the ledger"],
    "integrity": ["verify the ledger", "is the ledger intact", "check hash chain", "audit the ledger integrity", "has the ledger been tampered", "verify cryptographic chain", "is the chain valid"],
    "deposit": ["deposit money", "make a payment", "pay 250 dollars via nayapay", "send funds through meezan", "add funds to the treasury", "process a payment", "transfer 500 usd", "top up the treasury", "deposit 100 with stripe", "i want to pay", "fund the account"],
    "fees": ["what are the fees", "how much is the fee", "payment fee rate", "what do you charge", "transaction fees", "how much commission"],
    "gateways": ["which payment channels are available", "what gateways do we support", "list payment methods", "can we pay with nayapay", "supported banks"],
    "debate": ["run a boardroom debate", "start a board meeting", "debate this proposal", "hold a meeting about the stripe upgrade", "let the directors vote", "convene the board", "boardroom session about security", "simulate a board discussion"],
    "last_meeting": ["what happened in the last meeting", "latest board decision", "show previous board meetings", "what did the board decide", "last boardroom result", "meeting history"],
    "agent_lookup": ["who is elena", "tell me about the cto", "what does the head of security do", "find agent yawar", "show me details of an agent", "who handles compliance", "who leads finance", "look up agent", "who is the ceo", "who reports to the cto"],
    "department_info": ["tell me about the finance department", "which departments exist", "list the departments", "how many agents in software development", "who works in cybersecurity", "show department structure", "what departments do we have"],
    "agent_count": ["how many agents do we have", "total number of agents", "count the bots", "how large is the organisation", "how many employees", "size of the team"],
    "navigate": ["open the boardroom page", "take me to banking", "go to the treasury", "show me the agent map", "go home", "open the console", "navigate to the bank page", "switch to the boardroom tab"],
    "kill_switch": ["is the kill switch on", "kill switch status", "has trading been halted", "is trading enabled", "risk limits status", "drawdown protection"],
    "capabilities_agent": ["what skills does the cto have", "which mcp tools are assigned", "show skills for an agent", "who is the most efficient agent", "top performing agents", "best agent by efficiency", "highest compliance score"],
    "repeat": ["do it again", "repeat that", "same again", "say that again", "run it once more", "one more time"],
    "confirm": ["yes", "yes please", "confirm", "go ahead", "do it", "proceed", "sure", "approved", "yep", "okay do it"],
    "cancel": ["no", "cancel", "cancel that", "stop", "never mind", "abort", "don't do it", "forget it", "nope"],
    "who_are_you": ["who are you", "what is your name", "what are you", "are you a bot", "introduce yourself", "tell me about yourself"],
}

STOP = set("the a an is are was were to of in on for me my us our please can you could would do does did it this that and or with about at by be i we show tell give".split())
TOKEN = re.compile(r"[a-z0-9']+")

GATEWAYS = {"meezan": "Meezan Bank", "meezan bank": "Meezan Bank", "nayapay": "NayaPay", "naya pay": "NayaPay", "naya": "NayaPay", "stripe": "Stripe Integration"}
PAGES = {
    "boardroom": ("/console#boardroom", "the Boardroom"),
    "board": ("/console#boardroom", "the Boardroom"),
    "bank": ("/console#bank", "Banking"),
    "banking": ("/console#bank", "Banking"),
    "payment": ("/console#bank", "Banking"),
    "treasury": ("/console#org", "the Treasury overview"),
    "console": ("/console#org", "the Treasury overview"),
    "overview": ("/console#org", "the Treasury overview"),
    "map": ("/", "the agent map"),
    "home": ("/", "the agent map"),
    "agents": ("/", "the agent map"),
}


def _tokens(text):
    return TOKEN.findall(text.lower())


def _features(tokens):
    content = [t for t in tokens if t not in STOP] or tokens
    feats = list(content)
    feats += [f"{a}_{b}" for a, b in zip(content, content[1:])]
    for t in content:
        w = f"^{t}$"
        feats += ["c:" + w[i:i + 3] for i in range(len(w) - 2)]
    return feats


class IntentModel:
    """Multinomial Naive Bayes with Laplace smoothing."""

    def __init__(self):
        self.reset()

    def reset(self):
        self.class_docs = Counter()
        self.feat_counts = defaultdict(Counter)
        self.vocab = set()
        self.words = set()
        self.total_docs = 0

    def train(self, examples):
        self.reset()
        for intent, text in examples:
            toks = _tokens(text)
            self.words.update(toks)
            feats = _features(toks)
            self.class_docs[intent] += 1
            self.total_docs += 1
            self.feat_counts[intent].update(feats)
            self.vocab.update(feats)
        self.class_totals = {c: sum(v.values()) for c, v in self.feat_counts.items()}

    def correct(self, tokens):
        out = []
        for t in tokens:
            if t in self.words or t.isdigit() or len(t) < 4:
                out.append(t)
            else:
                m = get_close_matches(t, self.words, n=1, cutoff=0.8)
                out.append(m[0] if m else t)
        return out

    def predict(self, text):
        toks = self.correct(_tokens(text))
        feats = _features(toks)
        if not feats:
            return [], toks
        V = len(self.vocab) + 1
        scores = {}
        for c in self.class_docs:
            lp = math.log(self.class_docs[c] / self.total_docs)
            denom = self.class_totals[c] + V
            fc = self.feat_counts[c]
            for f in feats:
                lp += math.log((fc.get(f, 0) + 1) / denom)
            scores[c] = lp
        m = max(scores.values())
        exp = {c: math.exp(s - m) for c, s in scores.items()}
        z = sum(exp.values())
        ranked = sorted(((c, v / z) for c, v in exp.items()), key=lambda x: -x[1])
        return ranked, toks


# ----------------------------------------------------------------- state
MODEL = IntentModel()
_lock = threading.Lock()
SESSIONS = {}
SESSION_TTL = 3600
MAX_SESSIONS = 500


class Session:
    def __init__(self):
        self.turns = deque(maxlen=12)
        self.slots = {}
        self.pending = None
        self.last_intent = None
        self.last_action = None
        self.touched = time.time()


def _session(sid):
    with _lock:
        now = time.time()
        if len(SESSIONS) > MAX_SESSIONS:
            for k in [k for k, v in SESSIONS.items() if now - v.touched > SESSION_TTL]:
                SESSIONS.pop(k, None)
        s = SESSIONS.setdefault(sid, Session())
        s.touched = now
        return s


def _ensure_tables(conn):
    conn.execute("""CREATE TABLE IF NOT EXISTS assistant_examples (
        id INTEGER PRIMARY KEY AUTOINCREMENT, intent TEXT NOT NULL, text TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS assistant_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, text TEXT NOT NULL, intent TEXT,
        confidence REAL, understood INTEGER NOT NULL, created_at TEXT NOT NULL)""")


def train_model():
    """(Re)train from the built-in corpus plus taught examples stored in SQLite."""
    examples = [(i, t) for i, ts in CORPUS.items() for t in ts]
    try:
        conn = sqlite3.connect(firm_db.DB_PATH)
        try:
            _ensure_tables(conn)
            conn.commit()
            examples += [(r[0], r[1]) for r in conn.execute("SELECT intent, text FROM assistant_examples")]
        finally:
            conn.close()
    except sqlite3.Error:
        pass
    MODEL.train(examples)
    return len(examples)


def teach(text, intent):
    text = (text or "").strip()
    if intent not in CORPUS:
        raise ValueError(f"Unknown intent. Choose one of: {', '.join(sorted(CORPUS))}.")
    if not text or len(text) > 200:
        raise ValueError("Example text must be 1-200 characters.")
    with firm_db.write_lock:
        conn = sqlite3.connect(firm_db.DB_PATH)
        try:
            _ensure_tables(conn)
            conn.execute("INSERT OR REPLACE INTO assistant_examples (intent, text, created_at) VALUES (?, ?, ?)",
                         (intent, text, datetime.now(timezone.utc).isoformat()))
            conn.commit()
        finally:
            conn.close()
    return train_model()


def _log(sid, text, intent, conf, understood):
    try:
        with firm_db.write_lock:
            conn = sqlite3.connect(firm_db.DB_PATH)
            try:
                _ensure_tables(conn)
                conn.execute("INSERT INTO assistant_log (session_id, text, intent, confidence, understood, created_at) VALUES (?,?,?,?,?,?)",
                             (sid, text[:300], intent, conf, int(understood), datetime.now(timezone.utc).isoformat()))
                conn.commit()
            finally:
                conn.close()
    except sqlite3.Error:
        pass


# ----------------------------------------------------------------- entities
AMOUNT = re.compile(r"(?:\$|usd\s*)?\b(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|m|million)?\s*(?:\$|usd|dollars?|bucks)?", re.I)


def extract_amount(text):
    for m in AMOUNT.finditer(text):
        raw = m.group(1).replace(",", "")
        try:
            val = float(raw)
        except ValueError:
            continue
        mult = (m.group(2) or "").lower()
        val *= 1000 if mult in ("k", "thousand") else 1_000_000 if mult in ("m", "million") else 1
        has_cur = "$" in m.group(0) or re.search(r"usd|dollar|buck", m.group(0), re.I)
        if has_cur or mult or val >= 1:
            return round(val, 2)
    return None


def extract_gateway(text, tokens):
    low = text.lower()
    for k in sorted(GATEWAYS, key=len, reverse=True):
        if k in low:
            return GATEWAYS[k]
    for t in tokens:
        m = get_close_matches(t, ["meezan", "nayapay", "stripe"], n=1, cutoff=0.75)
        if m:
            return GATEWAYS[m[0]]
    return None


def _norm(s):
    return re.sub(r"[^a-z0-9 ]", " ", s.lower())


def _load_org():
    conn = firm_db.get_read_connection()
    try:
        agents = [dict(r) for r in conn.execute(
            """SELECT a.id, a.name, a.role, a.tier, a.efficiency, a.reports_to, d.name AS dept,
                      s.technical, s.comms, s.compliance
               FROM org_agents a JOIN org_departments d ON d.id = a.department_id
               LEFT JOIN org_agent_skills s ON s.agent_id = a.id ORDER BY a.id""")]
        depts = [r["name"] for r in conn.execute("SELECT name FROM org_departments ORDER BY id")]
        return agents, depts
    finally:
        conn.close()


ROLE_ALIASES = {"ceo": "chief executive", "cto": "chief technology", "cfo": "chief financial", "ciso": "chief information security",
                "coo": "chief operating", "cmo": "chief marketing", "founder": "founder", "owner": "owner"}


ROLE_DEPT = {"cto": "software development", "cfo": "finance", "ciso": "cyber security", "cmo": "marketing", "coo": "operations"}


def find_agent(text, agents):
    low = _norm(text)
    words = set(low.split())
    best, best_score = None, 0
    for a in agents:
        name_words = [w for w in _norm(a["name"]).split() if len(w) > 2 and w not in ("the", "head")]
        hit = sum(w in words or any(get_close_matches(w, [x], cutoff=0.85) for x in words if len(x) > 3) for w in name_words)
        score = hit * 2
        role = _norm(a["role"])
        for abbr, full in ROLE_ALIASES.items():
            if abbr in words and full in role:
                score += 3
        if score > best_score:
            best, best_score = a, score
    return best if best_score >= 2 else None


def find_department(text, depts):
    low = _norm(text)
    best, bs = None, 0
    for d in depts:
        dw = [w for w in _norm(d).split() if w not in ("and", "the", "of") and len(w) > 2]
        hit = sum(1 for w in dw if w in low or (len(w) > 5 and w[:5] in low))
        if hit > bs:
            best, bs = d, hit
    return best if bs else None


def extract_proposal(text):
    m = (re.search(r"\b(?:about|regarding|on|for)\s+(?:the\s+)?(.{4,160})$", text.strip(), re.I)
         or re.search(r"\b(?:proposal(?: to| for)?|debate|discuss)\s+(?:the\s+)?(.{4,160})$", text.strip(), re.I))
    if m:
        p = m.group(1).strip(" .?!\"'")
        if p and p.lower() not in ("proposal", "it", "this", "that"):
            return p
    return None


# ----------------------------------------------------------------- replies
def money(v):
    return f"${v:,.2f}"


def _account():
    conn = firm_db.get_read_connection()
    try:
        r = conn.execute("SELECT * FROM accounts ORDER BY id LIMIT 1").fetchone()
        return dict(r) if r else None
    finally:
        conn.close()


def r_status():
    acct = _account()
    ok, msg = firm_db.get_chain_integrity()
    conn = firm_db.get_read_connection()
    try:
        n_led = conn.execute("SELECT COUNT(*) FROM ledger_entries").fetchone()[0]
        n_bots = conn.execute("SELECT COUNT(*) FROM bots").fetchone()[0]
        n_ag = conn.execute("SELECT COUNT(*) FROM org_agents").fetchone()[0]
        n_meet = conn.execute("SELECT COUNT(*) FROM board_meetings").fetchone()[0]
    finally:
        conn.close()
    parts = [f"{n_ag} directory agents and {n_bots} runtime bots are registered.",
             f"The ledger has {n_led} entr{'y' if n_led == 1 else 'ies'} and its hash chain is {'intact' if ok else 'BROKEN: ' + msg}.",
             f"The board has held {n_meet} meeting{'s' if n_meet != 1 else ''}."]
    if acct:
        parts.append(f"Treasury holds {money(acct['unallocated_cash'])} unallocated in {acct['mode']} mode, kill switch {'ACTIVE' if acct['kill_switch_active'] else 'off'}.")
    return " ".join(parts), {"ledger_ok": ok}


def r_balance():
    acct = _account()
    if not acct:
        return "No treasury account exists yet. Make a first deposit and I will create it.", {}
    total = acct["unallocated_cash"] + acct["allocated_cash"]
    if total == 0:
        return f"The {acct['name']} is empty. You can fund it by saying, for example, deposit 500 via NayaPay.", {}
    return (f"{acct['name']} holds {money(total)}: {money(acct['unallocated_cash'])} free and {money(acct['allocated_cash'])} allocated. "
            f"Realised P and L is {money(acct['realized_pnl_total'])}."), {"balance": total}


def r_ledger(n=5):
    conn = firm_db.get_read_connection()
    try:
        rows = conn.execute("SELECT seq_no, entry_type, cash_delta, fee_amount, metadata_json, created_at FROM ledger_entries ORDER BY seq_no DESC LIMIT ?", (n,)).fetchall()
    finally:
        conn.close()
    if not rows:
        return "The ledger is empty. No transactions have been recorded yet.", {}
    import json
    lines = []
    for r in rows:
        gw = json.loads(r["metadata_json"] or "{}").get("gateway", "internal")
        lines.append(f"#{r['seq_no']} {r['entry_type'].lower()} {money(r['cash_delta'])} via {gw}")
    return f"Latest {len(rows)} ledger entr{'y' if len(rows)==1 else 'ies'}: " + "; ".join(lines) + ".", {"rows": [dict(r) for r in rows]}


def r_last_meeting():
    import json
    conn = firm_db.get_read_connection()
    try:
        r = conn.execute("SELECT id, symbol, directive, confidence, transcript_json, created_at FROM board_meetings ORDER BY id DESC LIMIT 1").fetchone()
    finally:
        conn.close()
    if not r:
        return "The board has not met yet. Say 'run a boardroom debate about <topic>' and I will convene it.", {}
    t = json.loads(r["transcript_json"])
    topic = t.get("proposal") if isinstance(t, dict) else r["symbol"]
    return f"Meeting {r['id']} on '{topic}' ended with directive {r['directive']} at {int(r['confidence'] * 100)}% agreement.", {"meeting_id": r["id"]}


def r_agent(agent, agents):
    boss = next((a for a in agents if a["id"] == agent["reports_to"]), None)
    reports = [a for a in agents if a["reports_to"] == agent["id"]]
    s = f"{agent['name']} is {agent['role']} in {agent['dept']}, tier {agent['tier']}."
    if boss:
        s += f" Reports to {boss['name']}."
    if reports:
        s += f" Leads {len(reports)} direct report{'s' if len(reports) > 1 else ''}."
    if agent.get("technical") is not None:
        s += f" Technical {round(agent['technical'] * 100)}, communication {round(agent['comms'] * 100)}, compliance {round(agent['compliance'] * 100)}, efficiency {round(agent['efficiency'] * 100)}."
    return s


def r_department(dept, agents):
    members = [a for a in agents if a["dept"] == dept]
    head = next((a for a in members if a["tier"] in ("Executive", "Director")), members[0] if members else None)
    s = f"{dept} has {len(members)} agent{'s' if len(members) != 1 else ''}."
    if head:
        s += f" It is led by {head['name']}, {head['role']}."
    return s


def r_top(agents, key):
    ranked = sorted([a for a in agents if a.get(key) is not None], key=lambda a: -a[key])[:3]
    label = {"efficiency": "efficiency", "compliance": "compliance score", "technical": "technical score"}[key]
    return f"Top {label}: " + ", ".join(f"{a['name']} ({round(a[key] * 100)})" for a in ranked) + ".", {}


SUGGEST = ["Give me a status briefing", "What is the treasury balance?", "Who is the CTO?", "Deposit 250 via NayaPay", "Run a boardroom debate about the Stripe upgrade"]


def _ctx_words(tokens):
    return set(tokens)


def respond(text, session_id="default"):
    """Main entry. Returns a dict with spoken_response (kept for old clients) and metadata."""
    text = (text or "").strip()[:500]
    sess = _session(session_id or "default")
    if not text:
        return _pack(sess, text, "empty", 0.0, "I did not hear anything. Try asking for a status briefing.", {}, SUGGEST[:3])

    ranked, toks = MODEL.predict(text)
    intent, conf = (ranked[0] if ranked else ("unknown", 0.0))
    low = " ".join(toks)
    agents, depts = (None, None)

    def org():
        nonlocal agents, depts
        if agents is None:
            agents, depts = _load_org()
        return agents, depts

    # --- entities
    amount = extract_amount(text)
    gateway = extract_gateway(text, toks)
    page = next((PAGES[w] for w in toks if w in PAGES), None)
    # rule overrides where hard evidence beats the statistical guess
    if amount and gateway and intent not in ("confirm", "cancel"):
        intent, conf = "deposit", max(conf, 0.9)
    if page and re.search(r"\b(open|go|take|navigate|switch|visit)\b", low) and intent != "debate":
        intent, conf = "navigate", max(conf, 0.85)
    if re.search(r"\b(it|that|same)\b", low) and re.search(r"\b(make|change|instead|but|actually)\b", low) and amount and sess.pending:
        intent, conf = "deposit", 0.9

    if intent == "integrity" and not re.search(r"verif|integr|tamper|chain|audit|valid|intact", low):
        intent = "ledger"
    entities = {k: v for k, v in (("amount", amount), ("gateway", gateway)) if v}

    content = [t for t in toks if t not in STOP]
    if content and not any(t in MODEL.words or t.isdigit() for t in content) and not (amount or gateway or page):
        a_, d_ = org()
        if not (find_agent(text, a_) or find_department(text, d_)):
            intent, conf = "unknown", 0.0  # every content word is unknown to the model

    # --- pending confirmation flow
    if sess.pending and intent in ("confirm", "cancel"):
        pend, sess.pending = sess.pending, None
        if intent == "cancel":
            return _pack(sess, text, "cancel", conf, "Cancelled. Nothing was recorded.", {}, SUGGEST[:2])
        import payments
        try:
            res = payments.create_mock_payment_intent(pend["amount"], pend["gateway"])
        except ValueError as e:
            return _pack(sess, text, "deposit", conf, f"I could not process that: {e}", {}, [])
        sess.slots.update(pend)
        sess.last_action = ("deposit", dict(pend))
        return _pack(sess, text, "deposit", conf,
                     f"Done. {money(res['amount'])} via {res['gateway']} recorded as ledger entry {res['ledger_seq']}, reference {res['reference_id']}. "
                     f"Fee {money(res['fee'])}, net credited {money(res['net_credited'])}.", {"payment": res}, ["Show the ledger", "What is the balance?"])
    if intent in ("confirm", "cancel") and not sess.pending:
        return _pack(sess, text, intent, conf, "There is nothing waiting for confirmation right now.", {}, SUGGEST[:3])

    # new request supersedes a stale pending action
    if sess.pending and intent != "deposit":
        sess.pending = None

    # --- low confidence: try memory-based follow-up, else clarify
    understood = conf >= 0.34
    if not understood:
        # short follow-up about the previous topic, e.g. "and the fees?" handled by model; here fall back to context
        if sess.last_intent in ("deposit", "balance", "ledger") and len(toks) <= 4 and re.search(r"\b(more|again|and|else)\b", low):
            intent, understood = sess.last_intent, True
    if not understood:
        guess = [c for c, p in ranked[:2]]
        _log(session_id, text, intent, conf, False)
        return _pack(sess, text, "unknown", conf,
                     "I am not sure what you mean. I can brief you on status, balances, the ledger, agents and departments, process payments, or run board debates. "
                     "Rephrase, or teach me with the teach endpoint.", {"guesses": guess}, SUGGEST[:4], log=False)

    # --- handlers
    reply, data, sugg, action = "", {}, [], None
    if intent == "greeting":
        h = datetime.now().hour
        part = "morning" if h < 12 else "afternoon" if h < 18 else "evening"
        reply = f"Good {part}, Chairman. Yawar here. " + ("Welcome back, we were discussing " + sess.last_intent.replace("_", " ") + ". " if sess.last_intent not in (None, "greeting") else "") + "What should I look into?"
        sugg = SUGGEST[:3]
    elif intent == "thanks":
        reply, sugg = "Any time. Tell me what to do next.", SUGGEST[:2]
    elif intent == "goodbye":
        reply = "Understood. I will keep monitoring the ledger. Goodbye, Chairman."
    elif intent == "help":
        reply = ("I answer from live data. Ask for a status briefing, treasury balance, recent ledger entries or a ledger integrity check. "
                 "Look up any of the agents or departments, rank agents by efficiency, review the last board meeting, or run a new debate. "
                 "I can also take a payment, but I always ask you to confirm first.")
        sugg = SUGGEST
    elif intent == "who_are_you":
        reply = "I am Yawar, the Chief of Operations assistant. I read the firm's database directly, remember our conversation, and never move money without your confirmation."
    elif intent in ("status", "kill_switch"):
        reply, data = r_status()
        if intent == "kill_switch":
            acct = _account()
            reply = f"Kill switch is {'ACTIVE, trading is halted' if acct and acct['kill_switch_active'] else 'off, trading is permitted'}." if acct else "No account exists yet, so no kill switch is configured."
        sugg = ["What is the balance?", "Verify the ledger"]
    elif intent == "balance":
        reply, data = r_balance()
        sugg = ["Show the ledger", "Deposit 500 via Meezan"]
    elif intent == "ledger":
        reply, data = r_ledger()
        sugg = ["Verify the ledger", "What is the balance?"]
    elif intent == "integrity":
        ok, msg = firm_db.get_chain_integrity()
        reply = ("Ledger verified. " if ok else "WARNING. ") + msg
        data = {"ledger_ok": ok}
    elif intent == "fees":
        import payments
        reply = f"Every deposit carries a {payments.FEE_RATE * 100:.0f}% fee, deducted before the treasury is credited. A 1,000 dollar payment credits {money(1000 * (1 - payments.FEE_RATE))}."
        if amount:
            reply = f"On {money(amount)} the fee is {money(amount * payments.FEE_RATE)} and the treasury receives {money(amount * (1 - payments.FEE_RATE))}."
    elif intent == "gateways":
        reply = "Supported channels are Meezan Bank, NayaPay and Stripe Integration. Say, for example, deposit 250 via NayaPay."
    elif intent == "deposit":
        pend = dict(sess.pending or {})
        if not pend and sess.last_action and re.search(r"\b(again|same|repeat)\b", low):
            pend = dict(sess.last_action[1])
        amount = amount or pend.get("amount") or sess.slots.get("amount")
        gateway = gateway or pend.get("gateway") or sess.slots.get("gateway")
        if not amount:
            sess.slots["gateway"] = gateway or sess.slots.get("gateway")
            reply = "How much would you like to deposit?" + (f" I will use {gateway}." if gateway else "")
            sugg = ["250", "1000"]
            sess.pending = None
            sess.slots["awaiting"] = "amount"
        elif not gateway:
            sess.slots["amount"] = amount
            reply = f"Which channel for {money(amount)}: Meezan Bank, NayaPay or Stripe?"
            sugg = ["Meezan", "NayaPay", "Stripe"]
        else:
            import payments
            if amount <= 0 or amount > payments.MAX_AMOUNT:
                reply = f"Amounts must be above zero and at most {money(payments.MAX_AMOUNT)}."
            else:
                sess.pending = {"amount": amount, "gateway": gateway}
                fee = amount * payments.FEE_RATE
                reply = (f"I will deposit {money(amount)} via {gateway}. Fee {money(fee)}, net {money(amount - fee)}. Shall I go ahead?")
                sugg, action = ["Yes", "Cancel"], "confirm"
    elif intent == "debate":
        import boardroom
        proposal = extract_proposal(text) or sess.slots.get("proposal")
        if not proposal:
            reply = "What should the board debate? For example: run a boardroom debate about upgrading the payments layer."
            sess.slots["awaiting"] = "proposal"
        else:
            try:
                res = boardroom.run_boardroom_debate(proposal, "payments.py" if re.search(r"payment|stripe|bank", proposal, re.I) else "general")
                tally = boardroom.summarize_review_result(res)
                reply = (
                    f"The board reviewed '{proposal}'. "
                    f"{tally['passed']} reviewers passed, "
                    f"{tally['blocked']} blocked, "
                    f"{tally['abstained']} abstained. "
                    f"Result: {res['status']} ({res.get('review_mode', 'unspecified review')})."
                )
                data = {"meeting": res}
                sess.slots["proposal"] = proposal
                sugg, action = ["What did the board decide?", "Do it again"], "open_boardroom"
            except ValueError as e:
                reply = str(e)
    elif intent == "last_meeting":
        reply, data = r_last_meeting()
    elif intent == "agent_count":
        a, d = org()
        reply = f"The directory has {len(a)} agents across {len(d)} departments, plus the runtime bots that execute work."
    elif intent in ("agent_lookup", "department_info", "capabilities_agent"):
        a, d = org()
        ag = find_agent(text, a)
        dp = find_department(text, d)
        if intent == "capabilities_agent" and re.search(r"top|best|most|highest", low):
            key = "compliance" if "compliance" in low else "technical" if "technical" in low else "efficiency"
            reply, data = r_top(a, key)
        elif (role_dept := next((v for k, v in ROLE_DEPT.items() if k in toks), None)) and not ag:
            dpt = find_department(role_dept, d)
            head = next((x for x in a if x["dept"] == dpt and x["tier"] == "Director"), None) if dpt else None
            reply = (f"There is no agent titled {next(k for k in ROLE_DEPT if k in toks).upper()} in the directory. "
                     + (f"The closest is {head['name']}, {head['role']} of {dpt}." if head else ""))
            if head:
                sess.slots["agent"] = head["name"]
        elif ag and (intent != "department_info" or not dp):
            sess.slots["agent"] = ag["name"]
            reply = r_agent(ag, a)
            sugg = [f"Who does {ag['name'].split()[-1]} report to?"] if ag["reports_to"] else []
        elif dp:
            sess.slots["department"] = dp
            reply = r_department(dp, a)
        elif re.search(r"\b(list|which|what|all)\b", low) and intent == "department_info":
            reply = f"There are {len(d)} departments: " + ", ".join(d[:12]) + (f" and {len(d) - 12} more." if len(d) > 12 else ".")
        elif sess.slots.get("agent") and re.search(r"\b(he|she|they|his|her|their|report|reports)\b", low):
            ag = next((x for x in a if x["name"] == sess.slots["agent"]), None)
            reply = r_agent(ag, a) if ag else "I lost track of who you mean. Name the agent again."
        else:
            reply = "I could not match that to an agent or department. Try a name like 'Who is Elena?' or a role like 'Who is the CTO?'."
    elif intent == "navigate":
        if page:
            reply, action = f"Opening {page[1]}.", "navigate"
            data = {"url": page[0]}
        else:
            reply = "Which page: the agent map, Treasury, Banking or the Boardroom?"
            sugg = ["Open Banking", "Open the Boardroom"]
    elif intent == "repeat":
        if sess.last_action and sess.last_action[0] == "deposit":
            return respond(f"deposit {sess.last_action[1]['amount']} via {sess.last_action[1]['gateway']}", session_id)
        reply = "There is nothing to repeat yet."
    else:
        reply = "I understood the topic but have no handler for it yet."

    sess.last_intent = intent
    return _pack(sess, text, intent, conf, reply, data, sugg, action=action, entities=entities, ranked=ranked[:3])


def _pack(sess, text, intent, conf, reply, data, suggestions, action=None, entities=None, ranked=None, log=True):
    if intent not in ("empty",):
        sess.turns.append({"user": text, "assistant": reply, "intent": intent})
    out = {
        "spoken_response": reply,
        "reply": reply,
        "intent": intent,
        "confidence": round(float(conf), 3),
        "entities": entities or {},
        "alternatives": [{"intent": c, "p": round(p, 3)} for c, p in (ranked or [])],
        "suggestions": suggestions or [],
        "action": action,
        "data": data or {},
        "awaiting_confirmation": bool(sess.pending),
    }
    return out


def reset_session(sid):
    with _lock:
        SESSIONS.pop(sid, None)
