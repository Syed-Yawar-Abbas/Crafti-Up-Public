import os
import tempfile
import unittest

import company_runtime
from unittest.mock import patch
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

    def test_boardroom_meeting_persists_attendees_statements_and_decision(self):
        with company_runtime.connect() as conn:
            director = conn.execute(
                "SELECT id FROM org_agents WHERE tier='Director' ORDER BY id LIMIT 1"
            ).fetchone()
        self.assertIsNotNone(director)
        meeting = company_runtime.create_meeting(
            "Customer launch review", "Review launch readiness and identify risks."
        )
        meeting_id = meeting["meeting"]["id"]
        self.assertEqual(meeting["meeting"]["status"], "IN_PROGRESS")
        self.assertTrue(any(p["tier"] == "Executive" for p in meeting["participants"]))
        self.assertTrue(any(p["id"] == director["id"] for p in meeting["participants"]))
        with patch.object(
            company_runtime, "_call_gemini",
            return_value='{"statement":"I recommend a staged launch after support coverage is confirmed."}'
        ):
            spoken = company_runtime.generate_meeting_statement(meeting_id, director["id"])
        message = next(m for m in spoken["messages"] if m["agent_id"] == director["id"])
        self.assertIn("staged launch", message["content"])
        self.assertEqual(
            next(p for p in spoken["participants"] if p["id"] == director["id"])["status"],
            "SPOKEN",
        )
        closed = company_runtime.record_meeting_decision(
            meeting_id, "Proceed only after the support coverage checklist is signed off.", "DEFERRED"
        )
        self.assertEqual(closed["meeting"]["status"], "CLOSED")
        self.assertEqual(closed["decision"]["outcome"], "DEFERRED")

    def test_boardroom_rejects_non_director_attendee(self):
        with company_runtime.connect() as conn:
            mid = conn.execute(
                "SELECT id FROM org_agents WHERE tier='Mid' ORDER BY id LIMIT 1"
            ).fetchone()
        if mid:
            with self.assertRaisesRegex(ValueError, "active Director"):
                company_runtime.create_meeting("Invalid attendee", "Test", [mid["id"]])

    def test_workplace_places_real_meeting_participants_in_boardroom(self):
        meeting = company_runtime.create_meeting("Weekly leadership", "Review active priorities.")
        state = company_runtime.get_workplace_state()
        chair = next(a for a in state["agents"] if a["tier"] == "Executive")
        self.assertEqual(chair["activity"], "in_meeting")
        self.assertEqual(chair["active_meeting_id"], meeting["meeting"]["id"])

    def _create_reviewable_task(self, status="REVIEW_PENDING"):
        created=company_runtime.create_objective("Prepare a customer onboarding plan")
        with company_runtime.connect() as conn:
            employee=conn.execute(
                "SELECT id,reports_to FROM org_agents WHERE tier='Mid' AND reports_to IS NOT NULL ORDER BY id LIMIT 1"
            ).fetchone()
            self.assertIsNotNone(employee)
            conn.execute(
                """UPDATE company_tasks SET assigned_agent_id=?,status=?,result_json=?
                   WHERE id=?""",
                (employee["id"],status,
                 '{"assessment":"Requirements reviewed","deliverable":"A staged onboarding plan with owners, milestones, and risks.","status":"DONE","delegation":[]}',
                 created["task_id"])
            )
            conn.commit()
        return created["task_id"],int(employee["id"]),int(employee["reports_to"])

    def test_direct_manager_can_approve_work_and_close_review(self):
        task_id,employee_id,manager_id=self._create_reviewable_task()
        with patch.object(company_runtime,"_call_gemini",
                          return_value='{"verdict":"APPROVED","feedback":"The deliverable meets the assignment and identifies owners and risks."}'):
            result=company_runtime.review_task(task_id,manager_id)
        self.assertEqual(result["task"]["status"],"DONE")
        self.assertEqual(result["reviews"][0]["verdict"],"APPROVED")
        self.assertEqual(result["reviews"][0]["reviewer_agent_id"],manager_id)

    def test_manager_can_return_work_for_employee_rework(self):
        task_id,employee_id,manager_id=self._create_reviewable_task()
        with patch.object(company_runtime,"_call_gemini",
                          return_value='{"verdict":"RETURNED","feedback":"Add measurable milestones and named owners."}'):
            result=company_runtime.review_task(task_id,manager_id)
        self.assertEqual(result["task"]["status"],"REWORK")
        self.assertIn("measurable milestones",result["task"]["error"])
        self.assertEqual(result["reviews"][0]["verdict"],"RETURNED")

    def test_only_direct_manager_can_review_employee_work(self):
        task_id,employee_id,manager_id=self._create_reviewable_task()
        with company_runtime.connect() as conn:
            other=conn.execute(
                "SELECT id FROM org_agents WHERE id<>? ORDER BY id LIMIT 1",(manager_id,)
            ).fetchone()
        with self.assertRaisesRegex(ValueError,"direct manager"):
            company_runtime.review_task(task_id,int(other["id"]))

    def test_review_queue_contains_only_submitted_work(self):
        task_id,employee_id,manager_id=self._create_reviewable_task()
        queue=company_runtime.get_review_queue()
        self.assertEqual(len(queue),1)
        self.assertEqual(queue[0]["task_id"],task_id)
        self.assertEqual(queue[0]["reviewer_id"],manager_id)
        self.assertIn("deliverable",queue[0]["work_product"])

    def test_worker_submits_done_deliverable_for_review_instead_of_marking_it_done(self):
        created=company_runtime.create_objective("Prepare a customer onboarding plan")
        response='{"assessment":"Plan prepared","deliverable":"A clear onboarding plan with steps, owners, and risks.","status":"DONE","delegation":[]}'
        with patch.object(company_runtime,"_call_gemini",return_value=response):
            self.assertTrue(company_runtime.process_one())
        project=company_runtime.get_project(created["project_id"])
        self.assertEqual(project["tasks"][0]["status"],"REVIEW_PENDING")
        self.assertEqual(project["events"][-1]["event_type"],"SUBMITTED_FOR_REVIEW")

    def test_worker_can_process_returned_rework_task(self):
        task_id,employee_id,manager_id=self._create_reviewable_task(status="REWORK")
        response='{"assessment":"Corrections completed","deliverable":"Updated plan with measurable milestones, owners, and risks.","status":"DONE","delegation":[]}'
        with patch.object(company_runtime,"_call_gemini",return_value=response):
            self.assertTrue(company_runtime.process_one())
        result=company_runtime.get_task_review(task_id)
        self.assertEqual(result["task"]["status"],"REVIEW_PENDING")

    def test_executive_deliverable_requires_human_owner_review(self):
        created=company_runtime.create_objective("Prepare an executive strategy")
        with company_runtime.connect() as conn:
            conn.execute(
                "UPDATE company_tasks SET status='REVIEW_PENDING',result_json=? WHERE id=?",
                ('{"assessment":"Strategy prepared","deliverable":"A strategy with objectives, risks, and measurable milestones."}',created["task_id"])
            )
            conn.commit()
        queue=company_runtime.get_review_queue()
        self.assertEqual(queue[0]["reviewer_name"],"Company Owner / Operator")
        self.assertIsNone(queue[0]["reviewer_id"])
        with patch.object(company_runtime,"_call_gemini",
                          return_value='{"verdict":"APPROVED","feedback":"The executive deliverable is complete for owner sign-off."}'):
            result=company_runtime.review_task(created["task_id"],None)
        self.assertEqual(result["task"]["status"],"DONE")
        self.assertEqual(result["reviews"][0]["reviewer_name"],"Company Owner / Operator")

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
