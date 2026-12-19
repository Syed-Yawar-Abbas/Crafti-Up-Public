
import sqlite3
import json
import random
from datetime import datetime

def run_boardroom_debate(proposal_title: str, target_module: str):
    """
    Simulates a boardroom discussion where different agents from 
    the database review proposals and debate. They vote based on their
    skills (e.g. agents with high compliance flag risk; high tech support it).
    """
    conn = sqlite3.connect('/content/crafti_up_firm.db')
    cursor = conn.cursor()
    
    # Grab 3 random agents to act as the board members
    cursor.execute("""
        SELECT a.id, a.name, a.role, s.technical, s.comms, s.compliance 
        FROM org_agents a 
        JOIN org_agent_skills s ON a.id = s.agent_id 
        WHERE a.status = 'active' 
        LIMIT 3
    """
    )
    board_members = cursor.fetchall()
    
    if not board_members:
        conn.close()
        return "No active boardroom members found in DB."
    
    discussion_log = []
    votes = {}
    
    for member in board_members:
        m_id, name, role, tech, comm, comp = member
        # High compliance agent checks safety
        if comp > 0.8:
            comment = f"{name} ({role}): "I have analyzed this proposal from a security stance. We need strict audit tracing before merging to {target_module}.""
            vote = "ABSTAIN" if random.random() > 0.5 else "REJECT"
        # High tech agent supports code speed
        elif tech > 0.7:
            comment = f"{name} ({role}): "This improves performance for {target_module}. I support deploying this design immediately.""
            vote = "APPROVE"
        else:
            comment = f"{name} ({role}): "Let's ensure the organization's pipelines are aligned. The communication flow looks clean.""
            vote = "APPROVE" if comm > 0.6 else "REJECT"
            
        discussion_log.append({"speaker": name, "statement": comment, "vote": vote})
        votes[name] = vote

    # Record the meeting in the sqlite database
    cursor.execute("""
        INSERT INTO board_meetings (agenda_topic, discussion_summary, created_at)
        VALUES (?, ?, ?)
    """, (proposal_title, json.dumps(discussion_log), datetime.utcnow().isoformat()))
    
    conn.commit()
    conn.close()
    
    return {
        "proposal": proposal_title,
        "debate": discussion_log,
        "status": "Passed" if list(votes.values()).count("APPROVE") >= 2 else "Rejected"
    }
