import sqlite3
import json
import uuid
from datetime import datetime
from firm_db import DB_PATH, write_lock

class VoiceChairman:
    """Voice Chief of Staff system translating voice transcripts into transactional system commands."""
    def __init__(self):
        pass

    def parse_transcript_intent(self, transcript: str) -> dict:
        """
        Heuristic natural language router categorizing raw transcripts into structured system intents.
        """
        lower_t = transcript.lower()

        # Default structure
        intent_data = {
            "intent_type": "STATUS_BRIEFING",
            "payload": {},
            "spoken_response": "I will run a full bank and system status check for you, Chairman.",
            "requires_ui_confirmation": 0
        }

        if "add bot" in lower_t or "register bot" in lower_t or "create bot" in lower_t:
            intent_data["intent_type"] = "ADD_BOT"
            intent_data["spoken_response"] = "Initiating shadow registration protocols for the new department bot."
            intent_data["payload"] = {
                "bot_key": f"bot_dynamic_{uuid.uuid4().hex[:6]}",
                "display_name": "Dynamic Operative",
                "department": "TRADING",
                "hierarchy_level": "ASST_EMPLOYEE"
            }
            intent_data["requires_ui_confirmation"] = 1

        elif "kill" in lower_t or "emergency stop" in lower_t or "activate freeze" in lower_t:
            intent_data["intent_type"] = "FIRM_CONTROL"
            intent_data["spoken_response"] = "Emergency alert activated! Engaging absolute corporate freeze and locking accounts."
            intent_data["payload"] = {"kill_switch_active": 1}
            intent_data["requires_ui_confirmation"] = 0

        elif "build" in lower_t or "apply patch" in lower_t:
            intent_data["intent_type"] = "BUILD_PROJECT"
            intent_data["spoken_response"] = "Compiling sandbox code, preparing software developer unit test suite."
            intent_data["payload"] = {"target_module": "departments_engine"}
            intent_data["requires_ui_confirmation"] = 1

        elif "approve" in lower_t or "reject" in lower_t:
            intent_data["intent_type"] = "APPROVAL_ACTION"
            intent_data["spoken_response"] = "Processing boardroom executive voting resolution action."
            intent_data["payload"] = {"decision": "APPROVED" if "approve" in lower_t else "REJECTED"}
            intent_data["requires_ui_confirmation"] = 0

        return intent_data

    def execute_command_stream(self, input_mode: str, raw_transcript: str) -> str:
        """
        Processes voice inputs, updates the db log, and dispatches responses.
        """
        analysis = self.parse_transcript_intent(raw_transcript)
        command_uuid = f"CMD-{uuid.uuid4().hex[:12].upper()}"
        now = datetime.utcnow().isoformat()

        with write_lock:
            conn = sqlite3.connect(DB_PATH)
            try:
                cursor = conn.cursor()
                cursor.execute("""
                    INSERT INTO chairman_commands (
                        command_uuid, input_mode, raw_transcript, intent_type,
                        parsed_payload_json, spoken_response, requires_ui_confirmation,
                        execution_status, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'EXECUTED', ?)
                """, (
                    command_uuid,
                    input_mode,
                    raw_transcript,
                    analysis["intent_type"],
                    json.dumps(analysis["payload"]),
                    analysis["spoken_response"],
                    analysis["requires_ui_confirmation"],
                    now
                ))
                conn.commit()
            finally:
                conn.close()

        # Synthesized Audio TTS output simulation
        print(f"[TTS Audio Output]: \"{analysis['spoken_response']}\"")
        return command_uuid

if __name__ == '__main__':
    print("Initializing Chairman Voice Chief of Staff Interface...")
    vc = VoiceChairman()

    # Simulate voice inputs
    cmd_id_1 = vc.execute_command_stream("VOICE", "Add bot AlphaScout to TRADING department")
    print(f"Processed input 1. Reference UUID: {cmd_id_1}\n")

    cmd_id_2 = vc.execute_command_stream("VOICE", "Emergency stop! Activating the drawdown kill switch immediately.")
    print(f"Processed input 2. Reference UUID: {cmd_id_2}\n")
