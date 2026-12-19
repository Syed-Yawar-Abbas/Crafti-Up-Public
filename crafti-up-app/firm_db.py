import os
import sqlite3
import hashlib
import json
import threading
from datetime import datetime

DB_PATH = os.environ.get(
    "CRAFTI_DB_PATH",
    "/content/crafti_up_firm.db"
    if os.path.isdir("/content")
    else os.path.join(os.path.dirname(__file__), "crafti_up_firm.db"),
)
write_lock = threading.Lock()

# Full schema definition
SQL_SCHEMA = """
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
PRAGMA foreign_keys = ON;
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    mode TEXT NOT NULL DEFAULT 'DRY_RUN' CHECK (mode IN ('DRY_RUN', 'PAPER', 'LIVE')),
    currency TEXT NOT NULL DEFAULT 'USDT',
    unallocated_cash REAL NOT NULL DEFAULT 0.0 CHECK (unallocated_cash >= 0.0),
    allocated_cash REAL NOT NULL DEFAULT 0.0 CHECK (allocated_cash >= 0.0),
    realized_pnl_total REAL NOT NULL DEFAULT 0.0,
    daily_loss_limit_pct REAL NOT NULL DEFAULT 0.03 CHECK (daily_loss_limit_pct > 0.0 AND daily_loss_limit_pct <= 0.20),
    kill_switch_active INTEGER NOT NULL DEFAULT 0 CHECK (kill_switch_active IN (0, 1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_key TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    department TEXT NOT NULL CHECK (department IN (
        'BOARDROOM', 'BBA_OPS', 'FINANCE', 'RESEARCH_RD',
        'TRADING', 'UI_UX', 'SOFTWARE_DEV', 'CYBERSEC'
    )),
    hierarchy_level TEXT NOT NULL CHECK (hierarchy_level IN (
        'MANAGER', 'TEAM_LEAD', 'ASST_TEAM_LEAD', 'ASST_EMPLOYEE', 'TRAINEE'
    )),
    parent_bot_id INTEGER REFERENCES bots(id) ON DELETE SET NULL,
    role_title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN (
        'ACTIVE', 'PAUSED', 'COOLDOWN', 'SHADOW', 'ERROR'
    )),
    dry_run INTEGER NOT NULL DEFAULT 1 CHECK (dry_run IN (0, 1)),
    allocated_capital REAL NOT NULL DEFAULT 0.0 CHECK (allocated_capital >= 0.0),
    max_risk_per_trade REAL NOT NULL DEFAULT 0.01 CHECK (max_risk_per_trade > 0.0 AND max_risk_per_trade <= 0.05),
    trainee_score REAL NOT NULL DEFAULT 0.0 CHECK (trainee_score >= 0.0 AND trainee_score <= 1.0),
    config_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS org_departments (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS org_agents (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    department_id INTEGER NOT NULL REFERENCES org_departments(id) ON DELETE RESTRICT,
    role TEXT NOT NULL,
    tier TEXT NOT NULL CHECK (tier IN ('Executive', 'Director', 'Lead', 'Mid')),
    reports_to INTEGER REFERENCES org_agents(id) ON DELETE SET NULL,
    efficiency REAL CHECK (efficiency IS NULL OR (efficiency >= 0.0 AND efficiency <= 1.0)),
    status TEXT NOT NULL DEFAULT 'registered',
    voice_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS org_agent_skills (
    agent_id INTEGER PRIMARY KEY REFERENCES org_agents(id) ON DELETE CASCADE,
    technical REAL CHECK (technical IS NULL OR (technical >= 0.0 AND technical <= 1.0)),
    comms REAL CHECK (comms IS NULL OR (comms >= 0.0 AND comms <= 1.0)),
    compliance REAL CHECK (compliance IS NULL OR (compliance >= 0.0 AND compliance <= 1.0)),
    tags_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS org_agent_mcp_tools (
    agent_id INTEGER NOT NULL REFERENCES org_agents(id) ON DELETE CASCADE,
    tool_name TEXT NOT NULL,
    PRIMARY KEY (agent_id, tool_name)
);

CREATE TABLE IF NOT EXISTS org_agent_department_links (
    agent_id INTEGER NOT NULL REFERENCES org_agents(id) ON DELETE CASCADE,
    department_id INTEGER NOT NULL REFERENCES org_departments(id) ON DELETE CASCADE,
    PRIMARY KEY (agent_id, department_id)
);

CREATE TABLE IF NOT EXISTS org_agent_pipelines (
    agent_id INTEGER NOT NULL REFERENCES org_agents(id) ON DELETE CASCADE,
    pipeline TEXT NOT NULL,
    PRIMARY KEY (agent_id, pipeline)
);

CREATE TABLE IF NOT EXISTS org_agent_bot_links (
    agent_id INTEGER PRIMARY KEY REFERENCES org_agents(id) ON DELETE CASCADE,
    bot_id INTEGER NOT NULL UNIQUE REFERENCES bots(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS ledger_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    seq_no INTEGER NOT NULL UNIQUE,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    bot_id INTEGER REFERENCES bots(id) ON DELETE SET NULL,
    client_order_id TEXT UNIQUE,
    entry_type TEXT NOT NULL CHECK (entry_type IN (
        'DEPOSIT', 'WITHDRAW', 'ALLOCATE', 'DEALLOCATE', 'BUY', 'SELL', 'FEE', 'PNL_ADJUST'
    )),
    symbol TEXT,
    side TEXT CHECK (side IN ('BUY', 'SELL')),
    quantity REAL CHECK (quantity IS NULL OR quantity >= 0.0),
    price REAL CHECK (price IS NULL OR price >= 0.0),
    fee_amount REAL NOT NULL DEFAULT 0.0 CHECK (fee_amount >= 0.0),
    realized_pnl REAL NOT NULL DEFAULT 0.0,
    cash_delta REAL NOT NULL DEFAULT 0.0,
    invested_delta REAL NOT NULL DEFAULT 0.0,
    running_cash_balance REAL NOT NULL,
    prev_hash TEXT NOT NULL,
    entry_hash TEXT NOT NULL UNIQUE,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS positions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    bot_id INTEGER NOT NULL REFERENCES bots(id) ON DELETE RESTRICT,
    symbol TEXT NOT NULL,
    side TEXT NOT NULL CHECK (side IN ('LONG', 'SHORT')),
    quantity REAL NOT NULL CHECK (quantity >= 0.0),
    avg_entry_price REAL NOT NULL CHECK (avg_entry_price > 0.0),
    mark_price REAL NOT NULL CHECK (mark_price > 0.0),
    stop_loss REAL,
    take_profit REAL,
    unrealized_pnl REAL NOT NULL DEFAULT 0.0,
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
    opened_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(account_id, bot_id, symbol, status)
);

CREATE TABLE IF NOT EXISTS equity_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    snapshot_ts TEXT NOT NULL,
    total_cash REAL NOT NULL,
    invested_capital REAL NOT NULL,
    unrealized_pnl REAL NOT NULL,
    realized_pnl_cum REAL NOT NULL,
    total_equity REAL NOT NULL,
    drawdown_pct REAL NOT NULL DEFAULT 0.0,
    UNIQUE(account_id, snapshot_ts)
);

CREATE TABLE IF NOT EXISTS board_meetings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    candle_ts TEXT NOT NULL,
    symbol TEXT NOT NULL,
    regime TEXT NOT NULL CHECK (regime IN ('TREND', 'RANGE', 'HIGH_VOL', 'CRISIS')),
    directive TEXT NOT NULL CHECK (directive IN ('BUY', 'SELL', 'HOLD', 'DEFENSIVE')),
    confidence REAL NOT NULL CHECK (confidence >= 0.0 AND confidence <= 1.0),
    risk_vetoed INTEGER NOT NULL DEFAULT 0 CHECK (risk_vetoed IN (0, 1)),
    veto_reason TEXT,
    fallback_mode INTEGER NOT NULL DEFAULT 1 CHECK (fallback_mode IN (0, 1)),
    transcript_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pending_predictions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    symbol TEXT NOT NULL,
    candle_ts TEXT NOT NULL,
    resolve_at_ts TEXT NOT NULL,
    entry_price REAL NOT NULL,
    p_up REAL NOT NULL,
    features_json TEXT NOT NULL,
    resolved INTEGER NOT NULL DEFAULT 0 CHECK (resolved IN (0, 1)),
    resolved_label INTEGER CHECK (resolved_label IN (0, 1)),
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS training_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    run_type TEXT NOT NULL CHECK (run_type IN ('WALK_FORWARD', 'ONLINE_CHECKPOINT', 'DISTILLATION', 'TRAINEE_EVAL')),
    model_version TEXT NOT NULL,
    train_start_ts TEXT NOT NULL,
    train_end_ts TEXT NOT NULL,
    oos_sharpe REAL,
    oos_brier REAL,
    oos_max_drawdown REAL,
    checkpoint_path TEXT,
    promoted INTEGER NOT NULL DEFAULT 0 CHECK (promoted IN (0, 1)),
    approved_by TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dev_proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    author_bot_id INTEGER REFERENCES bots(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    target_module TEXT NOT NULL,
    diff_patch TEXT NOT NULL,
    test_report_json TEXT NOT NULL,
    risk_impact TEXT NOT NULL CHECK (risk_impact IN ('NONE', 'LOW', 'HIGH')),
    status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (status IN ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'APPLIED')),
    reviewed_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS security_audits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    auditor_bot_id INTEGER REFERENCES bots(id) ON DELETE SET NULL,
    check_type TEXT NOT NULL,
    severity TEXT NOT NULL CHECK (severity IN ('INFO', 'WARN', 'CRITICAL')),
    verdict TEXT NOT NULL CHECK (verdict IN ('PASS', 'BLOCK')),
    details_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chairman_commands (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    command_uuid TEXT NOT NULL UNIQUE,
    input_mode TEXT NOT NULL CHECK (input_mode IN ('VOICE', 'TEXT')),
    raw_transcript TEXT NOT NULL,
    intent_type TEXT NOT NULL CHECK (intent_type IN (
        'STATUS_BRIEFING', 'FIRM_CONTROL', 'ADD_BOT', 'BUILD_PROJECT', 'APPROVAL_ACTION'
    )),
    parsed_payload_json TEXT NOT NULL,
    spoken_response TEXT NOT NULL,
    requires_ui_confirmation INTEGER NOT NULL DEFAULT 0 CHECK (requires_ui_confirmation IN (0, 1)),
    execution_status TEXT NOT NULL DEFAULT 'EXECUTED' CHECK (execution_status IN (
        'EXECUTED', 'PENDING_APPROVAL', 'BLOCKED_BY_SECURITY', 'FAILED'
    )),
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bots_dept_level ON bots(department, hierarchy_level);
CREATE INDEX IF NOT EXISTS idx_ledger_acct_seq ON ledger_entries(account_id, seq_no);
CREATE INDEX IF NOT EXISTS idx_ledger_created ON ledger_entries(created_at);
CREATE INDEX IF NOT EXISTS idx_positions_open ON positions(account_id, status);
CREATE INDEX IF NOT EXISTS idx_equity_acct_ts ON equity_snapshots(account_id, snapshot_ts);
CREATE INDEX IF NOT EXISTS idx_pending_resolve ON pending_predictions(resolved, resolve_at_ts);
CREATE INDEX IF NOT EXISTS idx_security_sev ON security_audits(severity, created_at);
CREATE INDEX IF NOT EXISTS idx_chairman_cmd_created ON chairman_commands(created_at);
"""

def get_read_connection():
    """Return a connection suitable for reading. Leverages WAL concurrency."""
    conn = sqlite3.connect(DB_PATH, timeout=5.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    return conn

def init_db():
    """Initialise the SQLite WAL database and build all schemas."""
    with write_lock:
        conn = sqlite3.connect(DB_PATH)
        try:
            conn.execute("PRAGMA foreign_keys = ON;")
            conn.execute("PRAGMA journal_mode = WAL;")
            conn.execute("PRAGMA busy_timeout = 5000;")
            conn.execute("PRAGMA synchronous = NORMAL;")
            conn.executescript(SQL_SCHEMA)
            _seed_org_directory(conn)
            sync_legacy_org_directory(conn)
            conn.commit()
        finally:
            conn.close()

def _seed_org_directory(conn):
    """Load the bundled organization snapshot once; later edits stay in SQLite."""
    if conn.execute("SELECT EXISTS(SELECT 1 FROM org_agents LIMIT 1)").fetchone()[0]:
        return

    snapshot_path = os.path.join(os.path.dirname(__file__), "crafti_agents_snapshot.json")
    with open(snapshot_path, encoding="utf-8") as snapshot_file:
        snapshot = json.load(snapshot_file)

    conn.executemany(
        "INSERT INTO org_departments (id, name) VALUES (?, ?)",
        [(department["id"], department["name"]) for department in snapshot["departments"]],
    )
    for agent in snapshot["agents"]:
        conn.execute(
            """INSERT INTO org_agents
               (id, name, department_id, role, tier, reports_to, efficiency, status, voice_json)
               VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)""",
            (
                agent["id"],
                agent["name"],
                agent["dept_id"],
                agent["role"],
                agent["tier"],
                agent.get("efficiency"),
                agent.get("status", "registered"),
                json.dumps(agent.get("voice") or {}),
            ),
        )
        skills = agent.get("skills") or {}
        conn.execute(
            """INSERT INTO org_agent_skills
               (agent_id, technical, comms, compliance, tags_json)
               VALUES (?, ?, ?, ?, ?)""",
            (
                agent["id"],
                skills.get("technical"),
                skills.get("comms"),
                skills.get("compliance"),
                json.dumps(skills.get("tags") or []),
            ),
        )
        conn.executemany(
            "INSERT INTO org_agent_mcp_tools (agent_id, tool_name) VALUES (?, ?)",
            [(agent["id"], tool) for tool in agent.get("mcp", [])],
        )
        conn.executemany(
            "INSERT INTO org_agent_department_links (agent_id, department_id) VALUES (?, ?)",
            [(agent["id"], department_id) for department_id in agent.get("connected", [])],
        )
        conn.executemany(
            "INSERT INTO org_agent_pipelines (agent_id, pipeline) VALUES (?, ?)",
            [(agent["id"], pipeline) for pipeline in agent.get("pipelines", [])],
        )

    conn.executemany(
        "UPDATE org_agents SET reports_to = ? WHERE id = ?",
        [(agent.get("reports_to"), agent["id"]) for agent in snapshot["agents"]],
    )

def sync_legacy_org_directory(conn):
    """Import notebook corporate tables into the normalized dashboard directory."""
    tables = {
        row[0] for row in conn.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table'"
        ).fetchall()
    }
    if not {"corporate_agents", "corporate_departments", "corporate_roles"} <= tables:
        return

    departments = conn.execute(
        "SELECT id, name FROM corporate_departments ORDER BY id"
    ).fetchall()
    conn.executemany(
        """INSERT INTO org_departments (id, name) VALUES (?, ?)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name""",
        departments,
    )
    roles = {
        role_id: (title, tier)
        for role_id, title, tier in conn.execute(
            "SELECT id, title, tier FROM corporate_roles"
        ).fetchall()
    }
    agent_columns = [
        row[1] for row in conn.execute("PRAGMA table_info(corporate_agents)")
    ]
    columns = set(agent_columns)
    agent_rows = conn.execute("SELECT * FROM corporate_agents ORDER BY id").fetchall()
    agents = [dict(zip(agent_columns, row)) for row in agent_rows]
    for agent in agents:
        role_title, role_tier = roles.get(agent.get("role_id"), ("Specialist", "Mid"))
        tier = role_tier if role_tier in {"Executive", "Director", "Lead", "Mid"} else "Mid"
        if "Director" in role_title:
            tier = "Director"
        elif "Team Lead" in role_title or "Assistant Team Lead" in role_title:
            tier = "Lead"
        skill_data = json.loads(agent.get("skills_json") or "{}")
        if not isinstance(skill_data, dict):
            raise ValueError(f"Invalid skills_json for corporate agent {agent['id']}.")
        voice_data = json.loads(agent.get("voice_model_profile") or "{}")
        if not isinstance(voice_data, dict):
            raise ValueError(f"Invalid voice profile for corporate agent {agent['id']}.")
        voice = {
            "model": voice_data.get("voice_model", voice_data.get("model")),
            "rate": voice_data.get("speech_rate", voice_data.get("rate")),
            "pitch": voice_data.get("pitch_multiplier", voice_data.get("pitch")),
        }
        distilled_data = json.loads(agent.get("distilled_matrix") or "{}")
        if not isinstance(distilled_data, dict):
            raise ValueError(f"Invalid distilled profile for corporate agent {agent['id']}.")
        efficiency = distilled_data.get("operational_efficiency")
        if efficiency is None:
            current = conn.execute(
                "SELECT efficiency FROM org_agents WHERE id = ?", (agent["id"],)
            ).fetchone()
            efficiency = current[0] if current else None
        if agent.get("department_id") is None:
            raise ValueError(f"Corporate agent {agent['id']} has no department.")

        conn.execute(
            """INSERT INTO org_agents
               (id, name, department_id, role, tier, reports_to, efficiency, status, voice_json)
               VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
               name = excluded.name, department_id = excluded.department_id,
               role = excluded.role, tier = excluded.tier, reports_to = NULL,
               efficiency = excluded.efficiency, status = excluded.status,
               voice_json = excluded.voice_json""",
            (
                agent["id"], agent["name"], agent["department_id"], role_title, tier,
                efficiency, agent.get("autonomous_status") or "registered", json.dumps(voice),
            ),
        )
        conn.execute(
            """INSERT INTO org_agent_skills
               (agent_id, technical, comms, compliance, tags_json) VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(agent_id) DO UPDATE SET
               technical = excluded.technical, comms = excluded.comms,
               compliance = excluded.compliance, tags_json = excluded.tags_json""",
            (
                agent["id"],
                skill_data.get("technical", skill_data.get("technical_proficiency")),
                skill_data.get("comms", skill_data.get("communications_rating")),
                skill_data.get("compliance", skill_data.get("hr_compliance_score")),
                json.dumps(skill_data.get("tags", skill_data.get("specialized_skills", []))),
            ),
        )
        if "connected_departments" in columns:
            connected = json.loads(agent.get("connected_departments") or "[]")
            if not isinstance(connected, list):
                raise ValueError(f"Invalid department links for corporate agent {agent['id']}.")
            conn.execute(
                "DELETE FROM org_agent_department_links WHERE agent_id = ?", (agent["id"],)
            )
            conn.executemany(
                "INSERT INTO org_agent_department_links (agent_id, department_id) VALUES (?, ?)",
                [(agent["id"], department_id) for department_id in connected],
            )
        if "mcp_tools" in columns:
            mcp_tools = json.loads(agent.get("mcp_tools") or "[]")
            if not isinstance(mcp_tools, list):
                raise ValueError(f"Invalid MCP tools for corporate agent {agent['id']}.")
            conn.execute("DELETE FROM org_agent_mcp_tools WHERE agent_id = ?", (agent["id"],))
            conn.executemany(
                "INSERT INTO org_agent_mcp_tools (agent_id, tool_name) VALUES (?, ?)",
                [(agent["id"], tool) for tool in mcp_tools],
            )
        if "distilled_matrix" in columns and distilled_data.get("execution_pipelines") is not None:
            pipelines = distilled_data["execution_pipelines"]
            if not isinstance(pipelines, list):
                raise ValueError(f"Invalid pipelines for corporate agent {agent['id']}.")
            conn.execute("DELETE FROM org_agent_pipelines WHERE agent_id = ?", (agent["id"],))
            conn.executemany(
                "INSERT INTO org_agent_pipelines (agent_id, pipeline) VALUES (?, ?)",
                [(agent["id"], pipeline) for pipeline in pipelines],
            )

    conn.executemany(
        "UPDATE org_agents SET reports_to = ? WHERE id = ?",
        [(agent.get("reports_to"), agent["id"]) for agent in agents],
    )

def sync_agent_capabilities_to_legacy(conn, agent_id, skills, mcp_tools):
    """Keep legacy notebook agent rows aligned with dashboard profile uploads."""
    table = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'corporate_agents'"
    ).fetchone()
    if not table:
        return
    columns = {
        row[1] for row in conn.execute("PRAGMA table_info(corporate_agents)")
    }
    updates = {}
    if skills and "skills_json" in columns:
        row = conn.execute(
            "SELECT skills_json FROM corporate_agents WHERE id = ?", (agent_id,)
        ).fetchone()
        if row:
            legacy_skills = json.loads(row[0] or "{}")
            if not isinstance(legacy_skills, dict):
                raise ValueError(f"Invalid skills_json for corporate agent {agent_id}.")
            for key, legacy_key in (
                ("technical", "technical_proficiency"),
                ("comms", "communications_rating"),
                ("compliance", "hr_compliance_score"),
                ("tags", "specialized_skills"),
            ):
                if key in skills:
                    legacy_skills[legacy_key] = skills[key]
            updates["skills_json"] = json.dumps(legacy_skills)
    if mcp_tools is not None and "mcp_tools" in columns:
        updates["mcp_tools"] = json.dumps(mcp_tools)
    if updates:
        assignments = ", ".join(f"{column} = ?" for column in updates)
        conn.execute(
            f"UPDATE corporate_agents SET {assignments} WHERE id = ?",
            [*updates.values(), agent_id],
        )

def create_or_get_account(name: str, mode: str = 'DRY_RUN', limit_pct: float = 0.03):
    """Thread-safe upsert or retrieval of accounts."""
    with write_lock:
        conn = sqlite3.connect(DB_PATH)
        conn.row_factory = sqlite3.Row
        try:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM accounts WHERE name = ?", (name,))
            row = cursor.fetchone()
            if row:
                return dict(row)

            now = datetime.utcnow().isoformat()
            cursor.execute("""
                INSERT INTO accounts (name, mode, currency, unallocated_cash, allocated_cash, realized_pnl_total, daily_loss_limit_pct, kill_switch_active, created_at, updated_at)
                VALUES (?, ?, 'USDT', 0.0, 0.0, 0.0, ?, 0, ?, ?)
            """, (name, mode, limit_pct, now, now))
            conn.commit()

            cursor.execute("SELECT * FROM accounts WHERE id = ?", (cursor.lastrowid,))
            return dict(cursor.fetchone())
        finally:
            conn.close()

def get_system_bot_id():
    """Return the id of the CEO/system bot, or None if bots are not seeded yet."""
    conn = get_read_connection()
    try:
        row = conn.execute("SELECT id FROM bots ORDER BY id LIMIT 1").fetchone()
        return row["id"] if row else None
    finally:
        conn.close()

def add_ledger_entry(account_id: int, bot_id: int, entry_type: str,
                     cash_delta: float, invested_delta: float, fee_amount: float = 0.0,
                     realized_pnl: float = 0.0, symbol: str = None, side: str = None,
                     quantity: float = None, price: float = None, metadata: dict = None,
                     client_order_id: str = None):
    """Thread-safe double-entry ledger entry insertion with SHA-256 hash chaining."""
    if metadata is None:
        metadata = {}

    with write_lock:
        conn = sqlite3.connect(DB_PATH)
        conn.row_factory = sqlite3.Row
        try:
            cursor = conn.cursor()

            # Validate accounts exist & fetch running total
            cursor.execute("SELECT unallocated_cash, allocated_cash FROM accounts WHERE id = ?", (account_id,))
            acct = cursor.fetchone()
            if not acct:
                raise ValueError(f"Account {account_id} not found.")

            # Fetch details of latest ledger chain
            cursor.execute("SELECT seq_no, entry_hash, running_cash_balance FROM ledger_entries ORDER BY seq_no DESC LIMIT 1")
            latest = cursor.fetchone()

            if latest:
                next_seq = latest['seq_no'] + 1
                prev_hash = latest['entry_hash']
                running_cash = latest['running_cash_balance'] + cash_delta
            else:
                next_seq = 1
                prev_hash = "GENESIS_CRAFTI_UP_ROOT"
                running_cash = cash_delta

            now = datetime.utcnow().isoformat()

            # Generate hash components
            payload = {
                "seq_no": next_seq,
                "account_id": account_id,
                "bot_id": bot_id,
                "entry_type": entry_type,
                "cash_delta": cash_delta,
                "invested_delta": invested_delta,
                "fee_amount": fee_amount,
                "realized_pnl": realized_pnl,
                "prev_hash": prev_hash,
                "created_at": now
            }
            serialized_payload = json.dumps(payload, sort_keys=True)
            entry_hash = hashlib.sha256(serialized_payload.encode('utf-8')).hexdigest()

            # Insert into database
            cursor.execute("""
                INSERT INTO ledger_entries (
                    seq_no, account_id, bot_id, client_order_id, entry_type, symbol, side,
                    quantity, price, fee_amount, realized_pnl, cash_delta, invested_delta,
                    running_cash_balance, prev_hash, entry_hash, metadata_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                next_seq, account_id, bot_id, client_order_id, entry_type, symbol, side,
                quantity, price, fee_amount, realized_pnl, cash_delta, invested_delta,
                running_cash, prev_hash, entry_hash, json.dumps(metadata), now
            ))

            # Update account cash states safely based on allocating/purchasing operations
            cursor.execute("""
                UPDATE accounts
                SET unallocated_cash = unallocated_cash + ?,
                    allocated_cash = allocated_cash + ?,
                    realized_pnl_total = realized_pnl_total + ?,
                    updated_at = ?
                WHERE id = ?
            """, (cash_delta, invested_delta, realized_pnl, now, account_id))

            conn.commit()
            return next_seq
        finally:
            conn.close()

def get_chain_integrity():
    """Re-calculates the entire ledger hash-chain to verify zero tampered logs."""
    conn = get_read_connection()
    try:
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM ledger_entries ORDER BY seq_no ASC")
        entries = cursor.fetchall()

        expected_prev_hash = "GENESIS_CRAFTI_UP_ROOT"
        for entry in entries:
            if entry['prev_hash'] != expected_prev_hash:
                return False, f"Hash chain broken at seq {entry['seq_no']}. Prev hash mismatch."

            # Re-generate signature of the record
            payload = {
                "seq_no": entry['seq_no'],
                "account_id": entry['account_id'],
                "bot_id": entry['bot_id'],
                "entry_type": entry['entry_type'],
                "cash_delta": entry['cash_delta'],
                "invested_delta": entry['invested_delta'],
                "fee_amount": entry['fee_amount'],
                "realized_pnl": entry['realized_pnl'],
                "prev_hash": entry['prev_hash'],
                "created_at": entry['created_at']
            }
            serialized_payload = json.dumps(payload, sort_keys=True)
            calc_hash = hashlib.sha256(serialized_payload.encode('utf-8')).hexdigest()

            if calc_hash != entry['entry_hash']:
                return False, f"Record integrity failure at seq {entry['seq_no']}. Data changed!"

            expected_prev_hash = entry['entry_hash']

        return True, "Integrity verified: all double-entry logs chain cryptographically without errors."
    finally:
        conn.close()

if __name__ == '__main__':
    print("Initializing the Crafti-Up database without clearing existing data...")
    init_db()
    account = create_or_get_account("Main Trading Treasury", "DRY_RUN")
    from org_hierarchy import seed_initial_org
    seed_initial_org()
    print(f"Database ready at {DB_PATH}; account {account['name']} remains in DRY_RUN mode.")
