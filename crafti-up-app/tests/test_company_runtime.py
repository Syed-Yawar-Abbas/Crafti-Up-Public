import os
import tempfile
import unittest

import company_runtime
import firm_db
import org_hierarchy


class CompanyRuntimeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old_paths = firm_db.DB_PATH, org_hierarchy.DB_PATH
        firm_db.DB_PATH = org_hierarchy.DB_PATH = os.path.join(self.tmp.name, "test.db")
        firm_db.init_db()
        org_hierarchy.seed_initial_org()
        company_runtime.init_runtime()

    def tearDown(self):
        firm_db.DB_PATH, org_hierarchy.DB_PATH = self.old_paths
        self.tmp.cleanup()

    def test_objective_is_persisted_and_assigned_to_executive(self):
        result = company_runtime.create_objective("Build a customer support portal")
        self.assertEqual(result["status"], "QUEUED")
        project = company_runtime.get_project(result["project_id"])
        self.assertEqual(len(project["tasks"]), 1)
        self.assertEqual(project["tasks"][0]["status"], "QUEUED")
        self.assertEqual(project["tasks"][0]["department"], "Executive Management")
        self.assertEqual(project["events"][0]["event_type"], "OBJECTIVE_ACCEPTED")

    def test_delegation_must_follow_direct_reporting_tier(self):
        self.assertEqual(company_runtime._delegation_tier("Executive"), "Director")
        self.assertEqual(company_runtime._delegation_tier("Director"), "Lead")
        self.assertEqual(company_runtime._delegation_tier("Lead"), "Mid")
        self.assertIsNone(company_runtime._delegation_tier("Mid"))
        self.assertEqual(
            company_runtime._delegation_tier("Director", "team lead"), "Lead"
        )
        self.assertIsNone(
            company_runtime._delegation_tier("Director", "specialist")
        )
        self.assertIsNone(
            company_runtime._delegation_tier("Director", "unregistered role")
        )

    def test_empty_objective_is_rejected(self):
        with self.assertRaises(ValueError):
            company_runtime.create_objective("   ")

    def test_model_is_not_called_without_server_secret(self):
        old = os.environ.pop("GEMINI_API_KEY", None)
        old_google = os.environ.pop("GOOGLE_API_KEY", None)
        try:
            with self.assertRaisesRegex(RuntimeError, "Configure GEMINI_API_KEY"):
                company_runtime._call_gemini("system", "prompt")
        finally:
            if old is not None:
                os.environ["GEMINI_API_KEY"] = old
            if old_google is not None:
                os.environ["GOOGLE_API_KEY"] = old_google


if __name__ == "__main__":
    unittest.main()
