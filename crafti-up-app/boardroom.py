# Autonomous Boardroom Debate Simulator for Crafti Up
import json
import sqlite3
from datetime import datetime, timezone

import firm_db

# Stance keywords let each director argue from the proposal itself, not a template.
_RISK_WORDS = ("payment", "stripe", "bank", "ledger", "security", "auth", "key", "secret", "deploy")
_GROWTH_WORDS = ("scale", "growth", "upgrade", "launch", "integrat", "revenue", "new")

DEPT_VIEW = {
    "CYBERSEC": "security",
    "FINANCE": "finance",
    "BOARDROOM": "finance",
    "SOFTWARE_DEV": "engineering",
}


def _score(title: str, target: str):
    text = f"{title} {target}".lower()
    risk = sum(w in text for w in _RISK_WORDS)
    growth = sum(w in text for w in _GROWTH_WORDS)
    return risk, growth


def _opinion(view, name, role, title, target, risk, growth):
    """Return (statement, vote), deterministic for a given proposal."""
    high_risk = risk >= 3
    if view == "security":
        if high_risk:
            return (f"{name} ({role}): \"'{title}' touches money-handling code in {target}. "
                    f"I approve only with audit logging and the ledger hash-chain check kept on.\"", "APPROVE")
        return (f"{name} ({role}): \"No sensitive surface in '{title}'. Approved, standard review applies.\"", "APPROVE")
    if view == "finance":
        if growth or risk:
            return (f"{name} ({role}): \"'{title}' improves treasury throughput. "
                    f"Fees and settlement through {target} stay inside our limits. I support it.\"", "APPROVE")
        return (f"{name} ({role}): \"I see no measurable treasury impact from '{title}'. I abstain.\"", "ABSTAIN")
    if view == "engineering":
        if high_risk and not growth:
            return (f"{name} ({role}): \"Changing {target} without a feature gate is risky. "
                    f"I want tests and a rollback plan first.\"", "REJECT")
        return (f"{name} ({role}): \"{target} is covered by tests. Implementation is feasible.\"", "APPROVE")
    return (f"{name} ({role}): \"I have no objection to '{title}', provided operations are informed.\"", "APPROVE")


def run_boardroom_debate(proposal_title: str, target_module: str):
    """Debate a proposal using active directors from the bots table and record the meeting."""
    proposal_title = (proposal_title or "").strip()[:200]
    target_module = (target_module or "").strip()[:120]
    if not proposal_title:
        raise ValueError("Proposal title is required.")

    account = firm_db.create_or_get_account("Main Trading Treasury")
    conn = sqlite3.connect(firm_db.DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        members = conn.execute(
            """SELECT id, display_name, role_title, department FROM bots
               WHERE status = 'ACTIVE' AND hierarchy_level = 'MANAGER' ORDER BY id LIMIT 6"""
        ).fetchall()
        if not members:
            members = [
                {"id": 0, "display_name": "Yawar (CEO)", "role_title": "Chief Executive Officer", "department": "BOARDROOM"},
                {"id": 0, "display_name": "Sarah (Security)", "role_title": "Head of Cyber Security", "department": "CYBERSEC"},
                {"id": 0, "display_name": "Zack (Finance)", "role_title": "Treasury Manager", "department": "FINANCE"},
            ]
        risk, growth = _score(proposal_title, target_module)
        log, votes = [], []
        for m in members:
            view = DEPT_VIEW.get(m["department"], "operations")
            statement, vote = _opinion(view, m["display_name"], m["role_title"], proposal_title, target_module, risk, growth)
            log.append({"speaker": m["display_name"], "department": m["department"], "statement": statement, "vote": vote})
            votes.append(vote)

        approve, reject = votes.count("APPROVE"), votes.count("REJECT")
        status = "Passed" if approve > reject and approve * 2 >= len(votes) else "Rejected"
        confidence = round(approve / len(votes), 2)
        directive = "BUY" if status == "Passed" else "HOLD"
        regime = "HIGH_VOL" if risk >= 3 else "TREND" if growth else "RANGE"
        with firm_db.write_lock:
            now = datetime.now(timezone.utc).isoformat()
            cur = conn.execute(
                """INSERT INTO board_meetings (account_id, candle_ts, symbol, regime, directive, confidence,
                   risk_vetoed, veto_reason, fallback_mode, transcript_json, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)""",
                (account["id"], now, (target_module or "GENERAL")[:40], regime, directive, confidence,
                 1 if reject else 0, f"{reject} director(s) rejected" if reject else None,
                 json.dumps({"proposal": proposal_title, "target": target_module, "debate": log}), now),
            )
            conn.commit()
        return {
            "meeting_id": cur.lastrowid,
            "proposal": proposal_title,
            "target": target_module,
            "debate": log,
            "tally": {"approve": approve, "reject": reject, "abstain": votes.count("ABSTAIN")},
            "status": status,
        }
    finally:
        conn.close()
