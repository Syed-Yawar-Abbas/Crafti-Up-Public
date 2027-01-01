import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  COORDINATOR_ID,
  buildActiveWorkState,
  createActiveTaskRecord,
  isWireActive,
  routeObjectiveToDepartments,
  shouldRouteAsWorkCommand,
} from "./routing.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const snapshot = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "..", "data", "crafti_agents_snapshot.json"), "utf-8")
);
const { agents, departments } = snapshot;

test("make a website routes ONLY to Software Development (2) and UI/UX Design (3) with Boardroom SOPs", () => {
  const result = routeObjectiveToDepartments("make a website", agents, departments);
  const deptIds = result.departments.map((d) => d.dept_id);
  assert.deepEqual(deptIds, [2, 3]);
  assert.equal(result.assignments.length, 8);
  assert.ok(result.boardroom.sops.length >= 6);
  assert.ok(result.boardroom.discussion.length >= 4);
  assert.equal(result.boardroom.approved_by, "CEO Elena");
  assert.ok(result.assignments.every((a) => Boolean(a.sop_code) && Boolean(a.assigned_by)));
});

test("specialists receive distinct SOP-backed tasks delegated by their Team Lead", () => {
  const result = routeObjectiveToDepartments("audit security", agents, departments);
  const specialists = result.assignments.filter((a) => a.tier !== "Director" && a.tier !== "Lead");
  assert.equal(specialists.length, 2);
  assert.notEqual(specialists[0].task, specialists[1].task);
  assert.ok(specialists.every((s) => s.assigned_by === "Lead David"));
  const director = result.assignments.find((a) => a.tier === "Director");
  assert.equal(director.assigned_by, "CEO Elena");
  const lead = result.assignments.find((a) => a.tier === "Lead");
  assert.equal(lead.assigned_by, "Director Sarah");
});

test("stage progression unlocks CEO->Director in boardroom, then Lead, then Employees", () => {
  const taskBoard = createActiveTaskRecord("audit security", agents, departments, "ultron", "boardroom");
  assert.equal(isWireActive(COORDINATOR_ID, 11, [taskBoard]), true);
  assert.equal(isWireActive(11, 12, [taskBoard]), false);
  assert.equal(isWireActive(12, 13, [taskBoard]), false);
  assert.equal(buildActiveWorkState([taskBoard]).active_agent_ids.length, 1);

  const taskLead = { ...taskBoard, stage: "lead_briefing" };
  assert.equal(isWireActive(COORDINATOR_ID, 11, [taskLead]), true);
  assert.equal(isWireActive(11, 12, [taskLead]), true);
  assert.equal(isWireActive(12, 13, [taskLead]), false);
  assert.equal(buildActiveWorkState([taskLead]).active_agent_ids.length, 2);

  const taskExec = { ...taskBoard, stage: "executing" };
  assert.equal(isWireActive(COORDINATOR_ID, 11, [taskExec]), true);
  assert.equal(isWireActive(11, 12, [taskExec]), true);
  assert.equal(isWireActive(12, 13, [taskExec]), true);
  assert.equal(isWireActive(12, 14, [taskExec]), true);
  assert.equal(isWireActive(COORDINATOR_ID, 3, [taskExec]), false);
  assert.equal(buildActiveWorkState([taskExec]).active_agent_ids.length, 4);
});

test("multi-department objective lights up only requested departments", () => {
  const result = routeObjectiveToDepartments(
    "build a website and run a security audit",
    agents,
    departments
  );
  assert.deepEqual(result.departments.map((d) => d.dept_id), [2, 3, 4]);
  assert.equal(result.assignments.length, 12);
});

test("market research routes ONLY to Marketing (14)", () => {
  const result = routeObjectiveToDepartments("market research campaign", agents, departments);
  assert.deepEqual(result.departments.map((d) => d.dept_id), [14]);
  assert.equal(result.assignments.length, 4);
});

test("deploy app to cloud routes ONLY to DevOps & Cloud Engineering (6)", () => {
  const result = routeObjectiveToDepartments("deploy app to cloud", agents, departments);
  assert.deepEqual(result.departments.map((d) => d.dept_id), [6]);
  assert.equal(result.assignments.length, 4);
});

test("empty active tasks produce monochrome standby state", () => {
  const state = buildActiveWorkState([]);
  assert.equal(state.active_task_count, 0);
  assert.deepEqual(state.active_agent_ids, []);
  assert.deepEqual(state.active_dept_ids, []);
  assert.deepEqual(state.active_wires, []);
  assert.equal(isWireActive(COORDINATOR_ID, 3, []), false);
});

test("shouldRouteAsWorkCommand handles Ultron and casual Jarvis prefix", () => {
  assert.equal(shouldRouteAsWorkCommand("hi"), false);
  assert.equal(shouldRouteAsWorkCommand("Jarvis, hello"), false);
  assert.equal(shouldRouteAsWorkCommand("how is my pc doing?"), false);
  assert.equal(shouldRouteAsWorkCommand("make a website"), true);
  assert.equal(shouldRouteAsWorkCommand("Jarvis, audit security"), true);
  assert.equal(shouldRouteAsWorkCommand("Ultron, run market research"), true);
});
