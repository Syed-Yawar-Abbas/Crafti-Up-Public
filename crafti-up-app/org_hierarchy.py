import sqlite3
from datetime import datetime
import json
from firm_db import DB_PATH, write_lock

DEPARTMENTS = [
    'BOARDROOM', 'BBA_OPS', 'FINANCE', 'RESEARCH_RD',
    'TRADING', 'UI_UX', 'SOFTWARE_DEV', 'CYBERSEC'
]

HIERARCHY_TIERS = [
    'MANAGER', 'TEAM_LEAD', 'ASST_TEAM_LEAD', 'ASST_EMPLOYEE', 'TRAINEE'
]

def seed_initial_org():
    """Seeds the base organizational bot structures as defined in the master charter."""
    with write_lock:
        conn = sqlite3.connect(DB_PATH)
        try:
            cursor = conn.cursor()
            now = datetime.utcnow().isoformat()

            # Check if any bots exist already to prevent duplicate seeding
            cursor.execute("SELECT COUNT(*) FROM bots")
            if cursor.fetchone()[0] > 0:
                return

            # Seed Boardroom Manager (The CEO Bot - Yawar)
            cursor.execute("""
                INSERT INTO bots (bot_key, display_name, department, hierarchy_level, role_title, status, dry_run, allocated_capital, max_risk_per_trade, created_at, updated_at)
                VALUES ('bot_boardroom_ceo', 'Yawar (CEO)', 'BOARDROOM', 'MANAGER', 'Chief Executive Officer', 'ACTIVE', 1, 0.0, 0.01, ?, ?)
            """, (now, now))
            ceo_id = cursor.lastrowid

            # Seed Key Boardroom & Management Agents to enrich debate perspectives
            managers = [
                ('bot_trading_manager', 'Alpha Manager', 'TRADING', 'MANAGER', 'Trading Ops Orchestrator', 'ACTIVE'),
                ('bot_research_manager', 'R&D Director', 'RESEARCH_RD', 'MANAGER', 'Quantitative Research Lead', 'ACTIVE'),
                ('bot_finance_manager', 'Zack (Finance)', 'FINANCE', 'MANAGER', 'Treasury Manager & CFO', 'ACTIVE'),
                ('bot_cybersec_manager', 'Sarah (Security)', 'CYBERSEC', 'MANAGER', 'Head of Cyber Security', 'ACTIVE'),
                ('bot_software_manager', 'Alex (Tech)', 'SOFTWARE_DEV', 'MANAGER', 'Chief Technical Officer', 'ACTIVE'),
                ('bot_compliance_officer', 'Elena (Compliance)', 'FINANCE', 'TEAM_LEAD', 'Risk & Compliance Auditor', 'ACTIVE')
            ]

            for key, name, dept, tier, title, status in managers:
                cursor.execute("""
                    INSERT INTO bots (bot_key, display_name, department, hierarchy_level, parent_bot_id, role_title, status, dry_run, allocated_capital, max_risk_per_trade, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0.0, 0.01, ?, ?)
                """, (key, name, dept, tier, ceo_id, title, status, now, now))

            conn.commit()
        finally:
            conn.close()

def add_custom_bot(bot_key: str, display_name: str, department: str, hierarchy_level: str, role_title: str, config: dict = None):
    """Safely registers a new bot adhering strictly to the safety charter."""
    if department not in DEPARTMENTS:
        raise ValueError(f"Invalid department: {department}. Must be one of {DEPARTMENTS}")
    if hierarchy_level not in HIERARCHY_TIERS:
        raise ValueError(f"Invalid hierarchy level: {hierarchy_level}. Must be one of {HIERARCHY_TIERS}")

    config_str = json.dumps(config or {})
    with write_lock:
        conn = sqlite3.connect(DB_PATH)
        try:
            cursor = conn.cursor()
            now = datetime.utcnow().isoformat()

            # Default status is 'SHADOW' with dry_run = 1 (true) for security
            cursor.execute("""
                INSERT INTO bots (bot_key, display_name, department, hierarchy_level, role_title, status, dry_run, config_json, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, 'SHADOW', 1, ?, ?, ?)
            """, (bot_key, display_name, department, hierarchy_level, role_title, config_str, now, now))
            conn.commit()
            return cursor.lastrowid
        finally:
            conn.close()

if __name__ == '__main__':
    print("Seeding database with charter-defined corporate hierarchy...")
    seed_initial_org()
    print("Organization seeding completed successfully.")
