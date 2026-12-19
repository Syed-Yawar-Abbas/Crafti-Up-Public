import json
import os
import sys

class BoardroomSession:
    def __init__(self, session_id, topic):
        self.session_id = session_id
        self.topic = topic
        self.rounds = []
        self.status = "active"

    def add_contribution(self, agent_name, role, argument):
        round_num = len(self.rounds) + 1
        self.rounds.append({
            "round": round_num,
            "agent": agent_name,
            "role": role,
            "argument": argument
        })
        print(f"[Round {round_num}] {agent_name} ({role}): {argument[:100]}...")

    def finalize_debate(self, resolution):
        self.status = "concluded"
        self.resolution = resolution
        return {
            "session_id": self.session_id,
            "topic": self.topic,
            "status": self.status,
            "resolution": self.resolution,
            "transcript_length": len(self.rounds)
        }

# Instantiate a live-debating round for testing boardroom agents
if __name__ == '__main__':
    session = BoardroomSession("board-99", "Autonomous expansion of Crafti-Up operations in LATAM")
    session.add_contribution("Agent_Finance", "CFO", "LATAM expansion has favorable currency tailwinds, but capital requirements must remain below 10% of liquidity reserves.")
    session.add_contribution("Agent_Tech", "CTO", "We can support localized high-availability servers through lightweight Docker setups to keep operations cheap.")
    res = session.finalize_debate("Approved expansion under strict 8% capital ceilings using localized microservices.")
    
    # Write snapshot
    with open('boardroom_test_output.json', 'w') as f:
        json.dump(res, f, indent=2)
    print("Boardroom debate simulation saved successfully.")
