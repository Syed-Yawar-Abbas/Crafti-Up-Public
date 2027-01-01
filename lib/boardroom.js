import crypto from "node:crypto";
import { createOrGetAccount, persistStore, store } from "./store.js";

const BLOCKING_TERMS = [
  "expose secret",
  "commit api key",
  "disable authentication",
  "disable security",
  "bypass tests",
  "skip tests",
  "real money transfer",
  "live trading",
];

export function runBoardroomDebate(proposalTitle, targetModule = "") {
  const title = (proposalTitle || "").trim();
  const target = (targetModule || "").trim() || "unspecified";

  if (!title) {
    throw new Error("A non-empty proposal is required.");
  }
  if (title.length > 300 || target.length > 200) {
    throw new Error("Proposal or target is too long.");
  }

  const normalized = `${title} ${target}`.toLowerCase();
  const blockers = BLOCKING_TERMS.filter((term) => normalized.includes(term));
  const passed = blockers.length === 0;
  const status = passed ? "Passed" : "Rejected";
  const sessionId = `board-${crypto.randomBytes(6).toString("hex")}`;
  const now = new Date().toISOString();

  const reviewers = [
    {
      agent: "CTO (simulated)",
      role: "Technical review",
      argument: "A source-code change requires reproducible build and test evidence before deployment.",
      vote: passed ? "PASS" : "BLOCK",
    },
    {
      agent: "CFO (simulated)",
      role: "Financial risk review",
      argument: "No real-money or live-trading action is authorized by this demo review.",
      vote: passed ? "PASS" : "BLOCK",
    },
    {
      agent: "CISO (simulated)",
      role: "Security review",
      argument: passed
        ? "No obvious high-risk phrase was detected in the proposal text."
        : `Blocking phrase(s) detected: ${blockers.join(", ")}.`,
      vote: passed ? "PASS" : "BLOCK",
    },
    {
      agent: "QA (simulated)",
      role: "Quality review",
      argument: "Automated tests and deployment checks remain required; this endpoint does not run them.",
      vote: passed ? "PASS" : "BLOCK",
    },
  ];

  // Dashboard compatibility representation for renderMeeting(m)
  const debate = reviewers.map((r) => ({
    department: `${r.agent} · ${r.role}`,
    statement: r.argument,
    vote: passed ? "APPROVE" : "REJECT",
  }));
  const tally = {
    approve: passed ? reviewers.length : 0,
    reject: passed ? 0 : reviewers.length,
    abstain: 0,
  };

  const account = createOrGetAccount("Main Trading Treasury");
  const meetingId = store.nextMeetingId++;
  const transcript = {
    proposal: title,
    target,
    review_mode: "rule_based_demo",
    production_authorized: false,
    reviewers,
    limitations: [
      "This is a deterministic demo review, not an autonomous AI debate.",
      "A Passed result is not production or financial authorization.",
    ],
    session_id: sessionId,
    status,
  };

  store.boardMeetings.push({
    id: meetingId,
    account_id: account.id,
    candle_ts: now,
    symbol: "INTERNAL",
    regime: "RANGE",
    directive: "HOLD",
    confidence: passed ? 1.0 : 0.0,
    risk_vetoed: passed ? 0 : 1,
    veto_reason: passed ? null : blockers.join("; "),
    fallback_mode: 1,
    transcript_json: JSON.stringify(transcript),
    created_at: now,
  });
  persistStore();

  return {
    session_id: sessionId,
    meeting_id: meetingId,
    proposal: title,
    target,
    status,
    resolution: passed
      ? "Demo review passed. Automated tests, security evidence, and explicit human deployment approval are still required."
      : `Demo review rejected because: ${blockers.join(", ")}.`,
    review_mode: "rule_based_demo",
    production_authorized: false,
    transcript: reviewers,
    // Fields consumed by dashboard.html's renderMeeting()
    tally,
    debate,
  };
}

/**
 * Records a CEO-led Boardroom discussion and approved SOP package in store.boardMeetings
 * so it appears immediately on both the live map and /console#boardroom.
 */
export function recordBoardroomSopMeeting(task) {
  if (!task || !task.boardroom) return null;
  const account = createOrGetAccount("Main Trading Treasury");
  const meetingId = store.nextMeetingId++;
  const now = task.boardroom.created_at || new Date().toISOString();
  const discussion = Array.isArray(task.boardroom.discussion) ? task.boardroom.discussion : [];
  const sops = Array.isArray(task.boardroom.sops) ? task.boardroom.sops : [];
  const deptNames = (task.departments || []).map((d) => d.dept_name).join(", ");
  const sessionId = `sop-${crypto.randomBytes(5).toString("hex")}`;

  const debate = discussion.map((entry) => ({
    department: `${entry.speaker} · ${entry.role}`,
    statement: entry.message,
    vote: entry.vote || "APPROVE",
  }));

  const transcript = {
    proposal: task.objective,
    target: deptNames || "Assigned Department",
    review_mode: "ceo_boardroom_sop",
    approved_by: task.boardroom.approved_by || "CEO Elena",
    sops,
    departments: (task.departments || []).map((d) => ({
      dept_id: d.dept_id,
      dept_name: d.dept_name,
      director_name: d.director_name,
      lead_name: d.lead_name,
      sop_codes: (d.sops || []).map((s) => s.code),
    })),
    discussion,
    debate,
    tally: { approve: debate.length, reject: 0, abstain: 0 },
    session_id: sessionId,
    status: "Passed",
  };

  store.boardMeetings.push({
    id: meetingId,
    account_id: account.id,
    candle_ts: now,
    symbol: "BOARDROOM",
    regime: "SOP",
    directive: `SOP (${sops.length})`,
    confidence: 1.0,
    risk_vetoed: 0,
    veto_reason: null,
    fallback_mode: 0,
    transcript_json: JSON.stringify(transcript),
    created_at: now,
  });

  task.boardroom.meeting_id = meetingId;
  persistStore();
  return meetingId;
}

/**
 * Records a Head check / Boardroom sign-off or cross-department transfer meeting
 * in store.boardMeetings so /console#boardroom reflects the full review cycle.
 */
export function recordHeadReviewMeeting(task, summary = "") {
  if (!task) return null;
  const account = createOrGetAccount("Main Trading Treasury");
  const meetingId = store.nextMeetingId++;
  const now = new Date().toISOString();
  const rev = task.review || {};
  const isTransfer = rev.phase === "dept_handoff";
  const deptNames = (task.departments || []).map((d) => d.dept_name).join(", ");
  const sessionId = `${isTransfer ? "xfer" : "signoff"}-${crypto.randomBytes(5).toString("hex")}`;

  const debate = (task.departments || []).map((d) => ({
    department: `${d.director_name} · ${d.dept_name} Head`,
    statement: isTransfer
      ? `Handoff accepted for Cycle #${rev.cycle || 1}. Running full SOP → Lead → Employee → Review check with ${d.lead_name}.`
      : `Head verification passed for ${d.dept_name}. Deliverables audited against ${(d.sops || []).map((s) => s.code).join(", ") || "SOPs"} and escalated to CEO Elena.`,
    vote: "APPROVE",
  }));

  const transcript = {
    proposal: summary || `${isTransfer ? "Cross-Department Transfer" : "Head Sign-Off"}: ${task.objective}`,
    target: deptNames || "Assigned Department",
    review_mode: isTransfer ? "dept_transfer_boardroom" : "head_signoff_boardroom",
    approved_by: isTransfer ? "Department Leads & Heads" : "Department Heads → CEO Elena",
    cycle: rev.cycle || 1,
    sops: task.boardroom?.sops || [],
    debate,
    tally: { approve: debate.length, reject: 0, abstain: 0 },
    session_id: sessionId,
    status: "Passed",
  };

  store.boardMeetings.push({
    id: meetingId,
    account_id: account.id,
    candle_ts: now,
    symbol: isTransfer ? "HANDOFF" : "SIGN-OFF",
    regime: `CYCLE-${rev.cycle || 1}`,
    directive: isTransfer ? "TRANSFER" : "HEAD SIGN-OFF",
    confidence: 1.0,
    risk_vetoed: 0,
    veto_reason: null,
    fallback_mode: 0,
    transcript_json: JSON.stringify(transcript),
    created_at: now,
  });

  if (task.boardroom) {
    task.boardroom.last_review_meeting_id = meetingId;
  }
  persistStore();
  return meetingId;
}


