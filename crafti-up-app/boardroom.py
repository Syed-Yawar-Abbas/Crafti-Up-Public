"""Evidence-light governance simulation for Crafti-Up's demo Boardroom.

This module intentionally does not claim to run independent LLM agents. It
records a transparent, deterministic review until a real model gateway and
independent evidence-based reviewers are configured.
"""
from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone

import firm_db


_BLOCKING_TERMS = (
    "expose secret",
    "commit api key",
    "disable authentication",
    "disable security",
    "bypass tests",
    "skip tests",
    "real money transfer",
    "live trading",
)


def summarize_review_result(result: dict) -> dict:
    """Summarize actual reviewer votes returned by a Boardroom review.

    The demo Boardroom emits PASS/BLOCK votes in its transcript and does not
    claim independent AI approval. Keep assistant responses aligned with
    that contract instead of expecting a nonexistent tally field.
    """
    reviewers = result.get("transcript") or []
    votes = [str(item.get("vote", "")).upper() for item in reviewers if isinstance(item, dict)]
    return {
        "passed": votes.count("PASS"),
        "blocked": votes.count("BLOCK"),
        "abstained": votes.count("ABSTAIN"),
        "total": len(votes),
    }


def run_boardroom_debate(proposal_title: str, target_module: str = "") -> dict:
    """Run and persist a conservative rule-based demo review.

    Passing this demo review is not authorization to deploy or execute a
    financial action. Production approval must be a separate human-controlled
    gate supported by test and security evidence.
    """
    title = (proposal_title or "").strip()
    target = (target_module or "").strip() or "unspecified"
    if not title:
        raise ValueError("A non-empty proposal is required.")
    if len(title) > 300 or len(target) > 200:
        raise ValueError("Proposal or target is too long.")

    normalized = f"{title} {target}".lower()
    blockers = [term for term in _BLOCKING_TERMS if term in normalized]
    passed = not blockers
    status = "Passed" if passed else "Rejected"
    session_id = f"board-{uuid.uuid4().hex[:12]}"
    now = datetime.now(timezone.utc).isoformat()

    transcript = {
        "proposal": title,
        "target": target,
        "review_mode": "rule_based_demo",
        "production_authorized": False,
        "reviewers": [
            {
                "agent": "CTO (simulated)",
                "role": "Technical review",
                "argument": "A source-code change requires reproducible build and test evidence before deployment.",
                "vote": "PASS" if passed else "BLOCK",
            },
            {
                "agent": "CFO (simulated)",
                "role": "Financial risk review",
                "argument": "No real-money or live-trading action is authorized by this demo review.",
                "vote": "PASS" if passed else "BLOCK",
            },
            {
                "agent": "CISO (simulated)",
                "role": "Security review",
                "argument": (
                    "No obvious high-risk phrase was detected in the proposal text."
                    if passed else f"Blocking phrase(s) detected: {', '.join(blockers)}."
                ),
                "vote": "PASS" if passed else "BLOCK",
            },
            {
                "agent": "QA (simulated)",
                "role": "Quality review",
                "argument": "Automated tests and deployment checks remain required; this endpoint does not run them.",
                "vote": "PASS" if passed else "BLOCK",
            },
        ],
        "limitations": [
            "This is a deterministic demo review, not an autonomous AI debate.",
            "A Passed result is not production or financial authorization.",
        ],
    }

    with firm_db.write_lock:
        conn = sqlite3.connect(firm_db.DB_PATH)
        try:
            conn.execute("PRAGMA foreign_keys = ON")
            account = conn.execute(
                "SELECT id FROM accounts WHERE name = ? ORDER BY id LIMIT 1",
                ("Main Trading Treasury",),
            ).fetchone()
            if account is None:
                raise RuntimeError("Crafti-Up treasury account has not been initialized.")
            conn.execute(
                """INSERT INTO board_meetings (
                    account_id, candle_ts, symbol, regime, directive, confidence,
                    risk_vetoed, veto_reason, fallback_mode, transcript_json, created_at
                ) VALUES (?, ?, ?, 'RANGE', 'HOLD', ?, ?, ?, 1, ?, ?)""",
                (
                    account[0], now, "INTERNAL", 1.0 if passed else 0.0,
                    0 if passed else 1,
                    None if passed else "; ".join(blockers),
                    json.dumps({**transcript, "session_id": session_id, "status": status}),
                    now,
                ),
            )
            conn.commit()
            meeting_id = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
        finally:
            conn.close()
    return {
        "session_id": session_id,
        "meeting_id": meeting_id,
        "proposal": title,
        "target": target,
        "status": status,
        "resolution": (
            "Demo review passed. Automated tests, security evidence, and explicit human deployment approval are still required."
            if passed else f"Demo review rejected because: {', '.join(blockers)}."
        ),
        "review_mode": "rule_based_demo",
        "production_authorized": False,
        "transcript": transcript["reviewers"],
    }
