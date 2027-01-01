/**
 * Pure Closed-Loop Review, Send-Back, Cross-Department Transfer,
 * Head Boardroom Sign-Off, and CEO Escalation State Machine.
 *
 * Flow:
 *   boardroom_sop -> lead_briefing -> employee_work -> lead_review
 *      <-- (employee_rework send-back if missing/false) -->
 *      --> dept_handoff (optional transfer to another dept; repeats cycle)
 *      --> head_review (Head checks + Boardroom sign-off meeting)
 *      --> ceo_review (CEO checks final work)
 *      <-- (ceo_sendback cascades CEO -> Head -> Lead -> Employee if wrong) -->
 *      --> approved (fully satisfied!)
 */

import { DEPARTMENT_RULES, COORDINATOR_ID } from "./routing.js";
import { getMcpsForAgent } from "./mcps.js";

export const REVIEW_PHASES = [
  "boardroom_sop",
  "lead_briefing",
  "employee_work",
  "lead_review",
  "employee_rework",
  "dept_handoff",
  "head_review",
  "ceo_review",
  "ceo_sendback",
  "approved",
];

export const PHASE_LABELS = {
  boardroom_sop: "1. Boardroom & SOPs",
  lead_briefing: "2. Lead Briefing",
  employee_work: "3. Employees Working",
  lead_review: "4. Team Lead Review",
  employee_rework: "Sent Back to Employee",
  dept_handoff: "Transferred to Next Dept",
  head_review: "5. Head Check & Boardroom",
  ceo_review: "6. CEO Final Check",
  ceo_sendback: "CEO Rejected → Rework",
  approved: "Fully Satisfied · Approved",
};

export function phaseToStage(phase) {
  if (phase === "boardroom_sop") return "boardroom";
  if (phase === "lead_briefing") return "lead_briefing";
  return "executing";
}

export function initReviewState(task, initialPhase = null) {
  const phase =
    initialPhase && REVIEW_PHASES.includes(initialPhase)
      ? initialPhase
      : task.stage === "boardroom"
      ? "boardroom_sop"
      : task.stage === "lead_briefing"
      ? "lead_briefing"
      : "employee_work";

  const depts = (task.departments || []).map((d) => d.dept_name).join(", ");
  return {
    cycle: 1,
    phase,
    phase_label: PHASE_LABELS[phase],
    active_direction: "down", // down | up | sendback | transfer | approved
    feedback: null,
    handoff_from_dept_id: null,
    handoff_to_dept_id: null,
    sendback_count: 0,
    transfers_count: 0,
    head_approved_depts: [],
    history: [
      {
        id: `ev-${Date.now()}-0`,
        cycle: 1,
        phase: "boardroom_sop",
        direction: "down",
        actor: "CEO Elena",
        message: `Received order from Ultron and convened Boardroom with ${depts} to draft ${task.boardroom?.sops?.length || 0} SOPs.`,
        at: new Date().toISOString(),
      },
    ],
  };
}

function appendHistory(review, actor, phase, direction, message) {
  review.history = Array.isArray(review.history) ? review.history : [];
  review.history.push({
    id: `ev-${Date.now()}-${review.history.length}`,
    cycle: review.cycle,
    phase,
    direction,
    actor,
    message,
    at: new Date().toISOString(),
  });
  if (review.history.length > 60) review.history.shift();
}

function buildDeptAddition(deptId, objective, agents, departments, ceoName) {
  const rule = DEPARTMENT_RULES.find((r) => r.dept_id === Number(deptId));
  const deptAgents = agents.filter((a) => Number(a.dept_id) === Number(deptId));
  if (!rule || deptAgents.length === 0) return null;

  const deptObj = departments.find((d) => Number(d.id) === Number(deptId));
  const deptName = deptObj?.name || deptAgents[0].dept || `Department ${deptId}`;
  const shortObj = objective.length > 90 ? `${objective.slice(0, 87).trim()}...` : objective;
  const prefix = rule.sop_prefix || `D${deptId}`;
  const templates = rule.sopTemplates || [
    { title: "Scope & Standards", rule: (o) => `Review handoff requirements and quality gates for: ${o}` },
    { title: "Specialist Verification", rule: (o) => `Execute ${deptName} work and verify against SOPs for: ${o}` },
    { title: "Sign-Off & Handoff", rule: (o) => `Document findings and clear ${deptName} approval for: ${o}` },
  ];
  const deptSops = templates.map((tpl, i) => ({
    code: `SOP-${prefix}-${i + 1}`,
    dept_id: Number(deptId),
    dept_name: deptName,
    title: tpl.title,
    rule: tpl.rule(shortObj),
    owner_tier: i === 0 ? "Director" : i === 1 ? "Lead" : "Mid",
  }));

  const director = deptAgents.find((a) => a.tier === "Director") || deptAgents[0];
  const lead = deptAgents.find((a) => a.tier === "Lead") || director;
  const specialists = deptAgents.filter((a) => a.tier !== "Director" && a.tier !== "Lead");
  const deptAgentIds = new Set(deptAgents.map((a) => Number(a.id)));

  const assignments = [
    {
      agent_id: Number(director.id),
      agent_name: director.name,
      dept_id: Number(deptId),
      dept_name: deptName,
      role: director.role,
      tier: director.tier,
      assigned_by: ceoName,
      assigned_by_id: COORDINATOR_ID,
      sop_code: deptSops[0].code,
      sop_title: deptSops[0].title,
      stage_unlocked: "boardroom",
      mcps: Array.isArray(director.mcp) && director.mcp.length ? director.mcp : getMcpsForAgent(director),
      task: `${deptSops[0].code}: ${rule.taskByTier.Director(shortObj)}`,
    },
  ];

  if (lead && lead.id !== director.id) {
    assignments.push({
      agent_id: Number(lead.id),
      agent_name: lead.name,
      dept_id: Number(deptId),
      dept_name: deptName,
      role: lead.role,
      tier: lead.tier,
      assigned_by: director.name,
      assigned_by_id: Number(director.id),
      sop_code: (deptSops[1] || deptSops[0]).code,
      sop_title: (deptSops[1] || deptSops[0]).title,
      stage_unlocked: "lead_briefing",
      mcps: Array.isArray(lead.mcp) && lead.mcp.length ? lead.mcp : getMcpsForAgent(lead),
      task: `${(deptSops[1] || deptSops[0]).code}: ${rule.taskByTier.Lead(shortObj)}`,
    });
  }

  specialists.forEach((emp, idx) => {
    const empSop = deptSops[Math.min(idx + 1, deptSops.length - 1)] || deptSops[0];
    const fn = (Array.isArray(rule.specialistTasks) && rule.specialistTasks[idx % rule.specialistTasks.length]) || rule.taskByTier.Mid;
    assignments.push({
      agent_id: Number(emp.id),
      agent_name: emp.name,
      dept_id: Number(deptId),
      dept_name: deptName,
      role: emp.role,
      tier: emp.tier,
      assigned_by: lead.name,
      assigned_by_id: Number(lead.id),
      sop_code: empSop.code,
      sop_title: empSop.title,
      stage_unlocked: "executing",
      mcps: Array.isArray(emp.mcp) && emp.mcp.length ? emp.mcp : getMcpsForAgent(emp),
      task: `${empSop.code}: ${fn(shortObj)}`,
    });
  });

  const wirePairs = [];
  for (const agent of deptAgents) {
    const parentId = agent.reports_to != null ? Number(agent.reports_to) : null;
    if (parentId === COORDINATOR_ID && agent.tier === "Director") {
      wirePairs.push([COORDINATOR_ID, Number(agent.id)]);
    } else if (parentId && deptAgentIds.has(parentId)) {
      wirePairs.push([parentId, Number(agent.id)]);
    }
  }

  return {
    dept: {
      dept_id: Number(deptId),
      dept_name: deptName,
      summary: rule.summaryFor(shortObj),
      director_id: Number(director.id),
      director_name: director.name,
      lead_id: Number(lead.id),
      lead_name: lead.name,
      sops: deptSops,
    },
    assignments,
    wirePairs,
    sops: deptSops,
  };
}

/**
 * Applies a closed-loop review action to an active task.
 * Supported actions:
 *   - "submit_to_lead"     (employee_work/rework -> lead_review)
 *   - "lead_send_back"     (lead_review -> employee_rework)
 *   - "lead_approve"       (lead_review -> head_review)
 *   - "transfer_dept"      (adds target department & enters dept_handoff)
 *   - "head_board_review"  (head_review -> ceo_review; triggers Boardroom meeting)
 *   - "head_send_back"     (head_review -> employee_rework via Team Lead)
 *   - "ceo_reject"         (ceo_review -> ceo_sendback cascading down; increments cycle)
 *   - "ceo_approve"        (ceo_review -> approved; fully satisfied!)
 *   - "set_phase"          (direct jump to a valid phase)
 */
export function applyReviewAction(task, action, payload = {}, agents = [], departments = []) {
  if (!task) throw new Error("Task is required.");
  if (!task.review) task.review = initReviewState(task);
  const review = task.review;
  const reason = String(payload.reason || "").trim();
  const primaryDept = task.departments?.[task.departments.length - 1] || task.departments?.[0];
  const deptName = primaryDept?.dept_name || "Assigned Department";
  const leadName = primaryDept?.lead_name || "Team Lead";
  const directorName = primaryDept?.director_name || "Department Head";
  let boardroomMeetingNeeded = false;
  let meetingSummary = null;
  let transferredDept = null;

  switch (action) {
    case "submit_to_lead": {
      review.phase = "lead_review";
      review.active_direction = "up";
      review.feedback = null;
      task.stage = "executing";
      task.stage_label = PHASE_LABELS.lead_review;
      appendHistory(
        review,
        "Specialists",
        "lead_review",
        "up",
        `Employees completed tasks using assigned MCPs and submitted deliverables to ${leadName} for verification.`
      );
      break;
    }

    case "lead_send_back": {
      const note = reason || "Missing validation details and SOP verification — recheck using MCP tools.";
      review.phase = "employee_rework";
      review.active_direction = "sendback";
      review.sendback_count = (review.sendback_count || 0) + 1;
      review.feedback = `${leadName} sent work back to employees: ${note}`;
      task.stage = "executing";
      task.stage_label = PHASE_LABELS.employee_rework;
      appendHistory(review, leadName, "employee_rework", "sendback", review.feedback);
      break;
    }

    case "lead_approve": {
      review.phase = "head_review";
      review.active_direction = "up";
      review.feedback = null;
      task.stage = "executing";
      task.stage_label = PHASE_LABELS.head_review;
      appendHistory(
        review,
        leadName,
        "head_review",
        "up",
        `${leadName} verified all employee deliverables against SOPs and escalated to ${directorName} for Head check & Boardroom meeting.`
      );
      break;
    }

    case "transfer_dept": {
      const targetId = Number(payload.target_dept_id);
      if (!targetId || targetId === 1) {
        throw new Error("Choose a valid department to transfer work to.");
      }
      const fromDeptId = primaryDept ? Number(primaryDept.dept_id) : null;
      const alreadyExists = (task.departments || []).some((d) => Number(d.dept_id) === targetId);
      if (!alreadyExists) {
        const added = buildDeptAddition(targetId, task.objective, agents, departments, task.coordinator_name || "CEO Elena");
        if (!added) throw new Error("Target department not found.");
        task.departments.push(added.dept);
        task.assignments.push(...added.assignments);
        const existingWires = new Set((task.wire_pairs || []).map(([f, t]) => `${f}->${t}`));
        for (const pair of added.wirePairs) {
          const k = `${pair[0]}->${pair[1]}`;
          if (!existingWires.has(k)) {
            existingWires.add(k);
            task.wire_pairs.push(pair);
          }
        }
        if (task.boardroom) {
          task.boardroom.sops = [...(task.boardroom.sops || []), ...added.sops];
          task.boardroom.discussion = [
            ...(task.boardroom.discussion || []),
            {
              speaker: added.dept.director_name,
              agent_id: added.dept.director_id,
              role: `${added.dept.dept_name} Head`,
              dept_id: added.dept.dept_id,
              dept_name: added.dept.dept_name,
              stage: "boardroom",
              message: `Accepted handoff from ${deptName}. Drafted ${added.sops.length} SOPs (${added.sops.map((s) => s.code).join(", ")}) and assigned ${added.dept.lead_name} to run the review cycle.`,
              vote: "APPROVE",
            },
          ];
        }
        transferredDept = added.dept;
      } else {
        transferredDept = task.departments.find((d) => Number(d.dept_id) === targetId);
      }
      review.phase = "dept_handoff";
      review.active_direction = "transfer";
      review.transfers_count = (review.transfers_count || 0) + 1;
      review.handoff_from_dept_id = fromDeptId;
      review.handoff_to_dept_id = targetId;
      review.feedback = `Transferred from ${deptName} → ${transferredDept.dept_name}. Same SOP → Lead → Employee → Review cycle initiated.`;
      task.stage = "executing";
      task.stage_label = PHASE_LABELS.dept_handoff;
      appendHistory(review, leadName, "dept_handoff", "transfer", review.feedback);
      boardroomMeetingNeeded = true;
      meetingSummary = `Cross-department handoff from ${deptName} to ${transferredDept.dept_name} for: ${task.objective}`;
      break;
    }

    case "head_board_review": {
      const checkedNames = (task.departments || []).map((d) => d.dept_name).join(", ");
      review.head_approved_depts = (task.departments || []).map((d) => Number(d.dept_id));
      review.phase = "ceo_review";
      review.active_direction = "up";
      review.feedback = null;
      review.handoff_from_dept_id = null;
      review.handoff_to_dept_id = null;
      task.stage = "executing";
      task.stage_label = PHASE_LABELS.ceo_review;
      boardroomMeetingNeeded = true;
      meetingSummary = `Department Head sign-off Boardroom meeting for ${checkedNames} — ready for CEO Elena inspection.`;
      appendHistory(
        review,
        directorName,
        "ceo_review",
        "up",
        `${directorName} completed Head review, held Boardroom sign-off meeting, and sent package to CEO Elena.`
      );
      break;
    }

    case "head_send_back": {
      const note = reason || "Head found incomplete SOP coverage — returning to Team Lead & Employees for rework.";
      review.phase = "employee_rework";
      review.active_direction = "sendback";
      review.sendback_count = (review.sendback_count || 0) + 1;
      review.feedback = `${directorName} sent work down to ${leadName} → Employees: ${note}`;
      task.stage = "executing";
      task.stage_label = PHASE_LABELS.employee_rework;
      appendHistory(review, directorName, "employee_rework", "sendback", review.feedback);
      break;
    }

    case "ceo_reject": {
      const note = reason || "Executive quality bar not met — cascading back down to Head → Team Lead → Employee until satisfied.";
      review.cycle = (review.cycle || 1) + 1;
      review.phase = "ceo_sendback";
      review.active_direction = "sendback";
      review.sendback_count = (review.sendback_count || 0) + 1;
      review.feedback = `CEO Elena rejected (Cycle #${review.cycle}): ${note}`;
      task.stage = "executing";
      task.stage_label = PHASE_LABELS.ceo_sendback;
      appendHistory(review, "CEO Elena", "ceo_sendback", "sendback", review.feedback);
      break;
    }

    case "ceo_approve": {
      review.phase = "approved";
      review.active_direction = "approved";
      review.feedback = null;
      review.handoff_from_dept_id = null;
      review.handoff_to_dept_id = null;
      task.stage = "executing";
      task.stage_label = PHASE_LABELS.approved;
      appendHistory(
        review,
        "CEO Elena",
        "approved",
        "approved",
        `CEO Elena approved the project after ${review.cycle} cycle(s), ${review.sendback_count || 0} send-back(s), and ${review.transfers_count || 0} department transfer(s). Fully satisfied!`
      );
      break;
    }

    case "set_phase": {
      const target = String(payload.phase || "");
      if (!REVIEW_PHASES.includes(target)) {
        throw new Error(`Invalid phase: ${target}`);
      }
      review.phase = target;
      review.active_direction =
        target === "approved"
          ? "approved"
          : target === "employee_rework" || target === "ceo_sendback"
          ? "sendback"
          : target === "dept_handoff"
          ? "transfer"
          : target === "lead_review" || target === "head_review" || target === "ceo_review"
          ? "up"
          : "down";
      task.stage = phaseToStage(target);
      task.stage_label = PHASE_LABELS[target];
      break;
    }

    default:
      throw new Error(`Unknown review action: ${action}`);
  }

  review.phase_label = PHASE_LABELS[review.phase] || review.phase;
  return { task, boardroomMeetingNeeded, meetingSummary, transferredDept };
}
