import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createActiveTaskRecord } from "./routing.js";
import { assignMcpsToAllAgents } from "./mcps.js";
import { applyReviewAction, PHASE_LABELS } from "./review-loop.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const snapPath = path.resolve(__dirname, "..", "data", "crafti_agents_snapshot.json");
const snapshot = JSON.parse(fs.readFileSync(snapPath, "utf-8"));

function makeSetup(objective = "make a website") {
  const agents = structuredClone(snapshot.agents);
  assignMcpsToAllAgents(agents);
  const task = createActiveTaskRecord(objective, agents, snapshot.departments, "map", "executing");
  return { agents, departments: snapshot.departments, task };
}

test("full closed-loop review: send back -> rework -> cross-dept transfer -> head boardroom -> CEO reject -> rework -> approve", () => {
  const { agents, departments, task } = makeSetup("make a website");

  assert.equal(task.review.cycle, 1);
  assert.equal(task.review.phase, "employee_work");
  assert.equal(task.review.active_direction, "down");

  // 1. Employees finish using MCPs and submit to Team Lead
  let res = applyReviewAction(task, "submit_to_lead", {}, agents, departments);
  assert.equal(task.review.phase, "lead_review");
  assert.equal(task.review.active_direction, "up");
  assert.equal(res.boardroomMeetingNeeded, false);

  // 2. Team Lead finds something missing and sends back to employee
  res = applyReviewAction(task, "lead_send_back", { reason: "Mobile contrast fails WCAG AA" }, agents, departments);
  assert.equal(task.review.phase, "employee_rework");
  assert.equal(task.review.active_direction, "sendback");
  assert.equal(task.review.sendback_count, 1);
  assert.match(task.review.feedback, /Mobile contrast fails WCAG AA/);

  // 3. Employee fixes and resubmits to Team Lead
  applyReviewAction(task, "submit_to_lead", {}, agents, departments);
  assert.equal(task.review.phase, "lead_review");
  assert.equal(task.review.feedback, null);

  // 4. Cross-department transfer to Quality Assurance (dept 5)
  const beforeDepts = task.departments.length;
  res = applyReviewAction(task, "transfer_dept", { target_dept_id: 5 }, agents, departments);
  assert.equal(task.departments.length, beforeDepts + 1);
  assert.ok(task.departments.some((d) => d.dept_id === 5));
  assert.equal(task.review.phase, "dept_handoff");
  assert.equal(task.review.active_direction, "transfer");
  assert.equal(task.review.transfers_count, 1);
  assert.equal(task.review.handoff_to_dept_id, 5);
  assert.ok(task.review.handoff_from_dept_id);
  assert.equal(res.boardroomMeetingNeeded, true);
  assert.ok(res.transferredDept);
  const qaAssignments = task.assignments.filter((a) => a.dept_id === 5);
  assert.ok(qaAssignments.length >= 3, "Transferred QA dept should include Director, Lead, and Specialists");
  assert.ok(qaAssignments.every((a) => Array.isArray(a.mcps) && a.mcps.length >= 3), "Transferred agents should carry MCPs");

  // 5. Team Lead approves -> escalates to Head Review
  res = applyReviewAction(task, "lead_approve", {}, agents, departments);
  assert.equal(task.review.phase, "head_review");
  assert.equal(task.review.active_direction, "up");

  // 6. Head checks and holds Boardroom sign-off meeting -> CEO Review
  res = applyReviewAction(task, "head_board_review", {}, agents, departments);
  assert.equal(task.review.phase, "ceo_review");
  assert.equal(task.review.active_direction, "up");
  assert.equal(res.boardroomMeetingNeeded, true);
  assert.match(res.meetingSummary, /Boardroom/i);

  // 7. CEO rejects -> cascades down to lower positions, increments cycle
  res = applyReviewAction(task, "ceo_reject", { reason: "Hero CTA clarity needs polish" }, agents, departments);
  assert.equal(task.review.phase, "ceo_sendback");
  assert.equal(task.review.cycle, 2);
  assert.equal(task.review.active_direction, "sendback");
  assert.equal(task.review.sendback_count, 2);
  assert.match(task.review.feedback, /Cycle #2/);

  // 8. Resubmit up through Lead -> Head Boardroom -> CEO Approve
  applyReviewAction(task, "submit_to_lead", {}, agents, departments);
  applyReviewAction(task, "lead_approve", {}, agents, departments);
  applyReviewAction(task, "head_board_review", {}, agents, departments);
  res = applyReviewAction(task, "ceo_approve", {}, agents, departments);

  assert.equal(task.review.phase, "approved");
  assert.equal(task.review.phase_label, PHASE_LABELS.approved);
  assert.equal(task.review.active_direction, "approved");
  assert.equal(task.review.feedback, null);
  assert.ok(task.review.history.length >= 10);
});

test("head_send_back pushes work back to employees and increments sendback_count", () => {
  const { agents, departments, task } = makeSetup("audit security");
  applyReviewAction(task, "submit_to_lead", {}, agents, departments);
  applyReviewAction(task, "lead_approve", {}, agents, departments);
  applyReviewAction(task, "head_send_back", { reason: "Need OWASP ZAP re-scan" }, agents, departments);

  assert.equal(task.review.phase, "employee_rework");
  assert.equal(task.review.active_direction, "sendback");
  assert.equal(task.review.sendback_count, 1);
  assert.match(task.review.feedback, /OWASP ZAP re-scan/);
});

test("transfer_dept rejects invalid dept ids and handles transferring to an already active dept without duplicating it", () => {
  const { agents, departments, task } = makeSetup("make a website");
  assert.throws(() => applyReviewAction(task, "transfer_dept", { target_dept_id: 1 }, agents, departments));

  const countBefore = task.departments.length;
  const res = applyReviewAction(task, "transfer_dept", { target_dept_id: 3 }, agents, departments);
  assert.equal(task.departments.length, countBefore);
  assert.equal(res.transferredDept.dept_id, 3);
  assert.equal(task.review.transfers_count, 1);
});
