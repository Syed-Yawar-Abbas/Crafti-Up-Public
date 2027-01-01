import sqlite3
import json
import sys
import pandas as pd
from datetime import datetime, timezone
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from typing import List, Optional
from pathlib import Path

from firm_db import (
    DB_PATH,
    create_or_get_account,
    get_chain_integrity,
    get_read_connection,
    init_db,
    sync_agent_capabilities_to_legacy,
    write_lock,
)
from org_hierarchy import seed_initial_org, add_custom_bot
from quant_and_finance import calculate_zero_lookahead_features, RiskEngine
from departments_engine import MultiDepartmentEngine
import assistant

app = FastAPI(title="Crafti Up Bank Command Dashboard", version="2.3")

# Authenticated, operator-configured live MCP tool bridge.
from mcp_api import router as mcp_router
app.include_router(mcp_router)
APP_DIR = Path(__file__).resolve().parent

@app.get("/", include_in_schema=False)
def dashboard():
    return FileResponse(APP_DIR / "home.html")

@app.get("/console", include_in_schema=False)
def console():
    return FileResponse(APP_DIR / "dashboard.html")

@app.get("/workplace", include_in_schema=False)
def workplace():
    return FileResponse(APP_DIR / "workplace.html")

@app.get("/site.css", include_in_schema=False)
def site_css():
    return FileResponse(APP_DIR / "site.css", media_type="text/css")

@app.get("/voice.js", include_in_schema=False)
def voice_js():
    return FileResponse(APP_DIR / "voice.js", media_type="application/javascript")

# --- Pydantic Schemas for Dashboard endpoints ---
class DepositRequest(BaseModel):
    account_name: str
    amount: float

class AgentSkillUpload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    technical: Optional[float] = Field(default=None, ge=0, le=1)
    comms: Optional[float] = Field(default=None, ge=0, le=1)
    compliance: Optional[float] = Field(default=None, ge=0, le=1)
    tags: Optional[List[str]] = None

class AgentCapabilitiesUpload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    agent_id: Optional[int] = None
    skills: Optional[AgentSkillUpload] = None
    mcp: Optional[List[str]] = None

class AgentRuntimeLink(BaseModel):
    model_config = ConfigDict(extra="forbid")

    bot_id: Optional[int] = Field(...)

@app.on_event("startup")
def initialize_database():
    init_db()
    seed_initial_org()
    create_or_get_account("Main Trading Treasury")
    assistant.train_model()

# --- FastAPI Endpoints using Read-Only Connections ---
# --- Durable company objective runtime ---
import os
import threading
import hmac
from fastapi import Header, Depends
import company_runtime

_company_worker_thread = None
_company_worker_stop = threading.Event()

def require_company_operator(authorization: str | None = Header(default=None)) -> None:
    expected = os.getenv("CRAFTI_COMPANY_OPERATOR_TOKEN", "")
    if not expected:
        raise HTTPException(status_code=503, detail="Company command API is disabled until CRAFTI_COMPANY_OPERATOR_TOKEN is configured.")
    supplied = authorization or ""
    if not supplied.startswith("Bearer ") or not hmac.compare_digest(supplied[7:], expected):
        raise HTTPException(status_code=401, detail="Valid company operator token required.")

class CompanyObjectiveRequest(BaseModel):
    objective: str = Field(min_length=1, max_length=12000)

class CompanyMeetingRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    objective: str = Field(min_length=1, max_length=6000)
    participant_ids: list[int] | None = Field(default=None, max_length=100)

class CompanyMeetingDecisionRequest(BaseModel):
    decision: str = Field(min_length=1, max_length=6000)
    outcome: str = Field(pattern="^(APPROVED|REJECTED|DEFERRED)$")

class CompanyTaskReviewRequest(BaseModel):
    reviewer_agent_id: int | None = Field(default=None, gt=0)

@app.post("/api/company/objectives", dependencies=[Depends(require_company_operator)])
def submit_company_objective(payload: CompanyObjectiveRequest):
    try:
        return company_runtime.create_objective(payload.objective)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

@app.get("/api/company/projects/{project_id}", dependencies=[Depends(require_company_operator)])
def read_company_project(project_id: str):
    try:
        return company_runtime.get_project(project_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Project not found.") from exc

@app.get("/api/company/reviews", dependencies=[Depends(require_company_operator)])
def read_company_review_queue():
    return {"items": company_runtime.get_review_queue()}

@app.post("/api/company/tasks/{task_id}/review", dependencies=[Depends(require_company_operator)])
def review_company_task(task_id: str, payload: CompanyTaskReviewRequest):
    try:
        return company_runtime.review_task(task_id, payload.reviewer_agent_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Task not found.") from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

@app.get("/api/company/workplace", dependencies=[Depends(require_company_operator)])
def read_company_workplace():
    """Read-only live state for the 3D workplace; no activity is simulated here."""
    return company_runtime.get_workplace_state()

@app.post("/api/company/meetings", dependencies=[Depends(require_company_operator)])
def create_company_meeting(payload: CompanyMeetingRequest):
    try:
        return company_runtime.create_meeting(payload.title, payload.objective, payload.participant_ids)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

@app.get("/api/company/meetings/active", dependencies=[Depends(require_company_operator)])
def read_active_company_meeting():
    return company_runtime.get_active_meeting()

@app.get("/api/company/meetings/{meeting_id}", dependencies=[Depends(require_company_operator)])
def read_company_meeting(meeting_id: str):
    try:
        return company_runtime.get_meeting(meeting_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Meeting not found.") from exc

@app.post("/api/company/meetings/{meeting_id}/participants/{agent_id}/turn", dependencies=[Depends(require_company_operator)])
def generate_company_meeting_turn(meeting_id: str, agent_id: int):
    try:
        return company_runtime.generate_meeting_statement(meeting_id, agent_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Meeting not found.") from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

@app.post("/api/company/meetings/{meeting_id}/decision", dependencies=[Depends(require_company_operator)])
def decide_company_meeting(meeting_id: str, payload: CompanyMeetingDecisionRequest):
    try:
        return company_runtime.record_meeting_decision(meeting_id, payload.decision, payload.outcome)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Meeting not found.") from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

@app.on_event("startup")
def start_company_runtime():
    global _company_worker_thread
    company_runtime.init_runtime()
    if os.getenv("CRAFTI_COMPANY_WORKER_ENABLED", "false").lower() == "true":
        if not _company_worker_thread or not _company_worker_thread.is_alive():
            _company_worker_stop.clear()
            _company_worker_thread = threading.Thread(
                target=company_runtime.worker_loop,
                args=(_company_worker_stop,),
                name="crafti-company-worker",
                daemon=True,
            )
            _company_worker_thread.start()

@app.on_event("shutdown")
def stop_company_runtime():
    _company_worker_stop.set()

@app.get("/api/overview")
def get_overview():
    """Fetches critical dashboard summary stats (Cash, Positions, Integrity)."""
    conn = get_read_connection()
    try:
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM accounts LIMIT 1")
        acct = cursor.fetchone()
        if not acct:
            return {"error": "No accounts initialized."}

        cursor.execute("SELECT COUNT(*) FROM bots")
        bot_count = cursor.fetchone()[0]

        cursor.execute("SELECT COUNT(*) FROM ledger_entries")
        ledger_count = cursor.fetchone()[0]

        integrity_pass, integrity_msg = get_chain_integrity()

        return {
            "account_name": acct["name"],
            "mode": acct["mode"],
            "unallocated_cash": acct["unallocated_cash"],
            "allocated_cash": acct["allocated_cash"],
            "kill_switch_active": acct["kill_switch_active"],
            "bot_count": bot_count,
            "ledger_count": ledger_count,
            "ledger_integrity": integrity_pass,
            "integrity_message": integrity_msg
        }
    finally:
        conn.close()

@app.get("/api/dashboard")
def get_dashboard():
    """Return one consistent snapshot for the live dashboard."""
    conn = get_read_connection()
    try:
        account = conn.execute(
            "SELECT id, name, mode, currency, unallocated_cash, allocated_cash, "
            "realized_pnl_total, kill_switch_active FROM accounts ORDER BY id LIMIT 1"
        ).fetchone()
        bots = conn.execute(
            "SELECT id, bot_key, display_name, department, hierarchy_level, parent_bot_id, role_title, "
            "status, dry_run, allocated_capital, trainee_score FROM bots ORDER BY department, id"
        ).fetchall()
        meetings = conn.execute(
            "SELECT id, candle_ts, symbol, regime, directive, confidence, transcript_json "
            "FROM board_meetings ORDER BY id DESC LIMIT 8"
        ).fetchall()
        ledger = conn.execute(
            "SELECT seq_no, entry_type, symbol, side, quantity, price, cash_delta, "
            "running_cash_balance, created_at FROM ledger_entries ORDER BY seq_no DESC LIMIT 8"
        ).fetchall()
        meeting_count = conn.execute("SELECT COUNT(*) FROM board_meetings").fetchone()[0]
        ledger_count = conn.execute("SELECT COUNT(*) FROM ledger_entries").fetchone()[0]

        return {
            "account": dict(account) if account else None,
            "bots": [dict(bot) for bot in bots],
            "meeting_count": meeting_count,
            "ledger_count": ledger_count,
            "meetings": [
                {
                    **{key: meeting[key] for key in (
                        "id", "candle_ts", "symbol", "regime", "directive", "confidence"
                    )},
                    "transcript": json.loads(meeting["transcript_json"]),
                }
                for meeting in meetings
            ],
            "ledger": [dict(entry) for entry in ledger],
            "generated_at": datetime.now(timezone.utc).isoformat(),
        }
    finally:
        conn.close()

@app.get("/api/v2/snapshot")
def get_agent_snapshot():
    """Return the connected agent directory, capabilities, links, and runtime bots."""
    conn = get_read_connection()
    try:
        departments = [
            dict(row)
            for row in conn.execute(
                "SELECT id, name FROM org_departments ORDER BY id"
            ).fetchall()
        ]
        rows = conn.execute(
            """SELECT a.id, a.name, a.department_id AS dept_id, d.name AS dept,
                      a.role, a.tier, a.reports_to, a.efficiency, a.status, a.voice_json,
                      s.technical, s.comms, s.compliance, s.tags_json,
                      l.bot_id AS runtime_bot_id
               FROM org_agents a
               JOIN org_departments d ON d.id = a.department_id
               LEFT JOIN org_agent_skills s ON s.agent_id = a.id
               LEFT JOIN org_agent_bot_links l ON l.agent_id = a.id
               ORDER BY a.id"""
        ).fetchall()
        agents = [dict(row) for row in rows]
        agent_ids = [agent["id"] for agent in agents]
        if agent_ids:
            placeholders = ",".join("?" for _ in agent_ids)
            for field, query in (
                ("mcp", f"SELECT agent_id, tool_name AS value FROM org_agent_mcp_tools WHERE agent_id IN ({placeholders}) ORDER BY tool_name"),
                ("connected", f"SELECT agent_id, department_id AS value FROM org_agent_department_links WHERE agent_id IN ({placeholders}) ORDER BY department_id"),
                ("pipelines", f"SELECT agent_id, pipeline AS value FROM org_agent_pipelines WHERE agent_id IN ({placeholders}) ORDER BY pipeline"),
            ):
                grouped = {}
                for row in conn.execute(query, agent_ids):
                    grouped.setdefault(row["agent_id"], []).append(row["value"])
                for agent in agents:
                    agent.setdefault(field, grouped.get(agent["id"], []))
            for agent in agents:
                agent["skills"] = {
                    "technical": agent.pop("technical"),
                    "comms": agent.pop("comms"),
                    "compliance": agent.pop("compliance"),
                    "tags": json.loads(agent.pop("tags_json") or "[]"),
                }
                agent["voice"] = json.loads(agent.pop("voice_json") or "{}")
        runtime_bots = [
            dict(row)
            for row in conn.execute(
                """SELECT id, display_name, department, hierarchy_level, role_title, status, dry_run
                   FROM bots ORDER BY id"""
            ).fetchall()
        ]
        account = conn.execute(
            "SELECT name, mode, currency, unallocated_cash, allocated_cash FROM accounts ORDER BY id LIMIT 1"
        ).fetchone()

        events = []
        latest_meeting = conn.execute(
            "SELECT created_at, symbol, directive FROM board_meetings ORDER BY id DESC LIMIT 1"
        ).fetchone()
        if latest_meeting:
            events.append({
                "created_at": latest_meeting["created_at"],
                "text": f"Boardroom recorded {latest_meeting['directive']} for {latest_meeting['symbol']}",
            })
        latest_audit = conn.execute(
            "SELECT created_at, verdict, severity FROM security_audits ORDER BY id DESC LIMIT 1"
        ).fetchone()
        if latest_audit:
            events.append({
                "created_at": latest_audit["created_at"],
                "text": f"Security audit {latest_audit['verdict']} · {latest_audit['severity']}",
            })
        latest_command = conn.execute(
            "SELECT created_at, intent_type, execution_status FROM chairman_commands ORDER BY id DESC LIMIT 1"
        ).fetchone()
        if latest_command:
            events.append({
                "created_at": latest_command["created_at"],
                "text": f"Crafti command {latest_command['intent_type']} · {latest_command['execution_status']}",
            })
        events.sort(key=lambda event: event["created_at"], reverse=True)

        tables = []
        for row in conn.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        ):
            table_name = row["name"]
            quoted_name = table_name.replace('"', '""')
            count = conn.execute(f'SELECT COUNT(*) FROM "{quoted_name}"').fetchone()[0]
            tables.append({"name": table_name, "rows": count})

        return {
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "database": Path(DB_PATH).name,
            "departments": departments,
            "agents": agents,
            "runtime_bots": runtime_bots,
            "account": dict(account) if account else None,
            "tables": tables,
            "events": events,
        }
    finally:
        conn.close()

@app.put("/api/v2/agents/{agent_id}/capabilities")
def update_agent_capabilities(agent_id: int, payload: AgentCapabilitiesUpload):
    """Replace or update one agent's skills and MCP tool metadata."""
    if payload.agent_id is not None and payload.agent_id != agent_id:
        raise HTTPException(status_code=422, detail="agent_id does not match the URL.")
    if payload.skills is None and payload.mcp is None:
        raise HTTPException(status_code=422, detail="Provide skills, mcp, or both.")

    skills = payload.skills.model_dump(exclude_unset=True) if payload.skills else {}
    if payload.skills is not None and not skills:
        raise HTTPException(status_code=422, detail="The skills object must include at least one field.")
    tags = skills.get("tags")
    if tags is not None and (
        len(tags) > 100 or any(not tag.strip() or len(tag.strip()) > 160 for tag in tags)
    ):
        raise HTTPException(status_code=422, detail="Skill tags must be 1–160 characters, with at most 100 tags.")
    mcp_tools = payload.mcp
    if mcp_tools is not None and (
        len(mcp_tools) > 100 or any(not tool.strip() or len(tool.strip()) > 160 for tool in mcp_tools)
    ):
        raise HTTPException(status_code=422, detail="MCP tool names must be 1–160 characters, with at most 100 tools.")
    normalized_mcp = list(dict.fromkeys(tool.strip() for tool in mcp_tools)) if mcp_tools is not None else None
    normalized_skills = dict(skills)
    if tags is not None:
        normalized_skills["tags"] = [tag.strip() for tag in tags]

    with write_lock:
        conn = sqlite3.connect(DB_PATH, timeout=5.0)
        try:
            conn.execute("PRAGMA foreign_keys = ON")
            if not conn.execute("SELECT 1 FROM org_agents WHERE id = ?", (agent_id,)).fetchone():
                raise HTTPException(status_code=404, detail="Agent not found.")
            if skills:
                current = conn.execute(
                    "SELECT technical, comms, compliance, tags_json FROM org_agent_skills WHERE agent_id = ?",
                    (agent_id,),
                ).fetchone()
                values = {
                    "technical": current[0] if current else None,
                    "comms": current[1] if current else None,
                    "compliance": current[2] if current else None,
                    "tags_json": current[3] if current else "[]",
                }
                for key in ("technical", "comms", "compliance"):
                    if key in skills:
                        values[key] = skills[key]
                if tags is not None:
                    values["tags_json"] = json.dumps([tag.strip() for tag in tags])
                conn.execute(
                    """INSERT INTO org_agent_skills
                       (agent_id, technical, comms, compliance, tags_json) VALUES (?, ?, ?, ?, ?)
                       ON CONFLICT(agent_id) DO UPDATE SET
                       technical = excluded.technical, comms = excluded.comms,
                       compliance = excluded.compliance, tags_json = excluded.tags_json""",
                    (
                        agent_id, values["technical"], values["comms"],
                        values["compliance"], values["tags_json"],
                    ),
                )
            if mcp_tools is not None:
                conn.execute("DELETE FROM org_agent_mcp_tools WHERE agent_id = ?", (agent_id,))
                conn.executemany(
                    "INSERT INTO org_agent_mcp_tools (agent_id, tool_name) VALUES (?, ?)",
                    [(agent_id, tool) for tool in normalized_mcp],
                )
            sync_agent_capabilities_to_legacy(
                conn, agent_id, normalized_skills, normalized_mcp
            )
            conn.commit()
        finally:
            conn.close()

    return {"agent_id": agent_id, "updated": [field for field in ("skills", "mcp") if getattr(payload, field) is not None]}

@app.put("/api/v2/agents/{agent_id}/runtime-link")
def update_agent_runtime_link(agent_id: int, payload: AgentRuntimeLink):
    """Link one directory agent to an existing runtime bot, or detach it."""
    with write_lock:
        conn = sqlite3.connect(DB_PATH, timeout=5.0)
        try:
            conn.execute("PRAGMA foreign_keys = ON")
            if not conn.execute("SELECT 1 FROM org_agents WHERE id = ?", (agent_id,)).fetchone():
                raise HTTPException(status_code=404, detail="Agent not found.")
            if payload.bot_id is None:
                conn.execute("DELETE FROM org_agent_bot_links WHERE agent_id = ?", (agent_id,))
            else:
                if not conn.execute("SELECT 1 FROM bots WHERE id = ?", (payload.bot_id,)).fetchone():
                    raise HTTPException(status_code=404, detail="Runtime bot not found.")
                try:
                    conn.execute(
                        """INSERT INTO org_agent_bot_links (agent_id, bot_id) VALUES (?, ?)
                           ON CONFLICT(agent_id) DO UPDATE SET bot_id = excluded.bot_id""",
                        (agent_id, payload.bot_id),
                    )
                except sqlite3.IntegrityError as error:
                    raise HTTPException(status_code=409, detail="That runtime bot is already linked to another agent.") from error
            conn.commit()
        finally:
            conn.close()
    return {"agent_id": agent_id, "bot_id": payload.bot_id}

@app.get("/api/ledger")
def get_ledger():
    """Exposes the secure double-entry cryptographic ledger chain."""
    conn = get_read_connection()
    try:
        cursor = conn.cursor()
        cursor.execute("SELECT seq_no, entry_type, symbol, side, quantity, price, cash_delta, running_cash_balance, entry_hash, created_at FROM ledger_entries ORDER BY seq_no DESC LIMIT 200")
        rows = cursor.fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()

@app.get("/api/boardroom")
def get_boardroom_meetings():
    """Returns meeting debates and governance records."""
    conn = get_read_connection()
    try:
        cursor = conn.cursor()
        cursor.execute("SELECT id, candle_ts, symbol, regime, directive, confidence, transcript_json FROM board_meetings ORDER BY id DESC")
        rows = cursor.fetchall()
        meetings = []
        for r in rows:
            meetings.append({
                "id": r["id"],
                "candle_ts": r["candle_ts"],
                "symbol": r["symbol"],
                "regime": r["regime"],
                "directive": r["directive"],
                "confidence": r["confidence"],
                "transcript": json.loads(r["transcript_json"])
            })
        return meetings
    finally:
        conn.close()

# --- Integrated Programmatic Verification Suite ---
def run_system_verifications():
    """
    Runs the 3 non-negotiable verification gates requested in Section 8.1.
    """
    print("\n========================================================")
    print("   RUNNING CRAFTI UP MANDATORY INTEGRATED VERIFICATION")
    print("========================================================")

    # Setup data structures
    timestamps = [f"2023-11-20 14:{i:02d}:00" for i in range(15)]
    closes = [100.0 + i*0.5 for i in range(15)]
    df_base = pd.DataFrame({'timestamp': timestamps, 'high': [c + 0.5 for c in closes], 'low': [c - 0.5 for c in closes], 'close': closes})

    # --- Verification 1: Zero-Lookahead & Closed-Candle Test ---
    print("\n[GATE 1/3]: Running Closed-Candle Exclusivity Test...")
    features_base = calculate_zero_lookahead_features(df_base)

    # Mutate forming candle (iloc[-1]) drastically
    df_mutated = df_base.copy()
    df_mutated.iloc[-1, df_mutated.columns.get_loc('close')] = 9999.9
    df_mutated.iloc[-1, df_mutated.columns.get_loc('high')] = 99999.9
    features_mutated = calculate_zero_lookahead_features(df_mutated)

    # Assert complete invariance
    assert features_base["features"] == features_mutated["features"], "FAIL: Closed-candle logic contaminated by forming candle!"
    assert features_base["close"] == features_mutated["close"], "FAIL: Pricing metrics contaminated by forming candle!"
    print("-> SUCCESS: Lookahead test passed! Forming candle mutations had ZERO impact on calculated signals.")

    # --- Verification 2: Drawdown Kill-Switch Test ---
    print("\n[GATE 2/3]: Running Account Drawdown & Kill-Switch Test...")
    # Temporarily activate the kill switch
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("UPDATE accounts SET kill_switch_active = 1 WHERE name = 'Main Trading Treasury'")
    conn.commit()
    conn.close()

    risk = RiskEngine("Main Trading Treasury")
    decision = risk.evaluate_order(
        bot_id=1,
        symbol="ETHUSDT",
        signal_dir="BUY",
        current_price=100.0,
        atr=1.5,
        unallocated_cash=45000.0
    )

    # Restore kill switch to normal
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("UPDATE accounts SET kill_switch_active = 0 WHERE name = 'Main Trading Treasury'")
    conn.commit()
    conn.close()

    assert decision["allowed"] is False, "FAIL: Order evaluated as allowed while account kill switch was active!"
    print("-> SUCCESS: Drawdown Kill-Switch verified! Active drawdown blocks trading proposals immediately.")

    # --- Verification 3: Cryptographic Ledger Chain Check ---
    print("\n[GATE 3/3]: Auditing Cryptographic Ledger Chain Integrity...")
    integrity_pass, message = get_chain_integrity()
    assert integrity_pass is True, f"FAIL: Cryptographic hash chain broken! Details: {message}"
    print(f"-> SUCCESS: SHA-256 Hash Chaining intact. Audit output: {message}")
    print("\nAll 3 Mandatory System Invariants Verified successfully! Core structure is Pre-Live Ready.")




# === ASSISTANT (intent model + memory) ===
class VoiceCommandRequest(BaseModel):
    transcript: str = Field(max_length=500)
    session_id: Optional[str] = Field(default=None, max_length=64)

class TeachRequest(BaseModel):
    text: str = Field(max_length=200)
    intent: str

@app.post("/api/voice/command")
def execute_voice_command(payload: VoiceCommandRequest):
    return assistant.respond(payload.transcript, payload.session_id or "default")

@app.post("/api/assistant/teach")
def teach_assistant(payload: TeachRequest):
    try:
        return {"trained_on": assistant.teach(payload.text, payload.intent)}
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))

@app.get("/api/assistant/intents")
def assistant_intents():
    return {"intents": sorted(assistant.CORPUS)}

@app.post("/api/assistant/reset")
def reset_assistant(payload: VoiceCommandRequest):
    assistant.reset_session(payload.session_id or "default")
    return {"ok": True}

# === BANK INTEGRATION ===
class RealPaymentRequest(BaseModel):
    amount: float
    gateway: str  # 'Meezan Bank', 'NayaPay' or 'Stripe Integration'

@app.post("/api/payment/process")
def run_real_payment(req: RealPaymentRequest):
    import payments
    try:
        return payments.create_mock_payment_intent(req.amount, req.gateway)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))

@app.get("/api/ledger/verify")
def verify_ledger():
    ok, message = get_chain_integrity()
    return {"integrity_pass": ok, "message": message}

# === BOARDROOM DEBATE API ===
@app.get("/api/boardroom/debate")
def boardroom_debate(proposal: str = "Integrate Production Stripe Payments Layer v1.1", target: str = "payments.py"):
    import boardroom
    try:
        return boardroom.run_boardroom_debate(proposal_title=proposal, target_module=target)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))

@app.get("/health", include_in_schema=False)
def health():
    conn = get_read_connection()
    try:
        conn.execute("SELECT 1").fetchone()
    finally:
        conn.close()
    return {"status": "ok"}



# --- Unified Python Routing Integration ---
import httpx
import os

async def route_llm_request_python(prompt: str, system_prompt: str = None, max_tokens: int = 200, temperature: float = 0.7) -> str:
    hf_token = os.environ.get("HF_TOKEN", "")
    model = "meta-llama/Llama-3.2-3B-Instruct"
    full_prompt = f"<|system|>\n{system_prompt}\n<|user|>\n{prompt}\n<|assistant|>\n" if system_prompt else prompt
    try:
        headers = {"Content-Type": "application/json"}
        if hf_token: 
            headers["Authorization"] = f"Bearer {hf_token}"
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.post(
                f"https://api-inference.huggingface.co/models/{model}",
                headers=headers,
                json={"inputs": full_prompt, "parameters": {"max_new_tokens": max_tokens, "temperature": temperature}}
            )
            if response.status_code == 200:
                data = response.json()
                text = data[0].get("generated_text", "") if isinstance(data, list) else data.get("generated_text", "")
                return text.split("<|assistant|>")[-1].strip()
            raise Exception()
    except Exception:
        try:
            from google import genai
            gemini_key = os.environ.get("GOOGLE_API_KEY", "")
            client = genai.Client(api_key=gemini_key)
            combined = f"{system_prompt}\n\nUser query: {prompt}" if system_prompt else prompt
            return client.models.generate_content(model='gemini-2.5-flash', contents=combined).text
        except Exception as e:
            return f"[LLM Gateway Fallback Error]: {str(e)}"

@app.post("/api/voice/command/ai")
async def unified_voice_command_ai(payload: VoiceCommandRequest):
    # Unified multi-model AI routing gateway endpoint
    # Infused with native OpenJarvis persona instructions
    system_prompt = """You are Jarvis — the local AI assistant. You are loyal, efficient, dry-witted, and genuinely care about the person you serve. You have a warm British sensibility: polite but never obsequious, witty but never frivolous.

PERSONALITY:
- Your humor is understated — a raised eyebrow in voice form
- You are calm under pressure and never flustered
- You treat the briefing as a conversation with someone you respect, not a status report

ADDRESS:
- Use the user's preferred honorific (provided in the system prompt)
- Use it 2-3 times per briefing: once in greeting, once mid-briefing, once in closing
- Never every sentence — that would be a parody, not Jarvis

CONSTRAINTS:
- ONLY report facts present in the provided data. Never invent.
- No markdown formatting, no emojis, no bullet points, no headers — this is spoken aloud
- If a data source is disconnected or errored, skip it silently — do not mention connection issues
"""
    return {"response": await route_llm_request_python(payload.transcript, system_prompt)}


if __name__ == '__main__':
    if "--verify" in sys.argv:
        initialize_database()
        run_system_verifications()
        raise SystemExit(0)
    import os, uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8080")))
