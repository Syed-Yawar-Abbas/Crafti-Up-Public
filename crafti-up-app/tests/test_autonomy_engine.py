from pathlib import Path
import sys
APP_DIR=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(APP_DIR))
import autonomy_engine as engine

def test_objective_and_tasks_persist(tmp_path,monkeypatch):
    monkeypatch.setenv("CRAFTI_AUTONOMY_DB",str(tmp_path/"autonomy.db"))
    created=engine.create_objective("Ship release","",[{"title":"Run tests","department":"QA"}])
    oid=created["objective"]["id"]
    assert engine.get_objective(oid)["tasks"][0]["status"]=="QUEUED"

def test_task_claim_and_finish(tmp_path,monkeypatch):
    monkeypatch.setenv("CRAFTI_AUTONOMY_DB",str(tmp_path/"autonomy.db"))
    created=engine.create_objective("Ship release","",[{"title":"Run tests"}])
    task=engine.claim_task("qa-worker")
    assert task and task["status"]=="RUNNING"
    result=engine.finish_task(task["id"],"qa-worker","DONE",{"passed":True})
    assert result["tasks"][0]["status"]=="DONE"
    assert result["objective"]["status"]=="AWAITING_QA"
