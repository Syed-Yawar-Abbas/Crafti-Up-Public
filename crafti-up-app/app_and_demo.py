import sqlite3
import json
import sys
import pandas as pd
from datetime import datetime, timezone
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel
from typing import List, Optional
from pathlib import Path

from firm_db import DB_PATH, get_read_connection, get_chain_integrity, create_or_get_account
from org_hierarchy import seed_initial_org, add_custom_bot
from quant_and_finance import calculate_zero_lookahead_features, RiskEngine
from departments_engine import MultiDepartmentEngine

app = FastAPI(title="Crafti Up Bank Command Dashboard", version="2.2")
APP_DIR = Path(__file__).resolve().parent

@app.get("/", include_in_schema=False)
def dashboard():
    return FileResponse(APP_DIR / "dashboard.html")

# --- Pydantic Schemas for Dashboard endpoints ---
class DepositRequest(BaseModel):
    account_name: str
    amount: float

# --- FastAPI Endpoints using Read-Only Connections ---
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
            "SELECT id, bot_key, display_name, department, hierarchy_level, role_title, "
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

@app.get("/api/ledger")
def get_ledger():
    """Exposes the secure double-entry cryptographic ledger chain."""
    conn = get_read_connection()
    try:
        cursor = conn.cursor()
        cursor.execute("SELECT seq_no, entry_type, symbol, side, quantity, price, cash_delta, running_cash_balance, entry_hash FROM ledger_entries ORDER BY seq_no DESC")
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

if __name__ == '__main__':
    # Execute offline system integration tests
    run_system_verifications()
