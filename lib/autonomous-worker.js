import { store, persistStore } from "./store.js";
import { getHarnessConfigStatus, runHarnessTurn } from "./deepseek-harness.js";
const MAX_ATTEMPTS=3, LEASE_MS=90000, RETRY_BASE_MS=30000;
let workerTimer=null, taskInFlight=false, lastPollAt=null, lastWorkerError=null;
function cleanError(e){return String(e?.message||e||"Unknown worker error").replace(/(Bearer\\s+)\\S+/gi,"$1[redacted]").slice(0,500);}
function resolveAssignedAgent(task){
 const agents=Array.isArray(store.agents)?store.agents:[];
 if(Number.isInteger(Number(task.assigned_agent_id))){const a=agents.find(x=>x.id===Number(task.assigned_agent_id));if(a)return{agent:a,matched:true};}
 const label=String(task.assigned||"").toLowerCase().trim();
 if(label){
  const exact=agents.find(a=>a.name.toLowerCase()===label);if(exact)return{agent:exact,matched:true};
  const tokens=label.split(/[^a-z0-9]+/).filter(x=>x.length>2);
  const ranked=agents.map(agent=>{const names=agent.name.toLowerCase().split(/[^a-z0-9]+/),role=String(agent.role||"").toLowerCase(),dept=String(agent.dept||"").toLowerCase();const score=tokens.reduce((s,t)=>s+(names.includes(t)?4:role.includes(t)?2:dept.includes(t)?1:0),0);return{agent,score};}).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.agent.id-b.agent.id);
  if(ranked.length)return{agent:ranked[0].agent,matched:true};
 }
 const ceo=agents.find(a=>a.tier==="Executive");if(!ceo)throw Error("No executive agent exists to own this autonomous task.");return{agent:ceo,matched:false};
}
function addActivity(e){if(!Array.isArray(store.autonomousActivityLog))store.autonomousActivityLog=[];store.autonomousActivityLog.unshift(e);store.autonomousActivityLog=store.autonomousActivityLog.slice(0,100);}
function recoverLeases(now){for(const t of store.autonomousQueue||[]){if(t.status!=="in_progress"||!Number(t.lease_until)||Number(t.lease_until)>now)continue;t.lease_until=null;t.last_error="Worker lease expired before a result was saved.";if((Number(t.attempts)||0)>=MAX_ATTEMPTS){t.status="failed";t.failed_at=new Date(now).toISOString();}else{t.status="queued";t.available_at=now;}}}
export function getAutonomousWorkerStatus(env=process.env){
 const cfg=getHarnessConfigStatus(env),q=Array.isArray(store.autonomousQueue)?store.autonomousQueue:[];
 const count=s=>q.filter(t=>t.status===s).length;
 return{running:Boolean(workerTimer),enabled:Boolean(store.autoPilot),provider:cfg.active_provider,provider_configured:cfg.deepseek_configured,provider_error:cfg.base_url_error,interval_ms:Math.min(300000,Math.max(5000,Number(env.CRAFTI_WORKER_INTERVAL_MS)||15000)),in_flight:taskInFlight,last_poll_at:lastPollAt,last_error:lastWorkerError,counts:{queued:count("queued"),in_progress:count("in_progress"),review_required:count("review_required"),completed:count("completed"),failed:count("failed)}};
}
export async function runOneAutonomousTask({env=process.env,runTurn=runHarnessTurn,now=Date.now}={}){
 lastPollAt=new Date(now()).toISOString();
 if(taskInFlight)return{claimed:false,reason:"worker_busy"};
 if(!store.autoPilot)return{claimed:false,reason:"autopilot_paused"};
 const cfg=getHarnessConfigStatus(env);
 if(!cfg.deepseek_configured){lastWorkerError=cfg.base_url_error||"DEEPSEEK_API_KEY is not configured.";return{claimed:false,reason:"provider_not_configured",error:lastWorkerError};}
 if(!Array.isArray(store.autonomousQueue))store.autonomousQueue=[];
 const nowMs=now();recoverLeases(nowMs);
 const task=store.autonomousQueue.find(t=>t.status==="queued"&&(!Number(t.available_at)||Number(t.available_at)<=nowMs));
 if(!task){persistStore();return{claimed:false,reason:"no_ready_task"};}
 taskInFlight=true;task.status="in_progress";task.attempts=(Number(task.attempts)||0)+1;task.started_at=task.started_at||new Date(nowMs).toISOString();task.claimed_at=new Date(nowMs).toISOString();task.lease_until=nowMs+LEASE_MS;task.last_error=null;persistStore();
 try{
  const {agent,matched}=resolveAssignedAgent(task),sessionId=`auto_${String(task.id).replace(/[^A-Za-z0-9_-]/g,"_")}`.slice(0,64);
  const assignment=matched?`Assigned employee: ${agent.name} — ${agent.role} in ${agent.dept}.`:`Queue label "${String(task.assigned||"Unassigned")}" did not match; CEO ${agent.name} is handling triage.`;
  const message=["AUTONOMOUS COMPANY WORK ORDER",assignment,`Objective: ${String(task.objective||"").slice(0,4000)}`,"You are already assigned this work. Do not create a duplicate CEO order.","Use only tools that actually execute and return results. Do not claim to send emails, make calls, publish social posts, edit external files, or deploy unless an available tool returned success evidence.","Return a professional report: objective understood; work performed; concrete deliverable; tools and evidence; unresolved blockers; recommended next action. State clearly if available tools cannot complete the task."].join("\\n");
  const result=await runTurn({sessionId,message,agentId:agent.id,connectedUltron:false,executionMode:true,requireRemoteProvider:true,env});
  if(result.provider!=="deepseek-official")throw Error("Task did not run through the configured remote LLM provider.");
  const submitted=new Date(now()).toISOString();task.status="review_required";task.lease_until=null;task.submitted_at=submitted;
  task.result={provider:result.provider,model:result.model,agent_id:agent.id,agent_name:agent.name,response:result.response,tools_used:result.tools_used||[],session_id:result.session_id,generated_at:submitted,assignment_matched:matched};
  task.last_error=null;addActivity({id:`${task.id}-${now()}`,task_id:task.id,objective:task.objective,agent:agent.name,status:"review_required",summary:String(result.response||"").slice(0,1200),session_id:result.session_id,completed_at:submitted});
  lastWorkerError=null;persistStore();return{claimed:true,task_id:task.id,status:task.status,agent:agent.name};
 }catch(e){
  const message=cleanError(e);task.lease_until=null;task.last_error=message;
  if(task.attempts>=MAX_ATTEMPTS){task.status="failed";task.failed_at=new Date(now()).toISOString();}
  else{task.status="queued";task.available_at=now()+RETRY_BASE_MS*(2**(task.attempts-1));}
  lastWorkerError=message;persistStore();return{claimed:true,task_id:task.id,status:task.status,error:message};
 }finally{taskInFlight=false;}
}
export function startAutonomousWorker(){
 if(workerTimer)return workerTimer;
 const ms=Math.min(300000,Math.max(5000,Number(process.env.CRAFTI_WORKER_INTERVAL_MS)||15000));
 const poll=()=>runOneAutonomousTask().catch(e=>{lastWorkerError=cleanError(e);console.error("Crafti autonomous worker error:",lastWorkerError);});
 workerTimer=setInterval(poll,ms);workerTimer.unref?.();poll();return workerTimer;
}
export function stopAutonomousWorker(){if(!workerTimer)return false;clearInterval(workerTimer);workerTimer=null;return true;}
