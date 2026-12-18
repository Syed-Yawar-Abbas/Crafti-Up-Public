import os
import tempfile
import unittest

from fastapi import HTTPException

import app_and_demo
import firm_db
import org_hierarchy


class VoiceRouteAndGuardTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        path = os.path.join(self.temp_dir.name, "test.db")
        self.previous = (app_and_demo.DB_PATH, firm_db.DB_PATH, org_hierarchy.DB_PATH)
        app_and_demo.DB_PATH = firm_db.DB_PATH = org_hierarchy.DB_PATH = path
        app_and_demo.initialize_database()

    def tearDown(self):
        app_and_demo.DB_PATH, firm_db.DB_PATH, org_hierarchy.DB_PATH = self.previous
        os.environ.pop("CRAFTI_ADMIN_TOKEN", None)
        self.temp_dir.cleanup()

    def route(self, text):
        return app_and_demo.preview_voice_route(app_and_demo.VoiceRouteRequest(transcript=text))

    def test_status_request_routes_to_executive_management_without_executing(self):
        result = self.route("give me a status briefing")
        self.assertEqual(result["intent_type"], "STATUS_BRIEFING")
        self.assertFalse(result["executed"])
        self.assertIn("Executive Management", [d["name"] for d in result["departments"]])
        self.assertEqual(app_and_demo.get_recent_commands(), [])

    def test_named_department_is_matched(self):
        names = [d["name"] for d in self.route("ask marketing for a status update")["departments"]]
        self.assertIn("Marketing", names)

    def test_kill_request_routes_to_security_and_finance(self):
        result = self.route("emergency stop now")
        names = [d["name"] for d in result["departments"]]
        self.assertEqual(result["intent_type"], "FIRM_CONTROL")
        self.assertIn("Cybersecurity", names)
        self.assertIn("Finance & Accounts", names)

    def test_admin_token_is_optional_but_enforced_when_set(self):
        app_and_demo.require_admin(None)
        os.environ["CRAFTI_ADMIN_TOKEN"] = "secret"
        with self.assertRaises(HTTPException):
            app_and_demo.require_admin(None)
        with self.assertRaises(HTTPException):
            app_and_demo.require_admin("wrong")
        app_and_demo.require_admin("secret")


if __name__ == "__main__":
    unittest.main()
