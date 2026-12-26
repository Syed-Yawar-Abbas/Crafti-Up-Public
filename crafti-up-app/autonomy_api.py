"""Authenticated objective/task API. Worker execution is deliberately explicit."""
from __future__ import annotations
import hmac, os
from typing import Any
from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field
import autonomy_engine as engine
router=APIRouter(prefix="/api/autonomy",tags=["autonomy"])
def require_operator(authorization:str|None=Header(default=None)):
    expected=os.getenv("CRAFTI_AUTONOMY_ADMIN_TOKEN") or os.getenv("CRAFTI_MCP_ADMIN_TOKEN","")
    supplied=authorization or ""
    if not expected: raise HTTPException(503,"Autonomy API disabled: configure CRAFTI_AUTONOMY_ADMIN_TOKEN")
    if not supplied.startswith("Bearer ") or not hmac.compare_digest(supplied[7:],expected): raise HTTPException(401,"Operator token required")
class ObjectiveRequest(BaseModel):
    model_config=ConfigDict(extra="forbid")
    title:str=Field(min_length=1,max_length=200)
    description:str=Field(default="",max_length=10000)
    tasks:list[dict[str,Any]]=Field(min_length=1,max_length=100)
class FinishRequest(BaseModel):
    model_config=ConfigDict(extra="forbid")
    worker_id:str=Field(min_length=1,max_length=100)
    status:str
    result:dict[str,Any]=Field(default_factory=dict)
    error:str|None=None
@router.post("/objectives",dependencies=[Depends(require_operator)])
def create(payload:ObjectiveRequest):
    try: return engine.create_objective(payload.title,payload.description,payload.tasks)
    except ValueError as e: raise HTTPException(422,str(e))
@router.get("/objectives/{objective_id}",dependencies=[Depends(require_operator)])
def get(objective_id:str):
    result=engine.get_objective(objective_id)
    if not result: raise HTTPException(404,"Objective not found")
    return result
@router.post("/workers/{worker_id}/claim",dependencies=[Depends(require_operator)])
def claim(worker_id:str):
    return {"task":engine.claim_task(worker_id)}
@router.post("/tasks/{task_id}/finish",dependencies=[Depends(require_operator)])
def finish(task_id:str,payload:FinishRequest):
    try: return engine.finish_task(task_id,payload.worker_id,payload.status,payload.result,payload.error)
    except ValueError as e: raise HTTPException(409,str(e))
