import json
import os
import sqlite3
import tempfile
import unittest

import app_and_demo
import firm_db
import org_hierarchy


class AgentDirectoryApiTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.database_path = os.path.join(self.temp_dir.name, "test.db")
        self.previous_paths = (
            app_and_demo.DB_PATH,
            firm_db.DB_PATH,
            org_hierarchy.DB_PATH,
        )
        app_and_demo.DB_PATH = firm_db.DB_PATH = org_hierarchy.DB_PATH = self.database_path
        app_and_demo.initialize_database()

    def tearDown(self):
        app_and_demo.DB_PATH, firm_db.DB_PATH, org_hierarchy.DB_PATH = self.previous_paths
        self.temp_dir.cleanup()

    def test_snapshot_and_agent_capability_upload_round_trip(self):
        snapshot = app_and_demo.get_agent_snapshot()
        self.assertEqual(len(snapshot["agents"]), 93)
        agent = snapshot["agents"][2]

        payload = app_and_demo.AgentCapabilitiesUpload(
            agent_id=agent["id"],
            skills=app_and_demo.AgentSkillUpload(technical=0.99, tags=["New skill"]),
            mcp=["new_mcp_connector"],
        )
        app_and_demo.update_agent_capabilities(agent["id"], payload)
        updated = app_and_demo.get_agent_snapshot()["agents"][2]

        self.assertEqual(updated["skills"]["technical"], 0.99)
        self.assertEqual(updated["skills"]["tags"], ["New skill"])
        self.assertIsNotNone(updated["skills"]["comms"])
        self.assertEqual(updated["mcp"], ["new_mcp_connector"])

    def test_runtime_link_rejects_reuse_and_supports_unlink(self):
        bots = app_and_demo.get_agent_snapshot()["runtime_bots"]
        bot_id = bots[0]["id"]
        app_and_demo.update_agent_runtime_link(3, app_and_demo.AgentRuntimeLink(bot_id=bot_id))
        with self.assertRaises(app_and_demo.HTTPException) as duplicate:
            app_and_demo.update_agent_runtime_link(4, app_and_demo.AgentRuntimeLink(bot_id=bot_id))
        self.assertEqual(duplicate.exception.status_code, 409)

        app_and_demo.update_agent_runtime_link(3, app_and_demo.AgentRuntimeLink(bot_id=None))
        agent = app_and_demo.get_agent_snapshot()["agents"][2]
        self.assertIsNone(agent["runtime_bot_id"])

    def test_upload_rejects_template_for_another_agent(self):
        payload = app_and_demo.AgentCapabilitiesUpload(agent_id=4, mcp=[])
        with self.assertRaises(app_and_demo.HTTPException) as mismatch:
            app_and_demo.update_agent_capabilities(3, payload)
        self.assertEqual(mismatch.exception.status_code, 422)

    def test_notebook_agent_tables_sync_into_the_dashboard(self):
        conn = sqlite3.connect(self.database_path)
        try:
            conn.executescript(
                """
                CREATE TABLE corporate_departments (id INTEGER PRIMARY KEY, name TEXT);
                CREATE TABLE corporate_roles (id INTEGER PRIMARY KEY, title TEXT, tier TEXT);
                CREATE TABLE corporate_agents (
                    id INTEGER PRIMARY KEY, name TEXT, department_id INTEGER, role_id INTEGER,
                    reports_to INTEGER, connected_departments TEXT, skills_json TEXT,
                    voice_model_profile TEXT, mcp_tools TEXT, autonomous_status TEXT,
                    distilled_matrix TEXT
                );
                """
            )
            conn.execute(
                "INSERT INTO corporate_departments VALUES (25, 'Agent Tools')"
            )
            conn.execute(
                "INSERT INTO corporate_roles VALUES (18, 'Department Director / Head', 'Director')"
            )
            conn.execute(
                """INSERT INTO corporate_agents VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    101, "Director Sam", 25, 18, 1, "[24]",
                    json.dumps({
                        "technical_proficiency": 0.91,
                        "communications_rating": 0.86,
                        "hr_compliance_score": 0.95,
                        "specialized_skills": ["Tooling"],
                    }),
                    json.dumps({"voice_model": "test", "speech_rate": 1.1, "pitch_multiplier": 1}),
                    '["agent_connector"]', "ACTIVE",
                    json.dumps({"operational_efficiency": 0.96, "execution_pipelines": ["build"]}),
                ),
            )
            firm_db.sync_legacy_org_directory(conn)
            conn.commit()
        finally:
            conn.close()

        snapshot = app_and_demo.get_agent_snapshot()
        agent = next(agent for agent in snapshot["agents"] if agent["id"] == 101)
        self.assertEqual(agent["dept"], "Agent Tools")
        self.assertEqual(agent["tier"], "Director")
        self.assertEqual(agent["reports_to"], 1)
        self.assertEqual(agent["skills"]["tags"], ["Tooling"])
        self.assertEqual(agent["mcp"], ["agent_connector"])
        self.assertEqual(agent["connected"], [24])
        self.assertEqual(agent["pipelines"], ["build"])

    def test_profile_upload_updates_legacy_notebook_record(self):
        conn = sqlite3.connect(self.database_path)
        try:
            conn.execute(
                """CREATE TABLE corporate_agents
                   (id INTEGER PRIMARY KEY, skills_json TEXT, mcp_tools TEXT)"""
            )
            conn.execute(
                "INSERT INTO corporate_agents VALUES (3, ?, NULL)",
                (json.dumps({"specialized_skills": ["Existing"]}),),
            )
            conn.commit()
        finally:
            conn.close()

        payload = app_and_demo.AgentCapabilitiesUpload(
            agent_id=3,
            skills=app_and_demo.AgentSkillUpload(tags=["Uploaded"]),
            mcp=["new_connector"],
        )
        app_and_demo.update_agent_capabilities(3, payload)
        conn = sqlite3.connect(self.database_path)
        try:
            skills_json, mcp_json = conn.execute(
                "SELECT skills_json, mcp_tools FROM corporate_agents WHERE id = 3"
            ).fetchone()
            self.assertEqual(json.loads(skills_json)["specialized_skills"], ["Uploaded"])
            self.assertEqual(json.loads(mcp_json), ["new_connector"])
        finally:
            conn.close()


if __name__ == "__main__":
    unittest.main()
