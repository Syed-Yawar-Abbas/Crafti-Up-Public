# Autonomous Boardroom Debate Simulator for Crafti Up
import sqlite3
import json
import random
from datetime import datetime

def run_boardroom_debate(proposal_title: str, target_module: str):
    """
    Simulates an autonomous boardroom discussion where active agents from
    the sqlite database debate code safety, growth, and integration strategies.
    """
    from firm_db import DB_PATH
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    # Grab active agents to act as the board members
    cursor.execute("""
        SELECT id, display_name, role_title, department, status
        FROM bots
        WHERE status = 'ACTIVE'
        LIMIT 4
    """)
    board_members = cursor.fetchall()
    
    if not board_members:
        # Fallback members if DB hasn't finished seeding
        board_members = [
            (1, "Yawar (CEO)", "Chief Executive Officer", "BOARDROOM", "ACTIVE"),
            (2, "Sarah (Security)", "Head of Cyber Security", "CYBERSEC", "ACTIVE"),
            (3, "Zack (Finance)", "Treasury Manager", "FINANCE", "ACTIVE")
        ]
    
    discussion_log = []
    votes = {}
    
    for member in board_members:
        m_id, name, role, dept, status = member
        
        # Autonomous opinions based on role/department
        if dept == "CYBERSEC":
            comment = f"{name} ({role}): \"I have analyzed this proposal. From a security stance, we must ensure production payment logs are completely audited and free from unauthorized injection before updating {target_module}.\""
            vote = "APPROVE" if random.random() > 0.3 else "REJECT"
        elif dept == "FINANCE" or dept == "BOARDROOM":
            comment = f"{name} ({role}): \"This upgrade unlocks high performance transactional ledger chains for Meezan and NayaPay. I support real-time deployment to {target_module}.\""
            vote = "APPROVE"
        else:
            comment = f"{name} ({role}): \"Let's ensure the organization's communication pipelines are fully operational and verified first. The API looks clean.\""
            vote = "APPROVE" if random.random() > 0.4 else "ABSTAIN"
            
        discussion_log.append({"speaker": name, "statement": comment, "vote": vote})
        votes[name] = vote

    # Create board_meetings table if not exists
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS boardroom_debates (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            agenda_topic TEXT,
            discussion_summary TEXT,
            created_at TEXT
        )
    """)
    
    cursor.execute("""
        INSERT INTO boardroom_debates (agenda_topic, discussion_summary, created_at)
        VALUES (?, ?, ?)
    """, (proposal_title, json.dumps(discussion_log), datetime.utcnow().isoformat()))
    
    conn.commit()
    conn.close()
    
    passed_votes = list(votes.values()).count("APPROVE")
    status = "Passed" if passed_votes >= len(board_members)/2.0 else "Rejected"
    
    return {
        "proposal": proposal_title,
        "debate": discussion_log,
        "status": status
    }
