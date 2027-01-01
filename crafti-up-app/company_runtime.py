"""Durable, model-backed company objective and task runtime.

This module is deliberately honest about its scope: it plans and reasons with a
real Gemini model and persists assignments/results. It does not pretend that
text generation is an email, phone call, social post, code change, or other
external action. Those require separately authorised tool adapters.
"""
from __future__ import annotations

import json
import logging
import os
import sqlite3
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timezone
from typing import Any

import firm_db

MODEL = os.getenv("CRAFTI_COMPANY_MODEL", "gemini-2.5-flash")
API_ROOT = "https://generativelanguage.googleapis.com/v1beta/models"
LEASE_SECONDS = 180
MAX_ATTEMPTS = 3
logger = logging.getLogger(__name__)


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(firm_db.DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA busy_timeout=15000")
    return conn


def init_runtime() -> None:
    with firm_db.write_lock:
        conn = connect()
        try:
            conn.executescript("""
            CREATE TABLE IF NOT EXISTS company_projects (
                id TEXT PRIMARY KEY,
                objective TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'QUEUED',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS company_tasks (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL REFERENCES company_projects(id) ON DELETE CASCADE,
                parent_task_id TEXT REFERENCES company_tasks(id) ON DELETE CASCADE,
                title TEXT NOT NULL,
                objective TEXT NOT NULL,
                department TEXT,
                assigned_agent_id INTEGER REFERENCES org_agents(id),
                status TEXT NOT NULL DEFAULT 'QUEUED',
                priority INTEGER NOT NULL DEFAULT 50,
                attempts INTEGER NOT NULL DEFAULT 0,
                lease_until REAL,
                result_json TEXT,
                error TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS company_meetings (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                objective TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'IN_PROGRESS',
                created_at TEXT NOT NULL,
                closed_at TEXT
            );
            CREATE TABLE IF NOT EXISTS company_meeting_participants (
                meeting_id TEXT NOT NULL REFERENCES company_meetings(id) ON DELETE CASCADE,
                agent_id INTEGER NOT NULL REFERENCES org_agents(id),
                status TEXT NOT NULL DEFAULT 'ATTENDING',
                PRIMARY KEY (meeting_id, agent_id)
            );
            CREATE TABLE IF NOT EXISTS company_meeting_messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                meeting_id TEXT NOT NULL REFERENCES company_meetings(id) ON DELETE CASCADE,
                agent_id INTEGER NOT NULL REFERENCES org_agents(id),
                message_type TEXT NOT NULL DEFAULT 'STATEMENT',
                content TEXT NOT NULL,
                created_at TEXT NOT NULL,
                UNIQUE(meeting_id,agent_id,message_type)
            );
            CREATE TABLE IF NOT EXISTS company_meeting_decisions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                meeting_id TEXT NOT NULL UNIQUE REFERENCES company_meetings(id) ON DELETE CASCADE,
                outcome TEXT NOT NULL CHECK (outcome IN ('APPROVED','REJECTED','DEFERRED')),
                decision TEXT NOT NULL,
                decided_by_agent_id INTEGER REFERENCES org_agents(id),
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS company_task_reviews (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_id TEXT NOT NULL REFERENCES company_tasks(id) ON DELETE CASCADE,
                reviewer_agent_id INTEGER REFERENCES org_agents(id),
                reviewer_label TEXT NOT NULL DEFAULT 'Manager',
                verdict TEXT NOT NULL CHECK (verdict IN ('APPROVED','RETURNED')),
                feedback TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_company_task_reviews_task
                ON company_task_reviews(task_id, id DESC);
            CREATE INDEX IF NOT EXISTS idx_company_tasks_claim
                ON company_tasks(status, priority DESC, created_at);
            CREATE INDEX IF NOT EXISTS idx_company_tasks_project
                ON company_tasks(project_id, created_at);
            CREATE TABLE IF NOT EXISTS company_task_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_id TEXT NOT NULL REFERENCES company_tasks(id) ON DELETE CASCADE,
                event_type TEXT NOT NULL,
                actor_agent_id INTEGER,
                detail_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL
            );
            """)
            conn.commit()
        finally:
            conn.close()


def _event(conn: sqlite3.Connection, task_id: str, event_type: str,
           actor_id: int | None = None, detail: dict[str, Any] | None = None) -> None:
    conn.execute(
        "INSERT INTO company_task_events(task_id,event_type,actor_agent_id,detail_json,created_at) VALUES(?,?,?,?,?)",
        (task_id, event_type, actor_id, json.dumps(detail or {}, ensure_ascii=False), now()),
    )


def create_objective(objective: str) -> dict[str, Any]:
    objective = objective.strip()
    if not objective or len(objective) > 12000:
        raise ValueError("Objective must contain 1–12000 characters.")
    init_runtime()
    project_id, task_id = str(uuid.uuid4()), str(uuid.uuid4())
    stamp = now()
    with firm_db.write_lock:
        conn = connect()
        try:
            ceo = conn.execute(
                "SELECT id FROM org_agents WHERE tier='Executive' ORDER BY id LIMIT 1"
            ).fetchone()
            if not ceo:
                raise RuntimeError("No executive agent is registered in the organisation.")
            conn.execute(
                "INSERT INTO company_projects(id,objective,status,created_at,updated_at) VALUES(?,?,'QUEUED',?,?)",
                (project_id, objective, stamp, stamp),
            )
            conn.execute(
                """INSERT INTO company_tasks
                   (id,project_id,title,objective,department,assigned_agent_id,status,created_at,updated_at)
                   VALUES(?,?,?,?,?,?,'QUEUED',?,?)""",
                (task_id, project_id, "Company objective: " + objective[:120],
                 objective, "Executive Management", ceo["id"], stamp, stamp),
            )
            _event(conn, task_id, "OBJECTIVE_ACCEPTED", ceo["id"], {"project_id": project_id})
            conn.commit()
        finally:
            conn.close()
    return {"project_id": project_id, "task_id": task_id, "status": "QUEUED"}


def _call_gemini(system: str, prompt: str) -> str:
    key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
    if not key:
        raise RuntimeError("Configure GEMINI_API_KEY (or GOOGLE_API_KEY) in the server environment before enabling model execution.")
    url = f"{API_ROOT}/{MODEL}:generateContent?key={key}"
    body = {
        "system_instruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.35, "responseMimeType": "application/json"},
    }
    request = urllib.request.Request(
        url, data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"}, method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=75) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read(1200).decode("utf-8", "replace")
        raise RuntimeError(f"Gemini returned HTTP {exc.code}: {detail}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Gemini connection failed: {exc.reason}") from exc
    parts = payload.get("candidates", [{}])[0].get("content", {}).get("parts", [])
    text = "".join(part.get("text", "") for part in parts).strip()
    if not text:
        raise RuntimeError("Gemini returned no usable content.")
    return text


def _agent_context(conn: sqlite3.Connection, agent_id: int) -> dict[str, Any]:
    row = conn.execute(
        """SELECT a.id,a.name,a.role,a.tier,a.department_id,d.name AS department,
                  a.reports_to,a.status,s.technical,s.comms,s.compliance,s.tags_json,
                  m.name AS manager_name,m.role AS manager_role
           FROM org_agents a JOIN org_departments d ON d.id=a.department_id
           LEFT JOIN org_agent_skills s ON s.agent_id=a.id
           LEFT JOIN org_agents m ON m.id=a.reports_to WHERE a.id=?""",
        (agent_id,),
    ).fetchone()
    if not row:
        raise RuntimeError("Assigned employee no longer exists.")
    return dict(row)


def _parse_json(text: str) -> dict[str, Any]:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.split("\n", 1)[1].rsplit("```", 1)[0].strip()
    data = json.loads(cleaned)
    if not isinstance(data, dict):
        raise RuntimeError("Model response must be a JSON object.")
    return data


def _delegation_tier(manager_tier: str, required_role: str = "") -> str | None:
    """Return the only tier this manager may directly delegate to."""
    next_tier = {"Executive": "Director", "Director": "Lead", "Lead": "Mid"}
    role_map = {
        "director": "Director",
        "department director": "Director",
        "lead": "Lead",
        "team lead": "Lead",
        "employee": "Mid",
        "specialist": "Mid",
        "mid": "Mid",
    }
    if required_role:
        requested = role_map.get(required_role.strip().lower())
        if not requested:
            return None
        return requested if requested == next_tier.get(manager_tier) else None
    return next_tier.get(manager_tier)


def _refresh_parent_and_project(conn: sqlite3.Connection, task_id: str) -> None:
    """Propagate terminal child outcomes to waiting parents and project status."""
    terminal = {"DONE", "BLOCKED", "NEEDS_MANAGER"}
    current = conn.execute(
        "SELECT id,parent_task_id,project_id FROM company_tasks WHERE id=?",
        (task_id,),
    ).fetchone()
    if not current:
        return

    parent_id = current["parent_task_id"]
    while parent_id:
        parent = conn.execute(
            "SELECT id,status,project_id,parent_task_id FROM company_tasks WHERE id=?", (parent_id,)
        ).fetchone()
        if not parent or parent["status"] != "WAITING_CHILDREN":
            break
        children = conn.execute(
            "SELECT status FROM company_tasks WHERE parent_task_id=?", (parent_id,)
        ).fetchall()
        statuses = [row["status"] for row in children]
        if not statuses or any(status not in terminal for status in statuses):
            break
        parent_status = "REVIEW_PENDING" if all(status == "DONE" for status in statuses) else "NEEDS_MANAGER"
        conn.execute(
            "UPDATE company_tasks SET status=?,updated_at=? WHERE id=?",
            (parent_status, now(), parent_id),
        )
        _event(conn, parent_id, "CHILDREN_REVIEWED", None,
               {"child_statuses": statuses, "parent_status": parent_status})
        parent_id = parent["parent_task_id"]

    project_id = current["project_id"]
    rows = conn.execute(
        "SELECT status FROM company_tasks WHERE project_id=?", (project_id,)
    ).fetchall()
    statuses = [row["status"] for row in rows]
    if statuses and all(status in terminal for status in statuses):
        project_status = "DONE" if all(status == "DONE" for status in statuses) else "NEEDS_MANAGER"
        conn.execute(
            "UPDATE company_projects SET status=?,updated_at=? WHERE id=?",
            (project_status, now(), project_id),
        )
    else:
        conn.execute(
            "UPDATE company_projects SET status='IN_PROGRESS',updated_at=? WHERE id=?",
            (now(), project_id),
        )


def process_one() -> bool:
    """Claim and process one task. Safe for multiple worker processes via lease."""
    init_runtime()
    stamp = time.time()
    with firm_db.write_lock:
        conn = connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            exhausted = conn.execute(
                """SELECT id,assigned_agent_id FROM company_tasks
                   WHERE attempts>=? AND (
                       status IN ('QUEUED','REWORK') OR (status='RUNNING' AND lease_until < ?)
                   )""",
                (MAX_ATTEMPTS, stamp),
            ).fetchall()
            for stale in exhausted:
                conn.execute(
                    """UPDATE company_tasks SET status='BLOCKED',
                       error='Worker lease expired after maximum attempts',
                       lease_until=NULL,updated_at=? WHERE id=?""",
                    (now(), stale["id"]),
                )
                _event(conn, stale["id"], "TASK_BLOCKED", stale["assigned_agent_id"],
                       {"reason": "maximum_attempts_exhausted"})
                _refresh_parent_and_project(conn, stale["id"])
            row = conn.execute(
                """SELECT * FROM company_tasks
                   WHERE (status IN ('QUEUED','REWORK') AND attempts<?)
                      OR (status='RUNNING' AND lease_until < ? AND attempts<?)
                   ORDER BY priority DESC, created_at LIMIT 1""",
                (MAX_ATTEMPTS, stamp, MAX_ATTEMPTS),
            ).fetchone()
            if not row:
                conn.commit()
                return False
            task = dict(row)
            attempt_number = int(task.get("attempts") or 0) + 1
            conn.execute(
                """UPDATE company_tasks SET status='RUNNING',lease_until=?,
                   attempts=attempts+1,updated_at=? WHERE id=?""",
                (stamp + LEASE_SECONDS, now(), task["id"]),
            )
            _event(conn, task["id"], "TASK_CLAIMED", task["assigned_agent_id"])
            conn.commit()
            agent = _agent_context(conn, task["assigned_agent_id"])
        finally:
            conn.close()

    system = (
        "You are an employee in a real organisation. Think independently using your "
        "professional expertise. Respect your job title, department and reporting line. "
        "Do not claim to have used tools, contacted people, changed files, sent messages, "
        "published content, or completed external actions unless a tool result is supplied. "
        "Return JSON only with keys: assessment, deliverable, status, delegation. "
        "status must be one of DONE, NEEDS_MANAGER, BLOCKED. delegation is an array of "
        "objects with title, objective, department, and required_role. Only delegate work "
        "that belongs to a real department and is necessary for the objective."
    )
    prompt = json.dumps({
        "employee": {k: agent.get(k) for k in (
            "name", "role", "tier", "department", "manager_name", "manager_role",
            "technical", "comms", "compliance", "tags_json"
        )},
        "assignment": {"title": task["title"], "objective": task["objective"]},
        "company_rule": "You may recommend external actions, but cannot claim they happened.",
        "output_expectation": "Produce a useful work product, identify assumptions and blockers, and delegate concrete subtasks when needed."
    }, ensure_ascii=False)
    try:
        result = _parse_json(_call_gemini(system, prompt))
        status = result.get("status", "BLOCKED")
        if status not in {"DONE", "NEEDS_MANAGER", "BLOCKED"}:
            raise RuntimeError("Model returned an unsupported task status.")
        delegations = result.get("delegation", [])
        if not isinstance(delegations, list) or len(delegations) > 12:
            raise RuntimeError("Model returned an invalid delegation list.")
        created_children: list[str] = []
        with firm_db.write_lock:
            conn = connect()
            try:
                conn.execute("BEGIN IMMEDIATE")
                for item in delegations:
                    if not isinstance(item, dict):
                        continue
                    title = str(item.get("title", "")).strip()[:180]
                    objective = str(item.get("objective", "")).strip()[:5000]
                    department = str(item.get("department", "")).strip()[:120]
                    if not title or not objective or not department:
                        continue
                    target_tier = _delegation_tier(
                        agent["tier"], str(item.get("required_role", ""))
                    )
                    if not target_tier:
                        continue
                    assignee = conn.execute(
                        """SELECT a.id FROM org_agents a JOIN org_departments d
                           ON d.id=a.department_id
                           WHERE lower(d.name)=lower(?) AND a.reports_to=?
                             AND a.tier=? AND lower(a.status) NOT IN ('paused','inactive','disabled')
                           ORDER BY a.id LIMIT 1""",
                        (department, agent["id"], target_tier),
                    ).fetchone()
                    if not assignee:
                        continue
                    child_id = str(uuid.uuid4())
                    conn.execute(
                        """INSERT INTO company_tasks
                           (id,project_id,parent_task_id,title,objective,department,assigned_agent_id,
                            status,priority,created_at,updated_at)
                           VALUES(?,?,?,?,?,?,?,'QUEUED',50,?,?)""",
                        (child_id, task["project_id"], task["id"], title, objective,
                         department, assignee["id"], now(), now()),
                    )
                    _event(conn, child_id, "DELEGATED", agent["id"], {"parent_task_id": task["id"]})
                    created_children.append(child_id)
                final_status = "WAITING_CHILDREN" if created_children else (
                    "REVIEW_PENDING" if status == "DONE" else status
                )
                conn.execute(
                    """UPDATE company_tasks SET status=?,result_json=?,error=NULL,
                       lease_until=NULL,updated_at=? WHERE id=?""",
                    (final_status, json.dumps(result, ensure_ascii=False), now(), task["id"]),
                )
                _event(conn, task["id"],
                       "SUBMITTED_FOR_REVIEW" if final_status == "REVIEW_PENDING" else "MODEL_RESULT",
                       agent["id"], {"status": final_status, "children": created_children})
                if not created_children:
                    _refresh_parent_and_project(conn, task["id"])
                else:
                    conn.execute(
                        "UPDATE company_projects SET status='IN_PROGRESS',updated_at=? WHERE id=?",
                        (now(), task["project_id"]),
                    )
                conn.commit()
            finally:
                conn.close()
        return True
    except Exception as exc:
        with firm_db.write_lock:
            conn = connect()
            try:
                retry = attempt_number < MAX_ATTEMPTS
                next_status = "QUEUED" if retry else "BLOCKED"
                conn.execute(
                    """UPDATE company_tasks SET status=?,error=?,lease_until=NULL,
                       updated_at=? WHERE id=?""",
                    (next_status, str(exc)[:2000], now(), task["id"]),
                )
                _event(
                    conn, task["id"],
                    "TASK_RETRY_SCHEDULED" if retry else "TASK_BLOCKED",
                    agent.get("id") if agent else None,
                    {"attempt": attempt_number, "max_attempts": MAX_ATTEMPTS,
                     "error": str(exc)[:1000]},
                )
                if not retry:
                    _refresh_parent_and_project(conn, task["id"])
                conn.commit()
            finally:
                conn.close()
        return True


def get_project(project_id: str) -> dict[str, Any]:
    init_runtime()
    conn = connect()
    try:
        project = conn.execute("SELECT * FROM company_projects WHERE id=?", (project_id,)).fetchone()
        if not project:
            raise KeyError(project_id)
        tasks = conn.execute(
            """SELECT t.*,a.name AS agent_name,a.role AS agent_role
               FROM company_tasks t LEFT JOIN org_agents a ON a.id=t.assigned_agent_id
               WHERE t.project_id=? ORDER BY t.created_at,t.id""",
            (project_id,),
        ).fetchall()
        events = conn.execute(
            """SELECT e.* FROM company_task_events e JOIN company_tasks t ON t.id=e.task_id
               WHERE t.project_id=? ORDER BY e.id""", (project_id,)
        ).fetchall()
        return {"project": dict(project), "tasks": [dict(x) for x in tasks],
                "events": [dict(x) for x in events]}
    finally:
        conn.close()


def get_review_queue() -> list[dict[str, Any]]:
    """Return submitted work awaiting its assigned employee's direct manager."""
    init_runtime()
    conn = connect()
    try:
        rows = conn.execute(
            """SELECT t.id AS task_id,t.title,t.objective,t.department,t.status,
                      t.result_json,t.updated_at,a.id AS employee_id,a.name AS employee_name,
                      a.role AS employee_role,a.tier AS employee_tier,m.id AS reviewer_id,
                      COALESCE(m.name,'Company Owner / Operator') AS reviewer_name,
                      COALESCE(m.role,'Human owner approval') AS reviewer_role,
                      COALESCE(m.tier,'Owner') AS reviewer_tier
               FROM company_tasks t
               JOIN org_agents a ON a.id=t.assigned_agent_id
               LEFT JOIN org_agents m ON m.id=a.reports_to
               WHERE t.status='REVIEW_PENDING'
               ORDER BY t.updated_at,t.created_at"""
        ).fetchall()
        output=[]
        for row in rows:
            item=dict(row)
            try:
                item["work_product"]=_parse_json(item.pop("result_json") or "{}")
            except (ValueError, TypeError, RuntimeError):
                item["work_product"]={"raw":item.pop("result_json",None)}
            output.append(item)
        return output
    finally:
        conn.close()


def review_task(task_id: str, reviewer_agent_id: int | None) -> dict[str, Any]:
    """Independent manager review. Only the direct manager can approve or return work."""
    init_runtime()
    with firm_db.write_lock:
        conn=connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            task=conn.execute(
                """SELECT t.*,a.id AS employee_id,a.name AS employee_name,
                          a.role AS employee_role,a.tier AS employee_tier,
                          a.reports_to,m.id AS manager_id
                   FROM company_tasks t
                   JOIN org_agents a ON a.id=t.assigned_agent_id
                   LEFT JOIN org_agents m ON m.id=a.reports_to
                   WHERE t.id=?""",(task_id,)
            ).fetchone()
            if not task:
                raise KeyError(task_id)
            if task["status"]!="REVIEW_PENDING":
                raise ValueError("This task is not awaiting review.")
            if task["manager_id"] is None:
                if task["employee_tier"]!="Executive" or reviewer_agent_id is not None:
                    raise ValueError("This employee has no eligible direct manager reviewer.")
                reviewer_label="Company Owner / Operator"
                manager={"name":reviewer_label,"role":"Human owner approval","tier":"Owner"}
            else:
                if reviewer_agent_id is None or int(task["manager_id"])!=int(reviewer_agent_id):
                    raise ValueError("Only the employee's direct manager may review this work.")
                if task["employee_id"]==reviewer_agent_id:
                    raise ValueError("Employees cannot review their own work.")
                reviewer_label="Direct manager"
                manager=_agent_context(conn,reviewer_agent_id)
            work_product=_parse_json(task["result_json"] or "{}")
            employee=dict(task)
            review_count=conn.execute(
                "SELECT COUNT(*) FROM company_task_reviews WHERE task_id=?",(task_id,)
            ).fetchone()[0]
            if review_count>=MAX_ATTEMPTS:
                raise ValueError("This task has reached its review limit and requires manual intervention.")
            conn.commit()
        finally:
            conn.close()

    system=(
        "You are an independent quality reviewer and the direct manager of the employee. "
        "Evaluate the submitted deliverable against the assignment. Do not approve unsupported "
        "claims, missing evidence, incomplete requirements, or claims of external actions without "
        "tool evidence. Return JSON only with verdict (APPROVED or RETURNED) and feedback. "
        "Use RETURNED when corrections are needed. Be specific and actionable. Feedback under 180 words."
    )
    prompt=json.dumps({
        "assignment":{"title":task["title"],"objective":task["objective"]},
        "employee":{"name":employee["employee_name"],"role":employee["employee_role"],
                    "tier":employee["employee_tier"]},
        "reviewer":{"name":manager["name"],"role":manager["role"],"tier":manager["tier"]},
        "submitted_work":work_product,
    },ensure_ascii=False)
    result=_parse_json(_call_gemini(system,prompt))
    verdict=str(result.get("verdict","")).strip().upper()
    feedback=str(result.get("feedback","")).strip()
    if verdict not in {"APPROVED","RETURNED"} or not feedback or len(feedback)>3000:
        raise RuntimeError("Reviewer model returned an invalid verdict or feedback.")
    with firm_db.write_lock:
        conn=connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            current=conn.execute("SELECT status FROM company_tasks WHERE id=?",(task_id,)).fetchone()
            if not current or current["status"]!="REVIEW_PENDING":
                raise ValueError("This task changed while review was in progress.")
            conn.execute(
                """INSERT INTO company_task_reviews
                   (task_id,reviewer_agent_id,reviewer_label,verdict,feedback,created_at)
                   VALUES(?,?,?,?,?,?)""",
                (task_id,reviewer_agent_id,reviewer_label,verdict,feedback,now())
            )
            next_status="DONE" if verdict=="APPROVED" else "REWORK"
            conn.execute(
                "UPDATE company_tasks SET status=?,error=?,updated_at=? WHERE id=?",
                (next_status,None if verdict=="APPROVED" else feedback,now(),task_id)
            )
            _event(conn,task_id,"WORK_APPROVED" if verdict=="APPROVED" else "WORK_RETURNED",
                   reviewer_agent_id,{"feedback":feedback})
            if verdict=="APPROVED":
                _refresh_parent_and_project(conn,task_id)
            else:
                conn.execute("UPDATE company_projects SET status='IN_PROGRESS',updated_at=? WHERE id=?",
                             (now(),task["project_id"]))
            conn.commit()
        finally:
            conn.close()
    return get_task_review(task_id)


def get_task_review(task_id: str) -> dict[str, Any]:
    init_runtime()
    conn=connect()
    try:
        task=conn.execute(
            """SELECT t.id,t.title,t.status,t.error,t.result_json,t.project_id,
                      a.name AS employee_name,a.role AS employee_role
               FROM company_tasks t LEFT JOIN org_agents a ON a.id=t.assigned_agent_id
               WHERE t.id=?""",(task_id,)
        ).fetchone()
        if not task:
            raise KeyError(task_id)
        reviews=conn.execute(
            """SELECT r.id,r.verdict,r.feedback,r.created_at,
                      a.id AS reviewer_agent_id,COALESCE(a.name,r.reviewer_label) AS reviewer_name,
                      COALESCE(a.role,r.reviewer_label) AS reviewer_role
               FROM company_task_reviews r LEFT JOIN org_agents a ON a.id=r.reviewer_agent_id
               WHERE r.task_id=? ORDER BY r.id""",(task_id,)
        ).fetchall()
        return {"task":dict(task),"reviews":[dict(row) for row in reviews]}
    finally:
        conn.close()


def create_meeting(title: str, objective: str, participant_ids: list[int] | None = None) -> dict[str, Any]:
    """Create a persisted executive meeting with validated direct-report attendees."""
    title, objective = title.strip(), objective.strip()
    if not title or len(title) > 200:
        raise ValueError("Meeting title must contain 1–200 characters.")
    if not objective or len(objective) > 6000:
        raise ValueError("Meeting objective must contain 1–6000 characters.")
    init_runtime()
    meeting_id, stamp = str(uuid.uuid4()), now()
    with firm_db.write_lock:
        conn = connect()
        try:
            ceo = conn.execute(
                "SELECT id FROM org_agents WHERE tier='Executive' ORDER BY id LIMIT 1"
            ).fetchone()
            if not ceo:
                raise RuntimeError("No executive chair is registered.")
            direct_reports = conn.execute(
                """SELECT id FROM org_agents
                   WHERE reports_to=? AND tier='Director'
                     AND lower(status) NOT IN ('paused','inactive','disabled') ORDER BY id""",
                (ceo["id"],),
            ).fetchall()
            eligible = {int(row["id"]) for row in direct_reports}
            selected = sorted(set(int(value) for value in participant_ids)) if participant_ids is not None else sorted(eligible)
            invalid = [value for value in selected if value not in eligible]
            if invalid:
                raise ValueError("Every attendee must be an active Director reporting directly to the Executive chair.")
            attendee_ids = [int(ceo["id"]), *selected]
            placeholders = ",".join("?" for _ in attendee_ids)
            already_booked = conn.execute(
                f"""SELECT m.title FROM company_meetings m
                    JOIN company_meeting_participants p ON p.meeting_id=m.id
                    WHERE m.status='IN_PROGRESS' AND p.agent_id IN ({placeholders})
                    LIMIT 1""",
                attendee_ids,
            ).fetchone()
            if already_booked:
                raise ValueError("One or more selected employees are already attending an active meeting.")
            conn.execute(
                "INSERT INTO company_meetings(id,title,objective,status,created_at) VALUES(?,?,?,'IN_PROGRESS',?)",
                (meeting_id, title, objective, stamp),
            )
            conn.execute(
                "INSERT INTO company_meeting_participants(meeting_id,agent_id,status) VALUES(?,?,'ATTENDING')",
                (meeting_id, ceo["id"]),
            )
            conn.executemany(
                "INSERT INTO company_meeting_participants(meeting_id,agent_id,status) VALUES(?,?,'ATTENDING')",
                [(meeting_id, agent_id) for agent_id in selected],
            )
            conn.commit()
        finally:
            conn.close()
    return get_meeting(meeting_id)


def get_meeting(meeting_id: str) -> dict[str, Any]:
    init_runtime()
    conn = connect()
    try:
        meeting = conn.execute("SELECT * FROM company_meetings WHERE id=?", (meeting_id,)).fetchone()
        if not meeting:
            raise KeyError(meeting_id)
        participants = conn.execute(
            """SELECT a.id,a.name,a.role,a.tier,d.name AS department,p.status
               FROM company_meeting_participants p
               JOIN org_agents a ON a.id=p.agent_id
               JOIN org_departments d ON d.id=a.department_id
               WHERE p.meeting_id=? ORDER BY a.tier,a.id""",
            (meeting_id,),
        ).fetchall()
        messages = conn.execute(
            """SELECT m.id,m.agent_id,a.name AS agent_name,a.role AS agent_role,
                      m.message_type,m.content,m.created_at
               FROM company_meeting_messages m JOIN org_agents a ON a.id=m.agent_id
               WHERE m.meeting_id=? ORDER BY m.id""",
            (meeting_id,),
        ).fetchall()
        decision = conn.execute(
            "SELECT * FROM company_meeting_decisions WHERE meeting_id=?", (meeting_id,)
        ).fetchone()
        return {
            "meeting": dict(meeting),
            "participants": [dict(row) for row in participants],
            "messages": [dict(row) for row in messages],
            "decision": dict(decision) if decision else None,
        }
    finally:
        conn.close()


def get_active_meeting() -> dict[str, Any] | None:
    init_runtime()
    conn = connect()
    try:
        row = conn.execute(
            "SELECT id FROM company_meetings WHERE status='IN_PROGRESS' ORDER BY created_at DESC LIMIT 1"
        ).fetchone()
        meeting_id = row["id"] if row else None
    finally:
        conn.close()
    return get_meeting(meeting_id) if meeting_id else None


def generate_meeting_statement(meeting_id: str, agent_id: int) -> dict[str, Any]:
    """Ask one invited employee for a role-grounded contribution and persist it."""
    meeting = get_meeting(meeting_id)
    if meeting["meeting"]["status"] != "IN_PROGRESS":
        raise ValueError("This meeting is not active.")
    participant = next((p for p in meeting["participants"] if p["id"] == agent_id), None)
    if not participant:
        raise ValueError("This employee is not an invited meeting participant.")
    if any(message["agent_id"] == agent_id for message in meeting["messages"]):
        raise ValueError("This employee has already submitted a statement for this meeting.")
    conn = connect()
    try:
        context = _agent_context(conn, agent_id)
    finally:
        conn.close()
    system = (
        "You are a professional employee contributing to a real company board meeting. "
        "Use only the supplied meeting objective and your role context. Do not claim actions "
        "or research that have not occurred. State risks, assumptions, and a practical recommendation. "
        "Return JSON only with one key: statement. Keep the statement under 180 words."
    )
    prompt = json.dumps({
        "meeting_title": meeting["meeting"]["title"],
        "meeting_objective": meeting["meeting"]["objective"],
        "employee": {
            "name": context["name"], "role": context["role"],
            "tier": context["tier"], "department": context["department"],
            "skills": context.get("technical"), "communications": context.get("comms"),
            "compliance": context.get("compliance"),
        },
    }, ensure_ascii=False)
    payload = _parse_json(_call_gemini(system, prompt))
    statement = str(payload.get("statement", "")).strip()
    if not statement or len(statement) > 3000:
        raise RuntimeError("The model did not return a valid meeting statement.")
    with firm_db.write_lock:
        conn = connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            current = conn.execute(
                "SELECT status FROM company_meetings WHERE id=?", (meeting_id,)
            ).fetchone()
            if not current or current["status"] != "IN_PROGRESS":
                raise ValueError("This meeting is no longer active.")
            conn.execute(
                "INSERT INTO company_meeting_messages(meeting_id,agent_id,message_type,content,created_at) VALUES(?,?,'STATEMENT',?,?)",
                (meeting_id, agent_id, statement, now()),
            )
            conn.execute(
                "UPDATE company_meeting_participants SET status='SPOKEN' WHERE meeting_id=? AND agent_id=?",
                (meeting_id, agent_id),
            )
            conn.commit()
        finally:
            conn.close()
    return get_meeting(meeting_id)


def record_meeting_decision(meeting_id: str, decision: str, outcome: str) -> dict[str, Any]:
    """Record the chair's explicit decision; this does not silently execute it."""
    decision, outcome = decision.strip(), outcome.strip().upper()
    if not decision or len(decision) > 6000:
        raise ValueError("Decision must contain 1–6000 characters.")
    if outcome not in {"APPROVED", "REJECTED", "DEFERRED"}:
        raise ValueError("Outcome must be APPROVED, REJECTED, or DEFERRED.")
    with firm_db.write_lock:
        conn = connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            meeting = conn.execute(
                "SELECT id,status FROM company_meetings WHERE id=?", (meeting_id,)
            ).fetchone()
            if not meeting:
                raise KeyError(meeting_id)
            if meeting["status"] != "IN_PROGRESS":
                raise ValueError("This meeting is already closed.")
            chair = conn.execute(
                """SELECT a.id FROM org_agents a
                   JOIN company_meeting_participants p ON p.agent_id=a.id
                   WHERE p.meeting_id=? AND a.tier='Executive' ORDER BY a.id LIMIT 1""",
                (meeting_id,),
            ).fetchone()
            conn.execute(
                """INSERT INTO company_meeting_decisions
                   (meeting_id,outcome,decision,decided_by_agent_id,created_at)
                   VALUES(?,?,?,?,?)""",
                (meeting_id, outcome, decision, chair["id"] if chair else None, now()),
            )
            conn.execute(
                "UPDATE company_meetings SET status='CLOSED',closed_at=? WHERE id=?",
                (now(), meeting_id),
            )
            conn.commit()
        finally:
            conn.close()
    return get_meeting(meeting_id)


def get_workplace_state() -> dict[str, Any]:
    """Return real organisation and task state for a live workplace renderer."""
    init_runtime()
    conn = connect()
    try:
        agents = conn.execute(
            """SELECT a.id,a.name,a.role,a.tier,a.status,d.name AS department,
                      m.name AS manager_name,
                      (SELECT cm.id FROM company_meeting_participants cmp
                       JOIN company_meetings cm ON cm.id=cmp.meeting_id
                       WHERE cmp.agent_id=a.id AND cmp.status IN ('ATTENDING','SPOKEN')
                         AND cm.status='IN_PROGRESS'
                       ORDER BY cm.created_at DESC LIMIT 1) AS active_meeting_id,
                      (SELECT cm.title FROM company_meeting_participants cmp
                       JOIN company_meetings cm ON cm.id=cmp.meeting_id
                       WHERE cmp.agent_id=a.id AND cmp.status IN ('ATTENDING','SPOKEN')
                         AND cm.status='IN_PROGRESS'
                       ORDER BY cm.created_at DESC LIMIT 1) AS active_meeting_title,
                      (SELECT t.id FROM company_tasks t
                       WHERE t.assigned_agent_id=a.id
                         AND t.status IN ('QUEUED','RUNNING','REWORK','REVIEW_PENDING','WAITING_CHILDREN','NEEDS_MANAGER','BLOCKED')
                       ORDER BY t.updated_at DESC,t.created_at DESC LIMIT 1) AS task_id,
                      (SELECT t.title FROM company_tasks t
                       WHERE t.assigned_agent_id=a.id
                         AND t.status IN ('QUEUED','RUNNING','REWORK','REVIEW_PENDING','WAITING_CHILDREN','NEEDS_MANAGER','BLOCKED')
                       ORDER BY t.updated_at DESC,t.created_at DESC LIMIT 1) AS task_title,
                      (SELECT t.status FROM company_tasks t
                       WHERE t.assigned_agent_id=a.id
                         AND t.status IN ('QUEUED','RUNNING','REWORK','REVIEW_PENDING','WAITING_CHILDREN','NEEDS_MANAGER','BLOCKED')
                       ORDER BY t.updated_at DESC,t.created_at DESC LIMIT 1) AS task_status
               FROM org_agents a
               JOIN org_departments d ON d.id=a.department_id
               LEFT JOIN org_agents m ON m.id=a.reports_to
               ORDER BY d.name,a.tier,a.id"""
        ).fetchall()
        events = conn.execute(
            """SELECT e.id,e.task_id,e.event_type,e.actor_agent_id,e.detail_json,e.created_at,
                      t.title,t.assigned_agent_id
               FROM company_task_events e
               JOIN company_tasks t ON t.id=e.task_id
               ORDER BY e.id DESC LIMIT 100"""
        ).fetchall()
        output = []
        for row in agents:
            item = dict(row)
            task_status = item.get("task_status")
            item["activity"] = "in_meeting" if item.get("active_meeting_id") else {
                "RUNNING": "working",
                "REWORK": "working",
                "REVIEW_PENDING": "review_pending",
                "QUEUED": "queued",
                "WAITING_CHILDREN": "waiting",
                "NEEDS_MANAGER": "needs_manager",
                "BLOCKED": "blocked",
            }.get(task_status, "idle")
            output.append(item)
        return {
            "generated_at": now(),
            "agents": output,
            "events": [dict(row) for row in reversed(events)],
        }
    finally:
        conn.close()


def worker_loop(stop_event) -> None:
    """Long-running worker entry point; run under an external service supervisor."""
    init_runtime()
    while not stop_event.is_set():
        try:
            worked = process_one()
        except Exception:
            # A malformed row or transient database error must not kill the worker.
            # The task lease, if claimed, allows another worker to recover it.
            logger.exception("Unexpected company worker error")
            stop_event.wait(2.0)
            continue
        if not worked:
            stop_event.wait(2.0)
