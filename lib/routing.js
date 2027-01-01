/**
 * Pure CEO-led delegation, Boardroom SOP generation, and active-work state helpers.
 *
 * Chain of command:
 *   Owner -> Ultron -> CEO Elena (id 1) -> Department Head (Director)
 *         -> Boardroom Discussion & SOPs -> Team Lead -> Individual Employee Tasks
 */

import { getMcpsForAgent } from "./mcps.js";
import { initReviewState, PHASE_LABELS } from "./review-loop.js";

export const COORDINATOR_ID = 1; // CEO Elena

export const WORK_STAGES = ["boardroom", "lead_briefing", "executing"];

export const DEPARTMENT_RULES = [
  {
    dept_id: 2,
    sop_prefix: "SD",
    patterns: [
      /\b(?:website|web\s*site|web\s*app|webapp|landing\s*page|frontend|front-end|backend|back-end|fullstack|full-stack|api|endpoint|react|vue|angular|nextjs|html|css|javascript|typescript|code|coding|program|software|develop|build\s+(?:an?\s+)?app|mobile\s*app|feature|refactor|dashboard|portal|ecommerce|e-commerce|storefront|page)\b/i,
    ],
    summaryFor: (obj) => `Architecting and building: ${obj}`,
    sopTemplates: [
      { title: "Architecture & Modularity", rule: (obj) => `Define clear system boundaries, folder structure, and data flow for: ${obj}` },
      { title: "Core Implementation & API", rule: (obj) => `Implement validated frontend/backend modules with clean error handling for: ${obj}` },
      { title: "Integration & Verification", rule: (obj) => `Connect UI to live routes, verify responsiveness, and pass syntax/build checks for: ${obj}` },
    ],
    specialistTasks: [
      (obj) => `Build core UI components, layout markup, and state wiring for: ${obj}`,
      (obj) => `Implement API integration, validation, edge-case handling, and polish for: ${obj}`,
    ],
    taskByTier: {
      Director: (obj) => `Approve technical architecture, SOPs, and milestones for: ${obj}`,
      Lead: (obj) => `Break down Boardroom SOPs into engineering subtasks and review deliverables for: ${obj}`,
      Mid: (obj) => `Build modular components, styling, and integration for: ${obj}`,
    },
  },
  {
    dept_id: 3,
    sop_prefix: "UX",
    patterns: [
      /\b(?:website|web\s*site|web\s*app|webapp|landing\s*page|ui|ux|design|wireframe|prototype|mockup|layout|figma|brand\s*kit|interface|dashboard|portal|redesign|ecommerce|e-commerce|storefront|visual)\b/i,
    ],
    summaryFor: (obj) => `Designing UI/UX system and layouts for: ${obj}`,
    sopTemplates: [
      { title: "Visual Hierarchy & Tokens", rule: (obj) => `Establish cohesive palette, typography scale, spacing, and contrast rules for: ${obj}` },
      { title: "Responsive Layout Blueprint", rule: (obj) => `Design desktop and mobile breakpoints with clear navigation and zero overflow for: ${obj}` },
      { title: "Interaction & Accessibility", rule: (obj) => `Specify hover, focus, empty, and error states meeting WCAG contrast standards for: ${obj}` },
    ],
    specialistTasks: [
      (obj) => `Create typography, color tokens, and desktop/mobile layout grids for: ${obj}`,
      (obj) => `Craft interaction states, micro-copy, accessibility focus rings, and QA handoff for: ${obj}`,
    ],
    taskByTier: {
      Director: (obj) => `Set design direction, approve UX SOPs, and sign off on hierarchy for: ${obj}`,
      Lead: (obj) => `Translate UX SOPs into component specs and delegate visual tasks for: ${obj}`,
      Mid: (obj) => `Produce typography, color tokens, and interaction states for: ${obj}`,
    },
  },
  {
    dept_id: 4,
    sop_prefix: "SEC",
    patterns: [
      /\b(?:security|cyber|cybersecurity|pentest|penetration|vulnerability|vulnerabilities|cve|threat|hardening|rbac|firewall|xss|csrf|sql\s*injection|hack|breach|malware|encrypt|encryption|owasp|secops)\b/i,
      /\bsecurity\s+audit\b/i,
      /\baudit\b(?!.*\b(?:financial|finance|accounting|tax|budget|ledger|payroll|legal|contract|gdpr|compliance|policy)\b)/i,
    ],
    summaryFor: (obj) => `Auditing threats, hardening defenses, and verifying controls for: ${obj}`,
    sopTemplates: [
      { title: "Threat Modeling & Scope", rule: (obj) => `Map attack surface, auth boundaries, and sensitive data flows for: ${obj}` },
      { title: "Vulnerability Scanning", rule: (obj) => `Execute static analysis, dependency checks, and OWASP Top 10 review for: ${obj}` },
      { title: "Hardening & Sign-Off", rule: (obj) => `Enforce input sanitization, least-privilege RBAC, and verify zero critical findings for: ${obj}` },
    ],
    specialistTasks: [
      (obj) => `Inspect input validation, injection defenses, and auth/session handling for: ${obj}`,
      (obj) => `Audit dependencies, secret hygiene, RBAC rules, and compile remediation checklist for: ${obj}`,
    ],
    taskByTier: {
      Director: (obj) => `Lead threat modeling, approve security SOPs, and issue sign-off for: ${obj}`,
      Lead: (obj) => `Turn security SOPs into scan assignments and triage severity ratings for: ${obj}`,
      Mid: (obj) => `Harden auth, input sanitization, and access controls for: ${obj}`,
    },
  },
  {
    dept_id: 5,
    sop_prefix: "QA",
    patterns: [
      /\b(?:qa|quality\s*assurance|test|testing|tests|bug|bugs|regression|e2e|playwright|cypress|unit\s*test|verify|verification|acceptance)\b/i,
    ],
    summaryFor: (obj) => `Running test suites and defect verification for: ${obj}`,
    sopTemplates: [
      { title: "Acceptance Criteria Matrix", rule: (obj) => `Define pass/fail criteria covering happy paths and edge cases for: ${obj}` },
      { title: "Automated Test Execution", rule: (obj) => `Run unit, integration, and browser E2E suites without regressions for: ${obj}` },
      { title: "Defect Triage & Release Gate", rule: (obj) => `Document reproducible defects with severity and confirm clean re-test for: ${obj}` },
    ],
    specialistTasks: [
      (obj) => `Execute functional and edge-case test scripts and record pass/fail evidence for: ${obj}`,
      (obj) => `Verify browser UI, mobile layout, error states, and log defect repro steps for: ${obj}`,
    ],
    taskByTier: {
      Director: (obj) => `Approve QA SOPs and release quality gates for: ${obj}`,
      Lead: (obj) => `Convert QA SOPs into automated and manual test assignments for: ${obj}`,
      Mid: (obj) => `Execute edge-case checks and log reproduction steps for: ${obj}`,
    },
  },
  {
    dept_id: 6,
    sop_prefix: "OPS",
    patterns: [
      /\b(?:devops|cloud|deploy|deployment|docker|kubernetes|k8s|ci\/cd|cicd|pipeline|aws|gcp|azure|terraform|server|hosting|container|containers|infrastructure|scaling|uptime|nginx)\b/i,
    ],
    summaryFor: (obj) => `Configuring cloud infrastructure and deployment for: ${obj}`,
    sopTemplates: [
      { title: "Environment Blueprint", rule: (obj) => `Specify runtime config, env vars, secrets handling, and scaling limits for: ${obj}` },
      { title: "CI/CD Pipeline & Rollout", rule: (obj) => `Automate lint, build, staging deployment, and rollback safeguards for: ${obj}` },
      { title: "Monitoring & Health Checks", rule: (obj) => `Configure readiness probes, error alerts, and post-deploy verification for: ${obj}` },
    ],
    specialistTasks: [
      (obj) => `Configure container/runtime specs, build scripts, and env templates for: ${obj}`,
      (obj) => `Verify health checks, logging, zero-downtime rollout, and rollback steps for: ${obj}`,
    ],
    taskByTier: {
      Director: (obj) => `Approve infrastructure SOPs and rollout plan for: ${obj}`,
      Lead: (obj) => `Assign CI/CD pipeline, container, and monitoring tasks from SOPs for: ${obj}`,
      Mid: (obj) => `Provision runtime environments and verify health checks for: ${obj}`,
    },
  },
  {
    dept_id: 7,
    sop_prefix: "DATA",
    patterns: [
      /\b(?:database|db|sql|postgres|postgresql|mysql|mongodb|redis|schema|migration|migrations|query|index|indexes|etl|warehouse|data\s*pipeline|analytics\s*data|bigquery)\b/i,
    ],
    summaryFor: (obj) => `Designing schemas, indexes, and data pipelines for: ${obj}`,
    sopTemplates: [
      { title: "Schema & Integrity Rules", rule: (obj) => `Define normalized tables, constraints, and backward-compatible migrations for: ${obj}` },
      { title: "Query & Index Optimization", rule: (obj) => `Profile hot paths, add targeted indexes, and enforce parameterized queries for: ${obj}` },
      { title: "Backup & Validation", rule: (obj) => `Verify migration rollback safety and run integrity checks for: ${obj}` },
    ],
    specialistTasks: [
      (obj) => `Draft schema definitions, constraints, and migration scripts for: ${obj}`,
      (obj) => `Optimize query plans, index coverage, and integrity validation checks for: ${obj}`,
    ],
    taskByTier: {
      Director: (obj) => `Govern data SOPs, reliability, and retention rules for: ${obj}`,
      Lead: (obj) => `Split schema and ETL SOPs across engineering specialists for: ${obj}`,
      Mid: (obj) => `Build ETL transforms and validate data integrity for: ${obj}`,
    },
  },
  {
    dept_id: 8,
    sop_prefix: "AI",
    patterns: [
      /\b(?:ai|ml|machine\s*learning|neural|model|llm|fine-tune|finetune|training|train\s+model|embedding|embeddings|rag|inference|dataset|nlp|computer\s*vision)\b/i,
    ],
    summaryFor: (obj) => `Training and evaluating AI/ML models for: ${obj}`,
    sopTemplates: [
      { title: "Dataset & Evaluation Spec", rule: (obj) => `Define clean training splits, guardrails, and objective eval metrics for: ${obj}` },
      { title: "Model Training & Tuning", rule: (obj) => `Run reproducible training or prompt-tuning experiments for: ${obj}` },
      { title: "Inference & Safety Gate", rule: (obj) => `Benchmark latency, hallucination rate, and fallback behavior for: ${obj}` },
    ],
    specialistTasks: [
      (obj) => `Curate datasets, preprocessing, and embedding indexes for: ${obj}`,
      (obj) => `Run evaluation harnesses, latency benchmarks, and safety checks for: ${obj}`,
    ],
    taskByTier: {
      Director: (obj) => `Approve AI/ML SOPs, model choice, and benchmarks for: ${obj}`,
      Lead: (obj) => `Coordinate tuning and eval assignments from Boardroom SOPs for: ${obj}`,
      Mid: (obj) => `Curate datasets, embeddings, and inference pipelines for: ${obj}`,
    },
  },
  {
    dept_id: 9,
    sop_prefix: "PMO",
    patterns: [/\b(?:project\s*plan|roadmap|sprint|milestone|milestones|timeline|scrum|kanban|backlog|deliverable|schedule\s+project|pmo)\b/i],
    summaryFor: (obj) => `Planning milestones, scope, and sprint execution for: ${obj}`,
    specialistTasks: [
      (obj) => `Map task dependencies, owners, and target milestone dates for: ${obj}`,
      (obj) => `Compile risk log, blocker escalation steps, and status cadence for: ${obj}`,
    ],
    taskByTier: {
      Director: (obj) => `Approve roadmap SOPs, timeline, and risk register for: ${obj}`,
      Lead: (obj) => `Break down Boardroom SOPs into sprint backlog tickets for: ${obj}`,
      Mid: (obj) => `Track task progress, blockers, and status updates for: ${obj}`,
    },
  },
  {
    dept_id: 10,
    sop_prefix: "IT",
    patterns: [/\b(?:it\s*support|helpdesk|network|vpn|workstation|hardware|laptop|printer|tech\s*ops|dns|sysadmin|active\s*directory)\b/i],
    specialistTasks: [
      (obj) => `Diagnose endpoints, network connectivity, and DNS/VPN health for: ${obj}`,
      (obj) => `Apply patches, verify access provisioning, and close tickets for: ${obj}`,
    ],
    summaryFor: (obj) => `Resolving systems, networking, and IT operations for: ${obj}`,
    taskByTier: {
      Director: (obj) => `Oversee IT SOPs, uptime SLAs, and escalation paths for: ${obj}`,
      Lead: (obj) => `Dispatch diagnostic and access tasks from SOPs for: ${obj}`,
      Mid: (obj) => `Fulfill technical support tickets and patching for: ${obj}`,
    },
  },
  {
    dept_id: 11,
    sop_prefix: "RD",
    patterns: [/\b(?:r&d|research\s+and\s+development|feasibility|experiment|innovation|poc|proof\s*of\s*concept|whitepaper|benchmark)\b/i],
    specialistTasks: [
      (obj) => `Run technical experiments and gather comparative metrics for: ${obj}`,
      (obj) => `Document trade-offs, risks, and prototype recommendation for: ${obj}`,
    ],
    summaryFor: (obj) => `Conducting R&D experiments and feasibility analysis for: ${obj}`,
    taskByTier: {
      Director: (obj) => `Approve R&D SOPs and discovery hypotheses for: ${obj}`,
      Lead: (obj) => `Assign PoC builds and benchmark reviews from SOPs for: ${obj}`,
      Mid: (obj) => `Run benchmarks and document technical findings for: ${obj}`,
    },
  },
  {
    dept_id: 12,
    sop_prefix: "HR",
    patterns: [/\b(?:hr|human\s*resources|hire|hiring|recruit|recruiting|recruitment|onboarding|interview|interviews|payroll|employee|culture|benefits|talent)\b/i],
    specialistTasks: [
      (obj) => `Draft role scorecard, job description, and sourcing checklist for: ${obj}`,
      (obj) => `Prepare structured interview rubric and onboarding plan for: ${obj}`,
    ],
    summaryFor: (obj) => `Managing hiring, onboarding, and people operations for: ${obj}`,
    taskByTier: {
      Director: (obj) => `Approve HR SOPs, workforce plan, and policy standards for: ${obj}`,
      Lead: (obj) => `Assign recruiting and onboarding steps from SOPs for: ${obj}`,
      Mid: (obj) => `Prepare role descriptions and onboarding steps for: ${obj}`,
    },
  },
  {
    dept_id: 13,
    sop_prefix: "FIN",
    patterns: [/\b(?:finance|financial|accounting|accounts|budget|budgeting|invoice|invoices|treasury|ledger|balance\s*sheet|cashflow|cash\s*flow|tax|taxes|profit|loss|p&l|expense|expenses|bookkeeping|financial\s+audit)\b/i],
    specialistTasks: [
      (obj) => `Reconcile ledger entries, invoices, and cash-flow lines for: ${obj}`,
      (obj) => `Audit variance against budget and draft summary report for: ${obj}`,
    ],
    summaryFor: (obj) => `Preparing financial models, budgets, and ledger checks for: ${obj}`,
    taskByTier: {
      Director: (obj) => `Approve financial SOPs, treasury exposure, and budget for: ${obj}`,
      Lead: (obj) => `Assign reconciliation and forecast checks from SOPs for: ${obj}`,
      Mid: (obj) => `Audit invoices, expense lines, and reports for: ${obj}`,
    },
  },
  {
    dept_id: 14,
    sop_prefix: "MKT",
    patterns: [/\b(?:marketing|market\s*research|seo|sem|campaign|campaigns|ads|advertising|growth|funnel|conversion|branding|lead\s*gen|email\s*campaign|launch\s*plan|go-to-market|gtm|audience|positioning)\b/i],
    sopTemplates: [
      { title: "Audience & Positioning", rule: (obj) => `Validate target ICP, value proposition, and competitor matrix for: ${obj}` },
      { title: "Channel & Funnel Plan", rule: (obj) => `Select acquisition channels, SEO keywords, and conversion KPIs for: ${obj}` },
      { title: "Creative Copy & Measurement", rule: (obj) => `Draft test variants, tracking tags, and attribution targets for: ${obj}` },
    ],
    specialistTasks: [
      (obj) => `Analyze audience segments, competitor gaps, and SEO keywords for: ${obj}`,
      (obj) => `Draft campaign copy variants, landing CTAs, and KPI tracking sheet for: ${obj}`,
    ],
    summaryFor: (obj) => `Running market research and growth campaign for: ${obj}`,
    taskByTier: {
      Director: (obj) => `Approve marketing SOPs, positioning, and KPI targets for: ${obj}`,
      Lead: (obj) => `Break down growth SOPs into research and copy assignments for: ${obj}`,
      Mid: (obj) => `Analyze audience segments and draft ad copy for: ${obj}`,
    },
  },
  {
    dept_id: 15,
    sop_prefix: "SLS",
    patterns: [/\b(?:sales|outreach|cold\s*email|prospect|prospecting|crm|pipeline|deal|deals|closing|pitch\s*deck|quota|lead\s*list|enterprise\s*sales)\b/i],
    specialistTasks: [
      (obj) => `Build qualified prospect list and account research notes for: ${obj}`,
      (obj) => `Draft outbound cadence, objection handlers, and CRM updates for: ${obj}`,
    ],
    summaryFor: (obj) => `Executing sales outreach and deal progression for: ${obj}`,
    taskByTier: {
      Director: (obj) => `Approve sales SOPs, target accounts, and revenue plan for: ${obj}`,
      Lead: (obj) => `Assign outbound and qualification tasks from SOPs for: ${obj}`,
      Mid: (obj) => `Research prospects and update CRM pipeline for: ${obj}`,
    },
  },
  {
    dept_id: 16,
    sop_prefix: "BD",
    patterns: [/\b(?:business\s*development|bizdev|partnership|partnerships|alliance|alliances|joint\s*venture|b2b\s*partner|strategic\s*growth|expansion)\b/i],
    specialistTasks: [
      (obj) => `Map target strategic partners and mutual value cases for: ${obj}`,
      (obj) => `Prepare partner briefing deck and outreach package for: ${obj}`,
    ],
    summaryFor: (obj) => `Building strategic partnerships and expansion deals for: ${obj}`,
    taskByTier: {
      Director: (obj) => `Approve partnership SOPs and executive alignment for: ${obj}`,
      Lead: (obj) => `Assign target evaluations and deal-term briefs from SOPs for: ${obj}`,
      Mid: (obj) => `Prepare partner briefs and outreach packages for: ${obj}`,
    },
  },
  {
    dept_id: 17,
    sop_prefix: "CS",
    patterns: [/\b(?:customer\s*support|customer\s*service|ticket|tickets|help\s*center|faq|refund|escalation|sla|client\s*care|complaint)\b/i],
    specialistTasks: [
      (obj) => `Resolve priority customer cases following approved SOP tone for: ${obj}`,
      (obj) => `Update help-center FAQs and document root-cause escalations for: ${obj}`,
    ],
    summaryFor: (obj) => `Handling customer tickets, FAQs, and resolutions for: ${obj}`,
    taskByTier: {
      Director: (obj) => `Approve support SOPs, CSAT targets, and escalations for: ${obj}`,
      Lead: (obj) => `Triage ticket queues and delegate case resolution for: ${obj}`,
      Mid: (obj) => `Draft empathetic responses and resolve cases for: ${obj}`,
    },
  },
  {
    dept_id: 18,
    sop_prefix: "LEG",
    patterns: [/\b(?:legal|compliance|gdpr|hipaa|soc2|terms\s*of\s*service|privacy\s*policy|contract|contracts|nda|patent|trademark|regulatory|regulation|policy|legal\s+audit|compliance\s+audit)\b/i],
    specialistTasks: [
      (obj) => `Redline clauses, liability caps, and regulatory disclosures for: ${obj}`,
      (obj) => `Compile GDPR/compliance verification checklist and sign-off log for: ${obj}`,
    ],
    summaryFor: (obj) => `Reviewing contracts, regulations, and compliance risk for: ${obj}`,
    taskByTier: {
      Director: (obj) => `Approve legal SOPs, risk sign-off, and guidance for: ${obj}`,
      Lead: (obj) => `Assign clause reviews and policy gap checks from SOPs for: ${obj}`,
      Mid: (obj) => `Draft compliance checklists and documentation for: ${obj}`,
    },
  },
  {
    dept_id: 19,
    sop_prefix: "ADM",
    patterns: [/\b(?:admin|administration|office|facilities|scheduling|calendar\s*ops|travel|document\s*filing|clerk|operations\s*desk)\b/i],
    specialistTasks: [
      (obj) => `Coordinate schedules, rooms, and logistics checklists for: ${obj}`,
      (obj) => `Organize filings, records, and operational follow-ups for: ${obj}`,
    ],
    summaryFor: (obj) => `Coordinating administrative operations and schedules for: ${obj}`,
    taskByTier: {
      Director: (obj) => `Approve admin SOPs and operational resourcing for: ${obj}`,
      Lead: (obj) => `Assign logistics, scheduling, and filing tasks for: ${obj}`,
      Mid: (obj) => `Execute administrative checklist and records for: ${obj}`,
    },
  },
  {
    dept_id: 20,
    sop_prefix: "PRO",
    patterns: [/\b(?:procurement|vendor|vendors|supplier|suppliers|rfp|purchase\s*order|sourcing|contract\s*pricing|supply\s*chain)\b/i],
    specialistTasks: [
      (obj) => `Compare supplier quotes, SLAs, and pricing matrices for: ${obj}`,
      (obj) => `Verify purchase orders, compliance terms, and delivery dates for: ${obj}`,
    ],
    summaryFor: (obj) => `Sourcing vendors, RFPs, and purchasing terms for: ${obj}`,
    taskByTier: {
      Director: (obj) => `Approve procurement SOPs, vendor picks, and caps for: ${obj}`,
      Lead: (obj) => `Assign RFP comparison and PO verification tasks for: ${obj}`,
      Mid: (obj) => `Verify purchase orders and delivery timelines for: ${obj}`,
    },
  },
  {
    dept_id: 21,
    sop_prefix: "PR",
    patterns: [/\b(?:pr|public\s*relations|press\s*release|media|journalist|spokesperson|crisis\s*comms|announcement|interview\s*prep)\b/i],
    specialistTasks: [
      (obj) => `Draft press release, executive quotes, and FAQ sheet for: ${obj}`,
      (obj) => `Build journalist outreach list and media-monitoring tracker for: ${obj}`,
    ],
    summaryFor: (obj) => `Drafting press releases and media outreach for: ${obj}`,
    taskByTier: {
      Director: (obj) => `Approve PR SOPs, public narrative, and briefing for: ${obj}`,
      Lead: (obj) => `Assign press release and reporter outreach tasks for: ${obj}`,
      Mid: (obj) => `Track media mentions and press kit assets for: ${obj}`,
    },
  },
  {
    dept_id: 22,
    sop_prefix: "CNT",
    patterns: [/\b(?:content|blog|article|copywriting|copy|newsletter|documentation|docs|guide|script|white\s*paper|editing|editorial|case\s*study)\b/i],
    specialistTasks: [
      (obj) => `Draft primary article/documentation following voice SOP for: ${obj}`,
      (obj) => `Edit structure, clarity, SEO formatting, and CTAs for: ${obj}`,
    ],
    summaryFor: (obj) => `Writing and editing editorial copy for: ${obj}`,
    taskByTier: {
      Director: (obj) => `Approve editorial SOPs, voice, and calendar for: ${obj}`,
      Lead: (obj) => `Assign drafting and copy-edit tasks from SOPs for: ${obj}`,
      Mid: (obj) => `Draft articles, documentation, and CTAs for: ${obj}`,
    },
  },
  {
    dept_id: 23,
    sop_prefix: "SOC",
    patterns: [/\b(?:social\s*media|instagram|tiktok|youtube|twitter|linkedin|reels|shorts|video|thumbnail|podcast|influencer|creator|post\s+content|tweets)\b/i],
    specialistTasks: [
      (obj) => `Produce video scripts, hooks, and cutdown storyboard for: ${obj}`,
      (obj) => `Prepare captions, thumbnail copy, and community reply plan for: ${obj}`,
    ],
    summaryFor: (obj) => `Producing social media posts and video assets for: ${obj}`,
    taskByTier: {
      Director: (obj) => `Approve social SOPs, calendar, and channel mix for: ${obj}`,
      Lead: (obj) => `Assign creative hooks and copy tasks from SOPs for: ${obj}`,
      Mid: (obj) => `Produce captions, graphics, and social cutdowns for: ${obj}`,
    },
  },
  {
    dept_id: 24,
    sop_prefix: "FT",
    patterns: [/\b(?:fintech|trading|crypto|defi|blockchain|smart\s*contract|token|quant|arbitrage|portfolio|wallet|payments|stripe|usdt|btc|eth|forex)\b/i],
    specialistTasks: [
      (obj) => `Validate payment rails, risk limits, and dry-run invariants for: ${obj}`,
      (obj) => `Backtest signals and verify settlement ledger audit trail for: ${obj}`,
    ],
    summaryFor: (obj) => `Executing fintech, trading, and payment operations for: ${obj}`,
    taskByTier: {
      Director: (obj) => `Approve fintech SOPs, risk limits, and strategy for: ${obj}`,
      Lead: (obj) => `Assign algorithm and settlement tasks from SOPs for: ${obj}`,
      Mid: (obj) => `Backtest signals and verify settlement logs for: ${obj}`,
    },
  },
];

const WORK_VERB_RE =
  /\b(?:make|build|create|develop|design|audit|scan|harden|check|fix|debug|test|qa|deploy|ship|launch|run|write|draft|research|analyze|plan|schedule|optimize|migrate|train|setup|set\s*up|configure|prepare|produce|review|hire|recruit|reconcile|pitch|sell|source|publish|refactor|implement|execute|assign|handle|manage|need|want)\b/i;

const NON_WORK_RE =
  /^(?:hi|hello|hey|yo|sup|good\s+(?:morning|afternoon|evening)|greetings|thanks|thank\s+you|bye|goodbye)\b/i;

export function shouldRouteAsWorkCommand(text) {
  const clean = String(text || "").trim();
  if (!clean) return false;
  const query = clean.replace(/^(?:ultron|hey ultron|ok ultron|jarvis|hey jarvis)[\s,]+/i, "").trim();
  if (!query) return false;

  if (NON_WORK_RE.test(query)) return false;
  if (/^(?:how is my pc|system status|pc stats|performance|open\s+|lock my pc|lock computer|brightness\s*\d+|clean temporary|clear cache|what'?s on my screen|look at my screen|screen read|vision mode|enable vision|time\b|what time|weather|rain|forecast|search the web|search for|google|remember that|store in memory|note that|where did i park|my parking|what do you remember|new mail|unread email|check inbox|calendar|meetings|stand down|clear all|stop all|reset map)/i.test(query)) {
    return false;
  }

  if (/pilot mode|autonomous mode/i.test(query)) return true;

  const matchedDept = DEPARTMENT_RULES.some((rule) =>
    rule.patterns.some((re) => re.test(query))
  );
  if (matchedDept) return true;

  return WORK_VERB_RE.test(query) && query.split(/\s+/).length >= 3;
}

function buildDepartmentSops(rule, deptName, shortObj) {
  const prefix = rule.sop_prefix || `D${rule.dept_id}`;
  const templates = rule.sopTemplates || [
    { title: "Scope & Standards", rule: (obj) => `Align objective scope, constraints, and acceptance criteria for: ${obj}` },
    { title: "Structured Execution", rule: (obj) => `Execute primary ${deptName} deliverables against quality checklist for: ${obj}` },
    { title: "Review & Sign-Off", rule: (obj) => `Verify output completeness, document results, and report to CEO Elena for: ${obj}` },
  ];
  return templates.map((tpl, idx) => ({
    code: `SOP-${prefix}-${idx + 1}`,
    dept_id: rule.dept_id,
    dept_name: deptName,
    title: tpl.title,
    rule: tpl.rule(shortObj),
    owner_tier: idx === 0 ? "Director" : idx === 1 ? "Lead" : "Mid",
  }));
}

/**
 * Routes an objective strictly through CEO Elena -> active Department Head(s)
 * -> Boardroom discussion & SOPs -> Team Lead -> distinct Employee tasks.
 */
export function routeObjectiveToDepartments(objective, agents = [], departments = []) {
  const cleanObj = String(objective || "").trim();
  const shortObj = cleanObj.length > 96 ? `${cleanObj.slice(0, 93).trim()}...` : cleanObj;
  const deptNameById = new Map(departments.map((d) => [Number(d.id), d.name]));
  const ceo = agents.find((a) => Number(a.id) === COORDINATOR_ID) || {
    id: COORDINATOR_ID,
    name: "CEO Elena",
    role: "Chief Executive Officer (CEO)",
  };

  let matchedRules = DEPARTMENT_RULES.filter((rule) =>
    rule.patterns.some((re) => re.test(cleanObj))
  );

  if (matchedRules.length === 0) {
    matchedRules = DEPARTMENT_RULES.filter((r) => r.dept_id === 2 || r.dept_id === 3);
  }

  const seenDept = new Set();
  const activeRules = matchedRules
    .filter((r) => {
      if (seenDept.has(r.dept_id)) return false;
      seenDept.add(r.dept_id);
      return true;
    })
    .sort((a, b) => a.dept_id - b.dept_id);

  const selectedDepts = [];
  const assignments = [];
  const wirePairs = [];
  const wireKeys = new Set();
  const allSops = [];
  const discussion = [];

  const pushWire = (fromId, toId) => {
    if (!fromId || !toId || fromId === toId) return;
    const key = `${fromId}->${toId}`;
    if (!wireKeys.has(key)) {
      wireKeys.add(key);
      wirePairs.push([Number(fromId), Number(toId)]);
    }
  };

  const deptNamesList = activeRules
    .map((r) => deptNameById.get(r.dept_id) || `Department ${r.dept_id}`)
    .join(", ");

  discussion.push({
    speaker: ceo.name,
    agent_id: Number(ceo.id),
    role: "CEO · Boardroom Chair",
    dept_id: 1,
    dept_name: "Executive Management",
    stage: "boardroom",
    message: `Order received from Ultron: "${shortObj}". Convening Boardroom strictly with ${deptNamesList} to finalize SOPs before assigning Team Leads and employees.`,
    vote: "APPROVE",
  });

  for (const rule of activeRules) {
    const deptAgents = agents.filter((a) => Number(a.dept_id) === rule.dept_id);
    if (deptAgents.length === 0) continue;

    const deptName = deptNameById.get(rule.dept_id) || deptAgents[0].dept || `Department ${rule.dept_id}`;
    const deptSops = buildDepartmentSops(rule, deptName, shortObj);
    allSops.push(...deptSops);

    const director = deptAgents.find((a) => a.tier === "Director") || deptAgents[0];
    const lead = deptAgents.find((a) => a.tier === "Lead") || director;
    const specialists = deptAgents.filter((a) => a.tier !== "Director" && a.tier !== "Lead");
    const deptAgentIds = new Set(deptAgents.map((a) => Number(a.id)));

    discussion.push({
      speaker: director.name,
      agent_id: Number(director.id),
      role: `${deptName} Head`,
      dept_id: rule.dept_id,
      dept_name: deptName,
      stage: "boardroom",
      message: `Proposing ${deptSops.length} SOPs for ${deptName}: ${deptSops.map((s) => `${s.code} (${s.title})`).join(", ")}. Once approved, I'll brief ${lead.name} to assign individual employee tasks.`,
      vote: "APPROVE",
    });

    selectedDepts.push({
      dept_id: rule.dept_id,
      dept_name: deptName,
      summary: rule.summaryFor(shortObj),
      director_id: Number(director.id),
      director_name: director.name,
      lead_id: Number(lead.id),
      lead_name: lead.name,
      sops: deptSops,
    });

    // Director assignment
    const dirSop = deptSops[0];
    assignments.push({
      agent_id: Number(director.id),
      agent_name: director.name,
      dept_id: rule.dept_id,
      dept_name: deptName,
      role: director.role,
      tier: director.tier,
      assigned_by: ceo.name,
      assigned_by_id: Number(ceo.id),
      sop_code: dirSop.code,
      sop_title: dirSop.title,
      stage_unlocked: "boardroom",
      mcps: Array.isArray(director.mcp) && director.mcp.length ? director.mcp : getMcpsForAgent(director),
      task: `${dirSop.code}: ${rule.taskByTier.Director(shortObj)}`,
    });

    // Lead assignment (if distinct from director)
    if (lead && lead.id !== director.id) {
      const leadSop = deptSops[1] || deptSops[0];
      assignments.push({
        agent_id: Number(lead.id),
        agent_name: lead.name,
        dept_id: rule.dept_id,
        dept_name: deptName,
        role: lead.role,
        tier: lead.tier,
        assigned_by: director.name,
        assigned_by_id: Number(director.id),
        sop_code: leadSop.code,
        sop_title: leadSop.title,
        stage_unlocked: "lead_briefing",
        mcps: Array.isArray(lead.mcp) && lead.mcp.length ? lead.mcp : getMcpsForAgent(lead),
        task: `${leadSop.code}: ${rule.taskByTier.Lead(shortObj)}`,
      });
    }

    // Individual distinct specialist/employee assignments delegated by Team Lead
    specialists.forEach((emp, idx) => {
      const empSop = deptSops[Math.min(idx + 1, deptSops.length - 1)] || deptSops[0];
      const specTaskFn =
        (Array.isArray(rule.specialistTasks) && rule.specialistTasks[idx % rule.specialistTasks.length]) ||
        rule.taskByTier.Mid;
      assignments.push({
        agent_id: Number(emp.id),
        agent_name: emp.name,
        dept_id: rule.dept_id,
        dept_name: deptName,
        role: emp.role,
        tier: emp.tier,
        assigned_by: lead.name,
        assigned_by_id: Number(lead.id),
        sop_code: empSop.code,
        sop_title: empSop.title,
        stage_unlocked: "executing",
        mcps: Array.isArray(emp.mcp) && emp.mcp.length ? emp.mcp : getMcpsForAgent(emp),
        task: `${empSop.code}: ${specTaskFn(shortObj)}`,
      });
    });

    // Build exact reporting wires for this department
    for (const agent of deptAgents) {
      const parentId = agent.reports_to != null ? Number(agent.reports_to) : null;
      if (parentId === COORDINATOR_ID && agent.tier === "Director") {
        pushWire(COORDINATOR_ID, agent.id);
      } else if (parentId && deptAgentIds.has(parentId)) {
        pushWire(parentId, agent.id);
      }
    }
  }

  discussion.push({
    speaker: ceo.name,
    agent_id: Number(ceo.id),
    role: "CEO · Final SOP Sign-Off",
    dept_id: 1,
    dept_name: "Executive Management",
    stage: "boardroom",
    message: `Boardroom SOPs approved (${allSops.length} total). Department Heads cleared to brief Team Leads and distribute employee-level tasks. All other departments stay on standby.`,
    vote: "APPROVE",
  });

  return {
    objective: cleanObj,
    coordinator_id: COORDINATOR_ID,
    coordinator_name: ceo.name,
    departments: selectedDepts,
    assignments,
    wire_pairs: wirePairs,
    boardroom: {
      meeting_id: null,
      status: "Passed",
      approved_by: ceo.name,
      discussion,
      sops: allSops,
      created_at: new Date().toISOString(),
    },
  };
}

/**
 * Creates a persisted active task record ready for store.activeTasks.
 */
export function createActiveTaskRecord(
  objective,
  agents = [],
  departments = [],
  source = "command",
  initialStage = "executing"
) {
  const routed = routeObjectiveToDepartments(objective, agents, departments);
  const stage = WORK_STAGES.includes(initialStage) ? initialStage : "executing";
  const record = {
    id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    source,
    status: "active",
    stage,
    stage_label:
      stage === "boardroom"
        ? "Boardroom & SOPs"
        : stage === "lead_briefing"
        ? "Team Lead Briefing"
        : "Employees Executing",
    created_at: new Date().toISOString(),
    ...routed,
  };
  record.review = initReviewState(record);
  return record;
}

function tierRank(tier) {
  if (tier === "Executive") return 0;
  if (tier === "Director") return 1;
  if (tier === "Lead") return 2;
  return 3;
}

function isAssignmentActiveInStage(assignment, stage) {
  const current = WORK_STAGES.includes(stage) ? stage : "executing";
  const rank = tierRank(assignment.tier);
  if (current === "boardroom") return rank <= 1; // CEO + Directors in boardroom making SOPs
  if (current === "lead_briefing") return rank <= 2; // Directors briefing Team Leads on SOPs
  return true; // Executing: CEO + Directors + Team Leads + all Employees
}

/**
 * Flattens all currently active tasks into lookup structures shared by
 * the API snapshot and the radial map renderer, respecting each task's stage.
 */
export function buildActiveWorkState(activeTasks = []) {
  const valid = Array.isArray(activeTasks)
    ? activeTasks.filter((t) => t && t.status !== "cleared" && Array.isArray(t.assignments))
    : [];

  const activeAgentIds = new Set();
  const activeDeptIds = new Set();
  const wireKeySet = new Set();
  const activeWires = [];
  const handoffBridges = [];
  const sendbackWires = [];
  const sendbackKeys = new Set();
  const handoffKeys = new Set();
  const agentTasks = {};
  const deptTasks = {};

  for (const task of valid) {
    const stage = WORK_STAGES.includes(task.stage) ? task.stage : "executing";
    const taskActiveAgents = new Set([COORDINATOR_ID]);
    const rev = task.review || {
      cycle: 1,
      phase: stage === "boardroom" ? "boardroom_sop" : stage === "lead_briefing" ? "lead_briefing" : "employee_work",
      phase_label: PHASE_LABELS[stage === "boardroom" ? "boardroom_sop" : stage === "lead_briefing" ? "lead_briefing" : "employee_work"],
      active_direction: "down",
      feedback: null,
      sendback_count: 0,
      transfers_count: 0,
      handoff_from_dept_id: null,
      handoff_to_dept_id: null,
      history: [],
    };
    const dir = rev.active_direction || "down";

    for (const dept of task.departments || []) {
      const dId = Number(dept.dept_id);
      activeDeptIds.add(dId);
      if (!deptTasks[dId]) {
        deptTasks[dId] = {
          dept_id: dId,
          dept_name: dept.dept_name,
          task_id: task.id,
          objective: task.objective,
          summary: dept.summary,
          stage,
          stage_label: task.stage_label || (stage === "boardroom" ? "Boardroom & SOPs" : stage === "lead_briefing" ? "Team Lead Briefing" : "Employees Executing"),
          director_id: dept.director_id ?? null,
          director_name: dept.director_name || null,
          lead_id: dept.lead_id ?? null,
          lead_name: dept.lead_name || null,
          sops: Array.isArray(dept.sops) ? dept.sops : [],
          meeting_id: task.boardroom?.meeting_id ?? null,
          review: {
            cycle: rev.cycle || 1,
            phase: rev.phase,
            phase_label: rev.phase_label || PHASE_LABELS[rev.phase] || rev.phase,
            active_direction: dir,
            feedback: rev.feedback || null,
            sendback_count: rev.sendback_count || 0,
            transfers_count: rev.transfers_count || 0,
            handoff_from_dept_id: rev.handoff_from_dept_id ?? null,
            handoff_to_dept_id: rev.handoff_to_dept_id ?? null,
          },
          agents: [],
        };
      }
    }

    // Build cross-dept transfer bridge wire when handoff is active
    if (rev.handoff_from_dept_id && rev.handoff_to_dept_id && rev.handoff_from_dept_id !== rev.handoff_to_dept_id) {
      const fromDept = (task.departments || []).find((d) => Number(d.dept_id) === Number(rev.handoff_from_dept_id));
      const toDept = (task.departments || []).find((d) => Number(d.dept_id) === Number(rev.handoff_to_dept_id));
      if (fromDept?.director_id && toDept?.director_id) {
        const hk = `${fromDept.director_id}->${toDept.director_id}`;
        if (!handoffKeys.has(hk)) {
          handoffKeys.add(hk);
          handoffBridges.push([Number(fromDept.director_id), Number(toDept.director_id)]);
        }
      }
    }

    for (const a of task.assignments || []) {
      const aId = Number(a.agent_id);
      const dId = Number(a.dept_id);
      const unlocked = isAssignmentActiveInStage(a, stage);
      if (unlocked) {
        activeAgentIds.add(aId);
        taskActiveAgents.add(aId);
      }
      activeDeptIds.add(dId);
      const agentMcps = Array.isArray(a.mcps) ? a.mcps : [];

      const entry = {
        task_id: task.id,
        objective: task.objective,
        task: a.task,
        dept_id: dId,
        dept_name: a.dept_name,
        role: a.role,
        tier: a.tier,
        assigned_by: a.assigned_by || "CEO Elena",
        sop_code: a.sop_code || null,
        sop_title: a.sop_title || null,
        mcps: agentMcps,
        review_phase: rev.phase,
        active_direction: dir,
        active_now: unlocked,
        stage,
      };
      if (unlocked) {
        agentTasks[aId] = entry;
      }
      if (deptTasks[dId]) {
        deptTasks[dId].agents.push({
          agent_id: aId,
          agent_name: a.agent_name,
          tier: a.tier,
          role: a.role,
          task: a.task,
          assigned_by: a.assigned_by || "CEO Elena",
          sop_code: a.sop_code || null,
          sop_title: a.sop_title || null,
          mcps: agentMcps,
          active_now: unlocked,
        });
      }
    }

    for (const pair of task.wire_pairs || []) {
      if (!Array.isArray(pair) || pair.length !== 2) continue;
      const fromId = Number(pair[0]);
      const toId = Number(pair[1]);
      // Only illuminate wires whose source AND destination are unlocked in the current stage
      if (!taskActiveAgents.has(fromId) || !taskActiveAgents.has(toId)) continue;
      const key = `${fromId}->${toId}`;
      if (!wireKeySet.has(key)) {
        wireKeySet.add(key);
        activeWires.push([fromId, toId]);
      }
      if (dir === "sendback") {
        if (!sendbackKeys.has(key)) {
          sendbackKeys.add(key);
          sendbackWires.push([fromId, toId]);
        }
      }
    }
  }

  return {
    active_task_count: valid.length,
    active_agent_ids: [...activeAgentIds].sort((a, b) => a - b),
    active_dept_ids: [...activeDeptIds].sort((a, b) => a - b),
    active_wires: activeWires,
    sendback_wires: sendbackWires,
    handoff_bridges: handoffBridges,
    agent_tasks: agentTasks,
    dept_tasks: deptTasks,
  };
}

/**
 * Returns true strictly if the wire [parentId -> childId] is actively used
 * in any current task at its current delegation stage.
 */
export function isWireActive(parentId, childId, activeTasks = []) {
  const from = Number(parentId);
  const to = Number(childId);
  const state = buildActiveWorkState(activeTasks);
  return state.active_wires.some(([f, t]) => f === from && t === to);
}
