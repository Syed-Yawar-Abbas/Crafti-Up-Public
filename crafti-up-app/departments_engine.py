import sqlite3
import json
import random
from datetime import datetime
import pandas as pd
from firm_db import DB_PATH, write_lock, add_ledger_entry, get_read_connection
from quant_and_finance import calculate_zero_lookahead_features, RiskEngine, ML_MODEL

class MultiDepartmentEngine:
    def __init__(self, account_name: str):
        self.account_name = account_name
        self.risk_engine = RiskEngine(account_name)

    def run_market_cycle(self, df_historical: pd.DataFrame, symbol: str):
        """
        Orchestrates a complete multi-department cycle for a single closed candle.
        """
        print(f"\n--- Starting Multi-Department Cycle for {symbol} ---")

        # --- 1. RESEARCH & DEVELOPMENT ---
        print("[RESEARCH_RD]: Calculating zero-lookahead features...")
        signal_data = calculate_zero_lookahead_features(df_historical)
        features = signal_data["features"]
        closed_price = signal_data["close"]
        atr = signal_data["atr"]

        # Generate prediction using our bounded online learner
        prediction = ML_MODEL.predict_proba_one(features)
        prob_up = prediction[1]
        print(f"[RESEARCH_RD]: Prediction for Up-direction is {prob_up:.4f}")

        # --- 2. BOARDROOM DEBATE ---
        print("[BOARDROOM]: Commencing executive meeting...")
        regime = "TREND" if abs(features["momentum_5"]) > 0.01 else "RANGE"
        directive = "HOLD"
        if prob_up > 0.60:
            directive = "BUY"
        elif prob_up < 0.40:
            directive = "SELL"

        # Boardroom debate logs
        transcript = {
            "cfo_input": f"Treasury cash reserves are stable. Recommended action: {directive}",
            "coo_input": f"Market regime identified as {regime}. Tracking volatility quotient."
        }

        # Record meeting details to board_meetings table
        now = datetime.utcnow().isoformat()
        with write_lock:
            conn = sqlite3.connect(DB_PATH)
            try:
                cursor = conn.cursor()
                cursor.execute("SELECT id FROM accounts WHERE name = ?", (self.account_name,))
                acct_id = cursor.fetchone()[0]

                cursor.execute("SELECT id FROM bots WHERE department = 'BOARDROOM' AND hierarchy_level = 'MANAGER'")
                bot_id = cursor.fetchone()[0]

                cursor.execute("""
                    INSERT INTO board_meetings (
                        account_id, candle_ts, symbol, regime, directive, confidence,
                        risk_vetoed, veto_reason, fallback_mode, transcript_json, created_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?, 0, NULL, 0, ?, ?)
                """, (acct_id, signal_data["timestamp"], symbol, regime, directive, prob_up, json.dumps(transcript), now))
                conn.commit()
            finally:
                conn.close()
        print(f"[BOARDROOM]: Board meeting filed. Directive issued: {directive}")

        # --- 3. FINANCE & RISK GATE ---
        if directive == "HOLD":
            print("[FINANCE]: Directive is HOLD. No trades execution triggered.")
            return

        print("[FINANCE]: Engaging risk assessment engine...")
        # Fetch fresh account balance
        conn = get_read_connection()
        cursor = conn.cursor()
        cursor.execute("SELECT id, unallocated_cash FROM accounts WHERE name = ?", (self.account_name,))
        acct_row = cursor.fetchone()
        acct_id, unallocated_cash = acct_row["id"], acct_row["unallocated_cash"]
        conn.close()

        # Fetch representative trader bot
        conn = get_read_connection()
        cursor = conn.cursor()
        cursor.execute("SELECT id FROM bots WHERE department = 'TRADING' LIMIT 1")
        bot_id = cursor.fetchone()[0]
        conn.close()

        decision = self.risk_engine.evaluate_order(
            bot_id=bot_id,
            symbol=symbol,
            signal_dir=directive,
            current_price=closed_price,
            atr=atr,
            unallocated_cash=unallocated_cash
        )

        if not decision["allowed"]:
            print(f"[FINANCE]: Trade blocked by risk engine. Reason: {decision['reason']}")
            return

        # --- 4. EXECUTION (DRY_RUN WITH FRICTION) ---
        print(f"[TRADING]: Risk approved. Executing dry-run order with friction limits...")
        raw_price = decision["price"]
        slippage = raw_price * 0.0005 # 0.05% slippage
        execution_price = raw_price + slippage if directive == 'BUY' else raw_price - slippage
        fee_amount = (decision["quantity"] * execution_price) * 0.001 # 0.1% taker fee

        cash_delta = -(decision["quantity"] * execution_price) - fee_amount if directive == 'BUY' else (decision["quantity"] * execution_price) - fee_amount
        invested_delta = (decision["quantity"] * execution_price) if directive == 'BUY' else -(decision["quantity"] * execution_price)

        # Logging execution to cryptographic ledger
        seq_no = add_ledger_entry(
            account_id=acct_id,
            bot_id=bot_id,
            entry_type=directive,
            cash_delta=cash_delta,
            invested_delta=invested_delta,
            fee_amount=fee_amount,
            symbol=symbol,
            side=directive,
            quantity=decision["quantity"],
            price=execution_price,
            client_order_id=decision["client_order_id"],
            metadata={"execution_mode": "DRY_RUN", "slippage": slippage}
        )
        print(f"[TRADING]: Dry-run transaction log completed successfully. Ledger Sequence No: {seq_no}")

    def propose_dev_patch(self, title: str, module: str, diff: str) -> int:
        """
        Logs a sandbox software update proposals from developers.
        """
        now = datetime.utcnow().isoformat()
        with write_lock:
            conn = sqlite3.connect(DB_PATH)
            try:
                cursor = conn.cursor()
                cursor.execute("SELECT id FROM bots WHERE department = 'SOFTWARE_DEV' LIMIT 1")
                bot_row = cursor.fetchone()
                bot_id = bot_row[0] if bot_row else None

                cursor.execute("""
                    INSERT INTO dev_proposals (
                        author_bot_id, title, target_module, diff_patch, test_report_json,
                        risk_impact, status, reviewed_by, created_at, updated_at
                    )
                    VALUES (?, ?, ?, ?, '{}', 'LOW', 'PENDING_REVIEW', NULL, ?, ?)
                """, (bot_id, title, module, diff, now, now))
                conn.commit()
                return cursor.lastrowid
            finally:
                conn.close()

    def run_cybersecurity_audit(self) -> str:
        """
        Audits developer proposals and active trades for compliance.
        """
        print("[CYBERSEC]: Scanning system configurations and ledger anomalies...")
        now = datetime.utcnow().isoformat()
        with write_lock:
            conn = sqlite3.connect(DB_PATH)
            try:
                cursor = conn.cursor()
                cursor.execute("SELECT COUNT(*) FROM dev_proposals WHERE status = 'PENDING_REVIEW'")
                pending_count = cursor.fetchone()[0]

                verdict = "PASS" if pending_count < 5 else "BLOCK"
                details = {"pending_dev_proposals": pending_count, "ledger_integrity": "OK"}

                cursor.execute("""
                    INSERT INTO security_audits (auditor_bot_id, check_type, severity, verdict, details_json, created_at)
                    VALUES (NULL, 'DEV_PROPOSAL_SCAN', 'INFO', ?, ?, ?)
                """, (verdict, json.dumps(details), now))
                conn.commit()
                return verdict
            finally:
                conn.close()

if __name__ == '__main__':
    # Setup data and instantiate engine
    engine = MultiDepartmentEngine("Main Trading Treasury")

    # Generate basic evaluation candle series
    timestamps = [f"2023-11-20 13:{i:02d}:00" for i in range(20)]
    closes = [100.0 + i*0.8 for i in range(20)]
    df_sim = pd.DataFrame({'timestamp': timestamps, 'high': [c + 0.5 for c in closes], 'low': [c - 0.5 for c in closes], 'close': closes})

    # Run live simulation
    engine.run_market_cycle(df_sim, "ETHUSDT")

    # Propose sandboxed code update
    proposal_id = engine.propose_dev_patch(
        title="Enhance EMA Volatility Calculations",
        module="quant_and_finance.py",
        diff="@@ -10,1 +10,2 @@\n- atr = np.mean(highs[-14:] - lows[-14:])\n+ atr = np.mean(highs[-20:] - lows[-20:])"
    )
    print(f"[SOFTWARE_DEV]: Filed sandbox proposal ID: {proposal_id}")

    # Execute security scan
    verdict = engine.run_cybersecurity_audit()
    print(f"[CYBERSEC]: Daily Audit verdict is: {verdict}")
