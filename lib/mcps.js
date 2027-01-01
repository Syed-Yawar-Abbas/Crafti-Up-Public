/**
 * Open MCP (Model Context Protocol) Registry for Crafti-Up
 * Maps authentic open/community MCP servers to all 24 departments and 93 agents.
 * Note: Entries record MCP server metadata & package references for agent capability profiles.
 */

export const MCP_CATALOG = {
  // Executive & Productivity
  "notion-mcp": { name: "Notion MCP", package: "@notionhq/notion-mcp-server", source: "github.com/makenotion/notion-mcp-server", category: "Knowledge", purpose: "Read/write SOPs, wikis, board notes, and executive specs." },
  "linear-mcp": { name: "Linear MCP", package: "@linear/mcp-server", source: "github.com/linear/linear-mcp", category: "Planning", purpose: "Manage roadmaps, sprint issues, cycles, and sign-offs." },
  "slack-mcp": { name: "Slack MCP", package: "@modelcontextprotocol/server-slack", source: "github.com/modelcontextprotocol/servers", category: "Comms", purpose: "Coordinate approvals, handoffs, and department alerts." },
  "google-workspace-mcp": { name: "Google Workspace MCP", package: "@googleworkspace/mcp-server", source: "github.com/googleworkspace/mcp", category: "Office", purpose: "Docs, Sheets, Calendar, Gmail, and Drive coordination." },
  "sequential-thinking-mcp": { name: "Sequential Thinking MCP", package: "@modelcontextprotocol/server-sequential-thinking", source: "github.com/modelcontextprotocol/servers", category: "Reasoning", purpose: "Structured multi-step executive and architecture reasoning." },
  "memory-mcp": { name: "Memory Graph MCP", package: "@modelcontextprotocol/server-memory", source: "github.com/modelcontextprotocol/servers", category: "Memory", purpose: "Persistent knowledge-graph memory across meetings and tasks." },

  // Software Development
  "github-mcp": { name: "GitHub MCP", package: "@github/github-mcp-server", source: "github.com/github/github-mcp-server", category: "Code", purpose: "Inspect repos, branches, PR reviews, commits, and issues." },
  "context7-mcp": { name: "Context7 MCP", package: "@upstash/context7-mcp", source: "github.com/upstash/context7", category: "Docs", purpose: "Fetch up-to-date, version-accurate framework documentation." },
  "filesystem-mcp": { name: "Filesystem MCP", package: "@modelcontextprotocol/server-filesystem", source: "github.com/modelcontextprotocol/servers", category: "Code", purpose: "Read, edit, and organize project source files safely." },
  "git-mcp": { name: "Git MCP", package: "mcp-server-git", source: "github.com/modelcontextprotocol/servers", category: "Code", purpose: "Inspect diffs, history, blame, and branch merges." },
  "eslint-mcp": { name: "ESLint MCP", package: "@eslint/mcp", source: "github.com/eslint/eslint", category: "Quality", purpose: "Run lint rules and static JavaScript/TypeScript diagnostics." },

  // UI/UX & Product Design (featuring 21st.dev Magic MCP!)
  "21st-dev-magic-mcp": { name: "21st.dev Magic MCP", package: "@21st-dev/magic", source: "github.com/21st-dev/magic-mcp", category: "UI/UX", purpose: "Search 12,000+ React/Tailwind/shadcn components and generate polished UI." },
  "figma-developer-mcp": { name: "Figma Developer MCP", package: "figma-developer-mcp", source: "github.com/GLips/Figma-Context-MCP", category: "Design", purpose: "Read Figma frames, design tokens, spacing, and typography." },
  "storybook-mcp": { name: "Storybook MCP", package: "@storybook/mcp", source: "github.com/storybookjs/mcp", category: "Design System", purpose: "Inspect UI component stories, states, and design system docs." },
  "shadcn-ui-mcp": { name: "shadcn/ui MCP", package: "shadcn-ui-mcp-server", source: "github.com/Jpisnice/shadcn-ui-mcp-server", category: "UI/UX", purpose: "Retrieve accessible component source, blocks, and themes." },
  "playwright-mcp": { name: "Playwright MCP", package: "@playwright/mcp", source: "github.com/microsoft/playwright-mcp", category: "Testing", purpose: "Drive real browsers, verify layouts, screenshots, and flows." },

  // Cybersecurity
  "semgrep-mcp": { name: "Semgrep MCP", package: "semgrep-mcp", source: "github.com/semgrep/mcp", category: "Security", purpose: "Static analysis scan for vulnerabilities and OWASP issues." },
  "trivy-mcp": { name: "Trivy MCP", package: "trivy-mcp-server", source: "github.com/aquasecurity/trivy", category: "Security", purpose: "Scan containers, dependencies, and IaC for CVEs." },
  "owasp-zap-mcp": { name: "OWASP ZAP MCP", package: "zap-mcp-server", source: "github.com/zaproxy/zaproxy", category: "Security", purpose: "Dynamic web app security checks and header verification." },
  "snyk-mcp": { name: "Snyk MCP", package: "snyk-mcp-server", source: "github.com/snyk/snyk-cli", category: "Security", purpose: "Dependency vulnerability audits and remediation patches." },
  "nuclei-mcp": { name: "Nuclei MCP", package: "nuclei-mcp-server", source: "github.com/projectdiscovery/nuclei", category: "Security", purpose: "Template-based security misconfiguration scanning." },

  // Quality Assurance
  "vitest-mcp": { name: "Vitest MCP", package: "vitest-mcp-server", source: "github.com/vitest-dev/vitest", category: "Testing", purpose: "Execute unit and integration test suites with coverage." },
  "cypress-mcp": { name: "Cypress MCP", package: "cypress-mcp-server", source: "github.com/cypress-io/cypress", category: "Testing", purpose: "Component and browser regression test automation." },
  "lighthouse-mcp": { name: "Lighthouse MCP", package: "lighthouse-mcp-server", source: "github.com/GoogleChrome/lighthouse", category: "Performance", purpose: "Audit performance, Core Web Vitals, SEO, and accessibility." },
  "axe-a11y-mcp": { name: "Axe Accessibility MCP", package: "axe-mcp-server", source: "github.com/dequelabs/axe-core", category: "Accessibility", purpose: "Automated WCAG contrast, ARIA, and keyboard checks." },

  // DevOps & Cloud
  "docker-mcp": { name: "Docker MCP", package: "docker-mcp-server", source: "github.com/docker/mcp-servers", category: "Infra", purpose: "Build, inspect, and troubleshoot container images and compose." },
  "kubernetes-mcp": { name: "Kubernetes MCP", package: "mcp-server-kubernetes", source: "github.com/Flux159/mcp-server-kubernetes", category: "Infra", purpose: "Manage clusters, pods, deployments, logs, and rollouts." },
  "terraform-mcp": { name: "Terraform MCP", package: "@hashicorp/terraform-mcp-server", source: "github.com/hashicorp/terraform-mcp-server", category: "IaC", purpose: "Validate infrastructure modules, plans, and state drift." },
  "aws-mcp": { name: "AWS MCP", package: "awslabs-mcp-servers", source: "github.com/awslabs/mcp", category: "Cloud", purpose: "Cloud infrastructure docs, IAM review, and cost optimization." },
  "prometheus-mcp": { name: "Prometheus MCP", package: "prometheus-mcp-server", source: "github.com/pab1it0/prometheus-mcp-server", category: "Monitoring", purpose: "Query uptime metrics, latency alerts, and error budgets." },
  "grafana-mcp": { name: "Grafana MCP", package: "mcp-grafana", source: "github.com/grafana/mcp-grafana", category: "Observability", purpose: "Inspect dashboards, incidents, traces, and Loki logs." },

  // Database & Data Engineering
  "postgres-mcp": { name: "PostgreSQL MCP", package: "@modelcontextprotocol/server-postgres", source: "github.com/modelcontextprotocol/servers", category: "Database", purpose: "Inspect schemas, explain query plans, and run safe reads." },
  "supabase-mcp": { name: "Supabase MCP", package: "@supabase/mcp-server-supabase", source: "github.com/supabase-community/supabase-mcp", category: "Database", purpose: "Manage migrations, RLS policies, and edge functions." },
  "redis-mcp": { name: "Redis MCP", package: "redis-mcp-server", source: "github.com/redis/mcp-redis", category: "Cache", purpose: "Inspect cache keys, TTL policies, and throughput." },
  "mongodb-mcp": { name: "MongoDB MCP", package: "mongodb-mcp-server", source: "github.com/mongodb-js/mongodb-mcp-server", category: "Database", purpose: "Aggregate collections, validate schemas, and index tuning." },
  "dbt-mcp": { name: "dbt MCP", package: "dbt-mcp", source: "github.com/dbt-labs/dbt-mcp", category: "Data", purpose: "Run analytics models, lineage traces, and data tests." },

  // AI & ML
  "huggingface-mcp": { name: "Hugging Face MCP", package: "@huggingface/mcp-server", source: "github.com/huggingface/mcp-server", category: "AI/ML", purpose: "Search open models, datasets, spaces, and eval benchmarks." },
  "ollama-mcp": { name: "Ollama MCP", package: "ollama-mcp-server", source: "github.com/rawveg/ollama-mcp", category: "AI/ML", purpose: "Manage local model pulls, embeddings, and inference calls." },
  "qdrant-mcp": { name: "Qdrant MCP", package: "mcp-server-qdrant", source: "github.com/qdrant/mcp-server-qdrant", category: "Vector DB", purpose: "Semantic retrieval, vector indexing, and RAG evaluation." },
  "arxiv-mcp": { name: "arXiv MCP", package: "arxiv-mcp-server", source: "github.com/blazickjp/arxiv-mcp-server", category: "Research", purpose: "Search, summarize, and benchmark latest AI research papers." },
  "e2b-sandbox-mcp": { name: "E2B Sandbox MCP", package: "@e2b/mcp-server", source: "github.com/e2b-dev/mcp-server", category: "Sandbox", purpose: "Execute Python experiments safely in isolated sandboxes." },

  // Project Management
  "jira-mcp": { name: "Jira MCP", package: "mcp-atlassian", source: "github.com/sooperset/mcp-atlassian", category: "Planning", purpose: "Track epics, sprint burndowns, dependencies, and Confluence." },
  "asana-mcp": { name: "Asana MCP", package: "asana-mcp-server", source: "github.com/roychri/mcp-server-asana", category: "Planning", purpose: "Coordinate deliverables, owners, and milestone status." },

  // IT Support & Tech Ops
  "cloudflare-mcp": { name: "Cloudflare MCP", package: "@cloudflare/mcp-server-cloudflare", source: "github.com/cloudflare/mcp-server-cloudflare", category: "Network", purpose: "Manage DNS, Workers, WAF rules, and edge caching." },
  "sentry-mcp": { name: "Sentry MCP", package: "@sentry/mcp-server", source: "github.com/getsentry/sentry-mcp", category: "Reliability", purpose: "Triage runtime exceptions, stack traces, and regressions." },
  "tailscale-mcp": { name: "Tailscale MCP", package: "tailscale-mcp-server", source: "github.com/tailscale/tailscale", category: "Network", purpose: "Audit zero-trust mesh access, ACLs, and device health." },

  // Research & Development
  "exa-mcp": { name: "Exa Search MCP", package: "exa-mcp-server", source: "github.com/exa-labs/exa-mcp-server", category: "Search", purpose: "Neural web search for competitors, papers, and technical benchmarks." },
  "fetch-mcp": { name: "Fetch MCP", package: "mcp-server-fetch", source: "github.com/modelcontextprotocol/servers", category: "Web", purpose: "Retrieve and convert technical web pages into clean markdown." },
  "brave-search-mcp": { name: "Brave Search MCP", package: "@modelcontextprotocol/server-brave-search", source: "github.com/modelcontextprotocol/servers", category: "Search", purpose: "Live web and news search for market and technical verification." },

  // HR
  "greenhouse-mcp": { name: "Greenhouse MCP", package: "greenhouse-mcp-server", source: "github.com/greenhouse/mcp", category: "HR", purpose: "Manage candidate pipelines, scorecards, and hiring loops." },
  "google-calendar-mcp": { name: "Google Calendar MCP", package: "google-calendar-mcp", source: "github.com/nspady/google-calendar-mcp", category: "Scheduling", purpose: "Schedule interviews, boardroom reviews, and onboarding." },

  // Finance & Accounts
  "stripe-mcp": { name: "Stripe MCP", package: "@stripe/mcp", source: "github.com/stripe/agent-toolkit", category: "Payments", purpose: "Audit payments, invoices, refunds, and revenue metrics." },
  "quickbooks-mcp": { name: "QuickBooks MCP", package: "quickbooks-mcp-server", source: "github.com/intuit/quickbooks-mcp", category: "Accounting", purpose: "Reconcile ledger entries, P&L statements, and expenses." },
  "sheets-mcp": { name: "Google Sheets MCP", package: "mcp-google-sheets", source: "github.com/xing5/mcp-google-sheets", category: "Finance", purpose: "Financial models, variance tables, and forecast sheets." },

  // Marketing
  "ga4-mcp": { name: "Google Analytics MCP", package: "mcp-google-analytics", source: "github.com/googleanalytics/google-analytics-mcp", category: "Analytics", purpose: "Measure traffic funnels, conversions, and attribution." },
  "ahrefs-mcp": { name: "Ahrefs SEO MCP", package: "ahrefs-mcp-server", source: "github.com/ahrefs/mcp", category: "SEO", purpose: "Keyword research, backlink audits, and SERP gaps." },
  "mailchimp-mcp": { name: "Mailchimp MCP", package: "mailchimp-mcp-server", source: "github.com/mailchimp/mcp", category: "Campaigns", purpose: "Manage email segments, A/B copy tests, and open rates." },

  // Sales & Business Development
  "hubspot-mcp": { name: "HubSpot MCP", package: "@hubspot/mcp-server", source: "github.com/HubSpot/mcp-server", category: "CRM", purpose: "Manage accounts, deals, outreach sequences, and pipelines." },
  "salesforce-mcp": { name: "Salesforce MCP", package: "salesforce-mcp-server", source: "github.com/salesforcecli/mcp", category: "CRM", purpose: "Enterprise opportunity tracking, forecasts, and quotes." },
  "apollo-mcp": { name: "Apollo MCP", package: "apollo-mcp-server", source: "github.com/apolloio/mcp", category: "Prospecting", purpose: "Lead enrichment, ICP filtering, and outbound lists." },

  // Customer Support
  "zendesk-mcp": { name: "Zendesk MCP", package: "zendesk-mcp-server", source: "github.com/zendesk/mcp", category: "Support", purpose: "Triage tickets, macros, SLAs, and CSAT insights." },
  "intercom-mcp": { name: "Intercom MCP", package: "intercom-mcp-server", source: "github.com/intercom/mcp", category: "Support", purpose: "Manage live customer threads, help articles, and escalations." },

  // Legal & Compliance
  "docusign-mcp": { name: "DocuSign MCP", package: "docusign-mcp-server", source: "github.com/docusign/mcp", category: "Legal", purpose: "Track NDAs, MSAs, redlines, and signature status." },
  "vanta-mcp": { name: "Vanta Compliance MCP", package: "vanta-mcp-server", source: "github.com/VantaInc/vanta-mcp-server", category: "Compliance", purpose: "SOC 2, GDPR, and security evidence control verification." },
  "pdf-mcp": { name: "PDF Analysis MCP", package: "mcp-server-pdf", source: "github.com/modelcontextprotocol/servers", category: "Documents", purpose: "Extract and review contract clauses and policy PDFs." },

  // Admin & Procurement
  "airtable-mcp": { name: "Airtable MCP", package: "airtable-mcp-server", source: "github.com/domdomegg/airtable-mcp-server", category: "Ops", purpose: "Track vendor quotes, purchase orders, and asset registers." },

  // PR & Content
  "wordpress-mcp": { name: "WordPress MCP", package: "wordpress-mcp", source: "github.com/Automattic/wordpress-mcp", category: "CMS", purpose: "Draft, format, and publish blog articles and press releases." },
  "sanity-mcp": { name: "Sanity CMS MCP", package: "@sanity/mcp-server", source: "github.com/sanity-io/sanity-mcp-server", category: "CMS", purpose: "Structured editorial content, docs, and localization." },

  // Social Media & Content Production
  "youtube-mcp": { name: "YouTube MCP", package: "youtube-mcp-server", source: "github.com/zubeidhendricks/youtube-mcp-server", category: "Video", purpose: "Analyze video scripts, retention, metadata, and transcripts." },
  "canva-mcp": { name: "Canva MCP", package: "canva-mcp-server", source: "github.com/canva/mcp", category: "Creative", purpose: "Generate social visuals, carousels, and thumbnails." },
  "ffmpeg-mcp": { name: "FFmpeg Media MCP", package: "ffmpeg-mcp", source: "github.com/video-creator/ffmpeg-mcp", category: "Video", purpose: "Cut, caption, resize, and encode reels and shorts." },
  "instagram-graph-mcp": { name: "Instagram Graph MCP", package: "instagram-mcp-server", source: "github.com/jlbadano/ig-mcp", category: "Social", purpose: "Schedule posts, inspect insights, and moderate comments." },
  "buffer-mcp": { name: "Buffer Social MCP", package: "buffer-mcp-server", source: "github.com/bufferapp/mcp", category: "Social", purpose: "Coordinate multi-channel publishing queues and calendars." },

  // FinTech
  "ccxt-trading-mcp": { name: "CCXT Market Data MCP", package: "ccxt-mcp-server", source: "github.com/ccxt/ccxt", category: "Trading", purpose: "Query exchange orderbooks, candles, and dry-run signals." },
  "foundry-solidity-mcp": { name: "Foundry Solidity MCP", package: "foundry-mcp-server", source: "github.com/foundry-rs/foundry", category: "Web3", purpose: "Compile, fuzz-test, and audit smart contracts." },
  "etherscan-mcp": { name: "Etherscan MCP", package: "etherscan-mcp-server", source: "github.com/etherscan/mcp", category: "Web3", purpose: "Inspect verified contracts, gas profiles, and tx traces." },
};

export const DEPARTMENT_MCP_MAP = {
  1: { base: ["sequential-thinking-mcp", "notion-mcp", "slack-mcp", "memory-mcp"], exec: ["google-workspace-mcp", "linear-mcp"] },
  2: { base: ["github-mcp", "context7-mcp", "filesystem-mcp", "git-mcp"], director: ["linear-mcp"], lead: ["eslint-mcp", "playwright-mcp"], mid: ["eslint-mcp", "21st-dev-magic-mcp"] },
  3: { base: ["21st-dev-magic-mcp", "figma-developer-mcp", "shadcn-ui-mcp"], director: ["notion-mcp", "storybook-mcp"], lead: ["storybook-mcp", "playwright-mcp"], mid: ["storybook-mcp", "axe-a11y-mcp"] },
  4: { base: ["semgrep-mcp", "trivy-mcp", "snyk-mcp"], director: ["vanta-mcp", "github-mcp"], lead: ["owasp-zap-mcp", "github-mcp"], mid: ["nuclei-mcp", "owasp-zap-mcp"] },
  5: { base: ["playwright-mcp", "vitest-mcp", "lighthouse-mcp"], director: ["linear-mcp", "github-mcp"], lead: ["cypress-mcp", "axe-a11y-mcp"], mid: ["cypress-mcp", "axe-a11y-mcp"] },
  6: { base: ["docker-mcp", "kubernetes-mcp", "terraform-mcp"], director: ["aws-mcp", "grafana-mcp"], lead: ["aws-mcp", "prometheus-mcp"], mid: ["prometheus-mcp", "sentry-mcp"] },
  7: { base: ["postgres-mcp", "supabase-mcp", "dbt-mcp"], director: ["notion-mcp", "github-mcp"], lead: ["redis-mcp", "mongodb-mcp"], mid: ["redis-mcp", "mongodb-mcp"] },
  8: { base: ["huggingface-mcp", "ollama-mcp", "qdrant-mcp"], director: ["arxiv-mcp", "memory-mcp"], lead: ["e2b-sandbox-mcp", "github-mcp"], mid: ["e2b-sandbox-mcp", "arxiv-mcp"] },
  9: { base: ["linear-mcp", "jira-mcp", "notion-mcp"], director: ["slack-mcp", "google-workspace-mcp"], lead: ["asana-mcp", "github-mcp"], mid: ["asana-mcp", "slack-mcp"] },
  10: { base: ["cloudflare-mcp", "sentry-mcp", "tailscale-mcp"], director: ["slack-mcp", "grafana-mcp"], lead: ["docker-mcp", "prometheus-mcp"], mid: ["google-workspace-mcp", "filesystem-mcp"] },
  11: { base: ["exa-mcp", "arxiv-mcp", "context7-mcp"], director: ["notion-mcp", "sequential-thinking-mcp"], lead: ["fetch-mcp", "e2b-sandbox-mcp"], mid: ["fetch-mcp", "brave-search-mcp"] },
  12: { base: ["greenhouse-mcp", "notion-mcp", "google-calendar-mcp"], director: ["google-workspace-mcp", "slack-mcp"], lead: ["slack-mcp", "airtable-mcp"], mid: ["airtable-mcp", "google-workspace-mcp"] },
  13: { base: ["stripe-mcp", "quickbooks-mcp", "sheets-mcp"], director: ["notion-mcp", "sequential-thinking-mcp"], lead: ["airtable-mcp", "pdf-mcp"], mid: ["airtable-mcp", "pdf-mcp"] },
  14: { base: ["ga4-mcp", "ahrefs-mcp", "mailchimp-mcp"], director: ["notion-mcp", "hubspot-mcp"], lead: ["exa-mcp", "brave-search-mcp"], mid: ["canva-mcp", "brave-search-mcp"] },
  15: { base: ["hubspot-mcp", "salesforce-mcp", "apollo-mcp"], director: ["notion-mcp", "slack-mcp"], lead: ["google-calendar-mcp", "exa-mcp"], mid: ["google-calendar-mcp", "brave-search-mcp"] },
  16: { base: ["hubspot-mcp", "exa-mcp", "notion-mcp"], director: ["salesforce-mcp", "sequential-thinking-mcp"], lead: ["apollo-mcp", "google-calendar-mcp"], mid: ["apollo-mcp", "brave-search-mcp"] },
  17: { base: ["zendesk-mcp", "intercom-mcp", "slack-mcp"], director: ["linear-mcp", "notion-mcp"], lead: ["sentry-mcp", "linear-mcp"], mid: ["notion-mcp", "google-workspace-mcp"] },
  18: { base: ["docusign-mcp", "vanta-mcp", "pdf-mcp"], director: ["notion-mcp", "sequential-thinking-mcp"], lead: ["github-mcp", "google-workspace-mcp"], mid: ["airtable-mcp", "google-workspace-mcp"] },
  19: { base: ["google-workspace-mcp", "notion-mcp", "airtable-mcp"], director: ["slack-mcp", "linear-mcp"], lead: ["google-calendar-mcp", "slack-mcp"], mid: ["google-calendar-mcp", "pdf-mcp"] },
  20: { base: ["airtable-mcp", "stripe-mcp", "notion-mcp"], director: ["quickbooks-mcp", "docusign-mcp"], lead: ["docusign-mcp", "sheets-mcp"], mid: ["sheets-mcp", "pdf-mcp"] },
  21: { base: ["exa-mcp", "brave-search-mcp", "notion-mcp"], director: ["slack-mcp", "sequential-thinking-mcp"], lead: ["wordpress-mcp", "buffer-mcp"], mid: ["wordpress-mcp", "canva-mcp"] },
  22: { base: ["notion-mcp", "sanity-mcp", "wordpress-mcp"], director: ["ahrefs-mcp", "ga4-mcp"], lead: ["ahrefs-mcp", "exa-mcp"], mid: ["canva-mcp", "brave-search-mcp"] },
  23: { base: ["instagram-graph-mcp", "youtube-mcp", "canva-mcp"], director: ["buffer-mcp", "ga4-mcp"], lead: ["ffmpeg-mcp", "buffer-mcp"], mid: ["ffmpeg-mcp", "exa-mcp"] },
  24: { base: ["stripe-mcp", "ccxt-trading-mcp", "postgres-mcp"], director: ["foundry-solidity-mcp", "vanta-mcp"], lead: ["foundry-solidity-mcp", "etherscan-mcp"], mid: ["etherscan-mcp", "e2b-sandbox-mcp"] },
};

export function getMcpsForAgent(agent) {
  const deptId = Number(agent?.dept_id || 1);
  const spec = DEPARTMENT_MCP_MAP[deptId] || DEPARTMENT_MCP_MAP[1];
  const tier = agent?.tier || "Mid";
  const tierKey =
    tier === "Executive" ? "exec" :
    tier === "Director" ? "director" :
    tier === "Lead" ? "lead" :
    "mid";
  const keys = [...(spec.base || []), ...(spec[tierKey] || [])];
  const unique = Array.from(new Set(keys)).filter((k) => MCP_CATALOG[k]);
  return unique;
}

export function getMcpDetails(keys = []) {
  return (Array.isArray(keys) ? keys : [])
    .map((k) => (MCP_CATALOG[k] ? { id: k, ...MCP_CATALOG[k] } : { id: k, name: k, package: k, source: "", category: "Custom", purpose: "Custom configured MCP tool." }))
    .filter(Boolean);
}

/**
 * Idempotently equips every agent in the array with their respective open MCPs,
 * preserving any custom MCPs already uploaded.
 */
export function assignMcpsToAllAgents(agents = []) {
  let updatedCount = 0;
  for (const agent of agents) {
    const recommended = getMcpsForAgent(agent);
    const existing = Array.isArray(agent.mcp) ? agent.mcp : [];
    const merged = Array.from(new Set([...recommended, ...existing]));
    if (merged.length !== existing.length || merged.some((v, i) => v !== existing[i])) {
      agent.mcp = merged;
      updatedCount++;
    }
    if (!Array.isArray(agent.pipelines)) agent.pipelines = [];
  }
  return { totalAgents: agents.length, updatedCount };
}

export function getMcpDirectorySummary(agents = []) {
  const assignedUnique = new Set();
  let agentsWithMcps = 0;
  const byDept = {};

  for (const a of agents) {
    const list = Array.isArray(a.mcp) ? a.mcp : [];
    if (list.length > 0) agentsWithMcps++;
    list.forEach((m) => assignedUnique.add(m));
    const dId = Number(a.dept_id);
    if (!byDept[dId]) byDept[dId] = { dept_id: dId, dept_name: a.dept, agent_count: 0, mcps: new Set() };
    byDept[dId].agent_count++;
    list.forEach((m) => byDept[dId].mcps.add(m));
  }

  return {
    catalog_size: Object.keys(MCP_CATALOG).length,
    unique_mcps_assigned: assignedUnique.size,
    total_agents: agents.length,
    agents_with_mcps: agentsWithMcps,
    by_department: Object.values(byDept)
      .map((d) => ({ dept_id: d.dept_id, dept_name: d.dept_name, agent_count: d.agent_count, mcps: [...d.mcps] }))
      .sort((a, b) => a.dept_id - b.dept_id),
  };
}
