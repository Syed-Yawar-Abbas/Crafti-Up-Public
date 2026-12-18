import os
import sqlite3
import tempfile
import unittest

import firm_db
import org_hierarchy


class AgentDirectoryTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.database_path = os.path.join(self.temp_dir.name, "test.db")
        self.previous_firm_db_path = firm_db.DB_PATH
        self.previous_hierarchy_db_path = org_hierarchy.DB_PATH
        firm_db.DB_PATH = self.database_path
        org_hierarchy.DB_PATH = self.database_path
        firm_db.init_db()

    def tearDown(self):
        firm_db.DB_PATH = self.previous_firm_db_path
        org_hierarchy.DB_PATH = self.previous_hierarchy_db_path
        self.temp_dir.cleanup()

    def test_snapshot_is_seeded_once_and_relationships_are_valid(self):
        conn = sqlite3.connect(self.database_path)
        try:
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM org_agents").fetchone()[0], 93)
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM org_departments").fetchone()[0], 24)
            self.assertEqual(
                conn.execute("SELECT reports_to FROM org_agents WHERE name = 'Founder Yawar'").fetchone()[0],
                1,
            )
            self.assertGreater(
                conn.execute("SELECT COUNT(*) FROM org_agent_department_links").fetchone()[0],
                0,
            )
            conn.execute(
                "INSERT INTO org_agent_mcp_tools (agent_id, tool_name) VALUES (3, 'test_connector')"
            )
            conn.commit()
        finally:
            conn.close()

        firm_db.init_db()
        conn = sqlite3.connect(self.database_path)
        try:
            self.assertEqual(
                conn.execute(
                    "SELECT tool_name FROM org_agent_mcp_tools WHERE agent_id = 3"
                ).fetchone()[0],
                "test_connector",
            )
            self.assertEqual(conn.execute("PRAGMA foreign_key_check").fetchall(), [])
        finally:
            conn.close()

    def test_agent_can_link_to_a_runtime_bot(self):
        org_hierarchy.seed_initial_org()
        conn = sqlite3.connect(self.database_path)
        try:
            bot_id = conn.execute("SELECT id FROM bots ORDER BY id LIMIT 1").fetchone()[0]
            conn.execute(
                "INSERT INTO org_agent_bot_links (agent_id, bot_id) VALUES (3, ?)",
                (bot_id,),
            )
            conn.commit()
            self.assertEqual(
                conn.execute(
                    "SELECT bot_id FROM org_agent_bot_links WHERE agent_id = 3"
                ).fetchone()[0],
                bot_id,
            )
        finally:
            conn.close()


if __name__ == "__main__":
    unittest.main()
