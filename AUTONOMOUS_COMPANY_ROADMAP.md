# Crafti-Up Autonomous Company Upgrade Plan

## Product objective

Turn Crafti-Up from an organisational directory and finance-oriented demo into a dependable, auditable, human-governed autonomous company operating system. The product must create work from objectives, assign it to capable agents, execute through real tools, verify evidence, and report outcomes. A displayed agent, MCP label, meeting, or status badge is not proof that work ran.

## Current baseline

The current application is a FastAPI + SQLite service with a static dashboard, an organisational directory, runtime-bot records, a local intent-classifier assistant, a deterministic Boardroom demo review, and a hash-chained ledger. The separate TypeScript/Genkit service is not automatically part of the Python runtime. The README documents that MCP entries are metadata rather than executable connections, and that some write endpoints are unauthenticated.

## Target architecture

1. **Identity and access**
   - Real user accounts, verified sessions, role-based access control, tenant boundaries, service identities, API keys with scopes, MFA for privileged roles.
   - Default-deny authorization for every write endpoint.
   - Secrets stored in a managed secret store; never in source, logs, prompts, or agent memory.
2. **Company operating model**
   - Departments, roles, managers, reporting lines, budgets, skills, capacity, and escalation policies.
   - Agents are runtime workers with declared model, tools, permissions, health, and accountable owner—not just directory profiles.
3. **Objective and planning engine**
   - Convert a CEO objective into an approved project plan, milestones, task graph, acceptance criteria, budget, risk classification, and dependencies.
   - Require clarification or approval when scope, cost, risk, or authority is unclear.
4. **Durable orchestration**
   - Persist jobs and state transitions in a durable queue/workflow engine.
   - Support retries with backoff, idempotency keys, timeouts, cancellation, dead-letter queues, leases, and recovery after restart.
   - Every task records requester, owner, inputs, outputs, timestamps, status, cost, and evidence.
5. **Execution and integrations**
   - Tool registry with typed schemas, health checks, least-privilege credentials, allowlists, rate limits, and per-tool audit.
   - Real MCP client connections and protocol negotiation; metadata alone must never appear as a connected tool.
   - Sandboxed code execution and controlled browser/file/API operations.
6. **Independent quality and security**
   - Acceptance tests derived from task requirements.
   - QA workers must inspect actual artifacts and test results, not merely vote on a proposal description.
   - Security checks, dependency scanning, secret scanning, policy checks, and artifact provenance.
   - Failed gates block release and route work back to the responsible team.
7. **Finance and procurement**
   - Separate simulated ledger from production payment integrations.
   - Reconcile provider webhooks, use idempotent payment intents, double-entry accounting, limits, approval thresholds, and immutable audit events.
   - No agent can transfer money, place trades, or commit a financial liability without explicit policy authorization and required human approval.
8. **Memory and knowledge**
   - Tenant-scoped, source-linked knowledge with retention rules, provenance, deletion workflows, and permission-aware retrieval.
   - Separate task context, durable company knowledge, and user preferences.
9. **Monitoring and governance**
   - Health/readiness endpoints, structured logs, metrics, traces, alerting, cost dashboards, incident workflow, backup/restore tests, and disaster recovery.
   - Boardroom decisions must reference task evidence and policy results. A simulated review must remain clearly labelled as simulated.
10. **User experience**
    - CEO command centre, department work queues, task timeline, live execution trace, approvals inbox, QA evidence viewer, integration health, finance controls, and audit explorer.

## Delivery sequence

### Stage 0 — Stabilise the current codebase
- Fix frontend/backend voice request contract and preserve the browser session ID.
- Fix Boardroom response parsing to consume its actual reviewer transcript.
- Add regression tests and CI for the contracts.
- Inventory all routes and classify each as public, authenticated, privileged, or internal.
- Add authentication and default-deny authorization before exposing write routes publicly.
- Add database migrations and production-safe configuration; do not rely on a local SQLite file for multi-worker production.

### Stage 1 — Real company workflow
- Add objectives, projects, tasks, dependencies, assignments, acceptance criteria, and task event history.
- Add department queues and manager delegation.
- Build deterministic routing first; only then add model-assisted planning.
- Add approvals and escalation rules.

### Stage 2 — Real execution
- Add durable workers and queue monitoring.
- Add tool registry and first real integrations.
- Run tools with scoped credentials, sandboxing, timeouts, and evidence capture.
- Add cancellation, retries, and recovery.

### Stage 3 — Independent verification
- Generate tests and acceptance checks from task contracts.
- Store artifacts, logs, test reports, and provenance.
- Block completion unless required evidence exists and gates pass.
- Add human release approval for sensitive changes.

### Stage 4 — Production operations
- Add PostgreSQL, Redis-backed queue/workflow infrastructure, object storage, secret management, observability, backups, CI/CD, and deployment environments.
- Add tenant isolation, security review, load testing, recovery exercises, and operational runbooks.
- Enable carefully bounded 24/7 operation with on-call alerts and spend limits.

## Non-negotiable autonomy and safety rules

- Agents may plan and execute only within explicit, revocable permissions.
- No unrestricted shell, production database, financial transfer, external publication, account deletion, or deployment privileges by default.
- High-impact actions require a named human approver and an auditable approval record.
- Never mark a task complete without verifiable output and acceptance evidence.
- Never report a tool as connected unless a live health check and authenticated call succeed.
- Never claim 24/7 availability without deployed workers, durable state, monitoring, and recovery tests.
- The Boardroom demo review is not a release approval system.

## Definition of done

Crafti-Up can be called an autonomous company platform only when a user can submit an objective, see it decomposed into traceable tasks, watch authorised agents execute real tools, inspect saved artifacts and test evidence, approve sensitive actions, recover failed work, and receive a truthful completion report—with access controls and audit trails enforced end to end.
