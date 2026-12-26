"""Durable SQLite-backed objective/task queue for Crafti-Up.

Tasks are persisted, claimed with leases, retried, and auditable. This module
does not pretend that an LLM or worker exists: an operator must run workers
and configure a planning provider before autonomous execution is enabled.
"""
from __future__ import annotations
import json, os, sqlite3, uuid
from datetime import datetime, timezone, timedelta
from pathlib import Path
DB=os.getenv("CRAFTI_AUTONOMY_DB",os.getenv("CRAFTI_DB_PATH",str(Path(__file__).with_name("crafti_up_firm.db"))))
def now(): return datetime.now(timezone.utc).isoformat()
def connect():
    c=sqlite3.connect(DB,timeout=20); c.row_factory=sqlite3.Row
    c.execute("PRAGMA journal_mode=WAL"); c.execute("PRAGMA busy_timeout=20000")
    c.executescript("""
    CREATE TABLE IF NOT EXISTS autonomy_objectives(id TEXT PRIMARY KEY,title TEXT NOT NULL,description TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS autonomy_tasks(id TEXT PRIMARY KEY,objective_id TEXT NOT NULL REFERENCES autonomy_objectives(id),title TEXT NOT NULL,department TEXT NOT NULL,assigned_agent TEXT,status TEXT NOT NULL,priority INTEGER NOT NULL DEFAULT 5,attempts INTEGER NOT NULL DEFAULT 0,max_attempts INTEGER NOT NULL DEFAULT 3,lease_until TEXT,result_json TEXT,error TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_autonomy_tasks_claim ON autonomy_tasks(status,priority,created_at);
    CREATE TABLE IF NOT EXISTS autonomy_events(id INTEGER PRIMARY KEY AUTOINCREMENT,objective_id TEXT,task_id TEXT,event TEXT NOT NULL,payload_json TEXT NOT NULL,created_at TEXT NOT NULL);
    """); return c
def create_objective(title:str,description:str,tasks:list[dict]):
    if not title.strip() or not tasks: raise ValueError("Objective title and at least one task are required")
    oid=str(uuid.uuid4()); stamp=now()
    with connect() as c:
        c.execute("INSERT INTO autonomy_objectives VALUES(?,?,?,?,?,?)",(oid,title.strip(),description.strip(),"PLANNING",stamp,stamp))
        for item in tasks:
            if not isinstance(item,dict) or not str(item.get("title","")).strip(): raise ValueError("Each task needs a title")
            tid=str(uuid.uuid4())
            c.execute("INSERT INTO autonomy_tasks(id,objective_id,title,department,assigned_agent,status,priority,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
                      (tid,oid,item["title"].strip(),str(item.get("department","OPERATIONS")),item.get("agent_id"),"QUEUED",int(item.get("priority",5)),stamp,stamp))
            c.execute("INSERT INTO autonomy_events(objective_id,task_id,event,payload_json,created_at) VALUES(?,?,?,?,?)",(oid,tid,"TASK_QUEUED",json.dumps(item),stamp))
        c.execute("UPDATE autonomy_objectives SET status='QUEUED',updated_at=? WHERE id=?",(now(),oid))
    return get_objective(oid)
def get_objective(oid):
    with connect() as c:
        o=c.execute("SELECT * FROM autonomy_objectives WHERE id=?",(oid,)).fetchone()
        if not o: return None
        tasks=c.execute("SELECT * FROM autonomy_tasks WHERE objective_id=? ORDER BY priority,created_at",(oid,)).fetchall()
        return {"objective":dict(o),"tasks":[dict(t) for t in tasks]}
def claim_task(worker_id:str,lease_seconds:int=180):
    stamp=now(); expiry=(datetime.now(timezone.utc)+timedelta(seconds=lease_seconds)).isoformat()
    with connect() as c:
        c.execute("BEGIN IMMEDIATE")
        row=c.execute("SELECT * FROM autonomy_tasks WHERE status='QUEUED' OR (status='RUNNING' AND lease_until<?) ORDER BY priority ASC,created_at ASC LIMIT 1",(stamp,)).fetchone()
        if not row: return None
        c.execute("UPDATE autonomy_tasks SET status='RUNNING',attempts=attempts+1,lease_until=?,updated_at=? WHERE id=?",(expiry,stamp,row["id"]))
        c.execute("INSERT INTO autonomy_events(objective_id,task_id,event,payload_json,created_at) VALUES(?,?,?,?,?)",(row["objective_id"],row["id"],"TASK_CLAIMED",json.dumps({"worker_id":worker_id}),stamp))
        return dict(c.execute("SELECT * FROM autonomy_tasks WHERE id=?",(row["id"],)).fetchone())
def finish_task(task_id:str,worker_id:str,status:str,result:dict|None=None,error:str|None=None):
    if status not in {"DONE","FAILED","NEEDS_APPROVAL"}: raise ValueError("Invalid terminal task status")
    stamp=now()
    with connect() as c:
        row=c.execute("SELECT * FROM autonomy_tasks WHERE id=?",(task_id,)).fetchone()
        if not row or row["status"]!="RUNNING": raise ValueError("Task is not currently running")
        next_status=status
        if status=="FAILED" and row["attempts"]<row["max_attempts"]: next_status="QUEUED"
        c.execute("UPDATE autonomy_tasks SET status=?,lease_until=NULL,result_json=?,error=?,updated_at=? WHERE id=?",
                  (next_status,json.dumps(result or {}),error,stamp,task_id))
        c.execute("INSERT INTO autonomy_events(objective_id,task_id,event,payload_json,created_at) VALUES(?,?,?,?,?)",
                  (row["objective_id"],task_id,"TASK_"+next_status,json.dumps({"worker_id":worker_id,"error":error}),stamp))
        counts=c.execute("SELECT status,COUNT(*) n FROM autonomy_tasks WHERE objective_id=? GROUP BY status",(row["objective_id"],)).fetchall()
        if counts and all(x["status"]=="DONE" for x in counts):
            c.execute("UPDATE autonomy_objectives SET status='AWAITING_QA',updated_at=? WHERE id=?",(stamp,row["objective_id"]))
    return get_objective(row["objective_id"])
