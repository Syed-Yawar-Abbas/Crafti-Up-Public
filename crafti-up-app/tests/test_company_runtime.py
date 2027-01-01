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

    def test_child_completion_rolls_up_to_parent_and_project(self):
        created = company_runtime.create_objective("Prepare a launch plan")
        conn = company_runtime.connect()
        try:
            parent_id = created["task_id"]
            child_id = "child-test-task"
            conn.execute(
                "UPDATE company_tasks SET status='WAITING_CHILDREN' WHERE id=?",
                (parent_id,),
            )
            conn.execute(
                """INSERT INTO company_tasks
                   (id,project_id,parent_task_id,title,objective,department,
                    assigned_agent_id,status,created_at,updated_at)
                   VALUES(?,?,?,?,?,?,?,?,?,?)""",
                (child_id, created["project_id"], parent_id, "Research market",
                 "Prepare market research", "Research & Development", None,
                 "DONE", company_runtime.now(), company_runtime.now()),
            )
            company_runtime._refresh_parent_and_project(conn, child_id)
            conn.commit()
            parent = conn.execute(
                "SELECT status FROM company_tasks WHERE id=?", (parent_id,)
            ).fetchone()
            project = conn.execute(
                "SELECT status FROM company_projects WHERE id=?",
                (created["project_id"],),
            ).fetchone()
            self.assertEqual(parent["status"], "DONE")
            self.assertEqual(project["status"], "DONE")
        finally:
            conn.close()

    def test_failed_child_escalates_parent_for_manager_review(self):
        created = company_runtime.create_objective("Prepare a launch plan")
        conn = company_runtime.connect()
        try:
            parent_id = created["task_id"]
            child_id = "blocked-child-task"
            conn.execute(
                "UPDATE company_tasks SET status='WAITING_CHILDREN' WHERE id=?",
                (parent_id,),
            )
            conn.execute(
                """INSERT INTO company_tasks
                   (id,project_id,parent_task_id,title,objective,department,
                    assigned_agent_id,status,created_at,updated_at)
                   VALUES(?,?,?,?,?,?,?,?,?,?)""",
                (child_id, created["project_id"], parent_id, "Research market",
                 "Prepare market research", "Research & Development", None,
                 "BLOCKED", company_runtime.now(), company_runtime.now()),
            )
            company_runtime._refresh_parent_and_project(conn, child_id)
            conn.commit()
            parent = conn.execute(
                "SELECT status FROM company_tasks WHERE id=?", (parent_id,)
            ).fetchone()
            project = conn.execute(
                "SELECT status FROM company_projects WHERE id=?",
                (created["project_id"],),
            ).fetchone()
            self.assertEqual(parent["status"], "NEEDS_MANAGER")
            self.assertEqual(project["status"], "NEEDS_MANAGER")
        finally:
            conn.close()

    def test_workplace_state_reflects_persisted_task_activity(self):
        created = company_runtime.create_objective("Prepare a customer support plan")
        conn = company_runtime.connect()
        try:
            conn.execute(
                "UPDATE company_tasks SET status='RUNNING' WHERE id=?",
                (created["task_id"],),
            )
            conn.commit()
            project = company_runtime.get_project(created["project_id"])
            agent_id = project["tasks"][0]["assigned_agent_id"]
            state = company_runtime.get_workplace_state()
            agent = next(item for item in state["agents"] if item["id"] == agent_id)
            self.assertEqual(agent["task_id"], created["task_id"])
            self.assertEqual(agent["task_status"], "RUNNING")
            self.assertEqual(agent["activity"], "working")
        finally:
            conn.close()

    def test_expired_lease_at_retry_limit_is_blocked(self):
        created = company_runtime.create_objective("Prepare an operations report")
        conn = company_runtime.connect()
        try:
            conn.execute(
                """UPDATE company_tasks
                   SET status='RUNNING',attempts=?,lease_until=0 WHERE id=?""",
                (company_runtime.MAX_ATTEMPTS, created["task_id"]),
            )
            conn.commit()
        finally:
            conn.close()

        self.assertFalse(company_runtime.process_one())
        project = company_runtime.get_project(created["project_id"])
        task = project["tasks"][0]
        self.assertEqual(task["status"], "BLOCKED")
        self.assertIn("maximum attempts", task["error"].lower())
        self.assertEqual(project["project"]["status"], "NEEDS_MANAGER")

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
