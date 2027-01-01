# Crafti-Up

Interactive organization map and multi-agent command center for **93 AI agents across 24 departments**, built with **Node.js (>=22)**, **Express 5**, vanilla **HTML/CSS/SVG/JavaScript**, and a persistent **JSON file database** (`data/crafti_up_db.json`).

## Architecture

- **Backend:** Node.js (>=22, ES Modules) + Express 5 (`server.js`) listening on `PORT` (defaults to `3000`).
- **Frontend:** Static HTML, CSS, SVG, and vanilla JavaScript served from `public/`:
  - `/` (`public/home.html`) — Interactive radial organization map with monochrome standby / colored active department routing, CEO-led Boardroom & SOP delegation, closed-loop review controls, and per-agent open MCP panels.
  - `/harness` (`public/harness.html`) — DeepSeek Harness (`dsh`) multi-agent chat workspace wired to all 93 agents, durable event-sourced sessions, plugin/tool trace cards, live event log inspector, and OpenUltron ElevenLabs voice playback.
  - `/console` (`public/dashboard.html`) — Treasury, simulated Banking ledger, and Boardroom meeting log.
  - `/agency` (`public/agency.html`) — Autonomous Agency execution view and memory log.
  - `/voice.js` — Floating OpenUltron voice/chat interface backed by DeepSeek Harness and 3-tier TTS: free **Edge Neural TTS** (`@andresaya/edge-tts`), optional **ElevenLabs API**, and built-in **Browser Web Speech API** fallback.
- **Data & Persistence:** File-based JSON store (`lib/store.js` → `data/crafti_up_db.json`) with atomic writes and a SHA-256 hash-chained double-entry ledger (`node:crypto`). Initial agent/department records are seeded from `data/crafti_agents_snapshot.json` and auto-equipped with open MCP configuration profiles.
- **Core Modules (`lib/`):**
  - `lib/deepseek-harness.js` — DeepSeek Harness (`deepseek-ai/deepseek-harness`) runtime adapter for Node 22+ featuring an everything-is-a-plugin context, hook waterfalls (`agent/pre-step`, `tools/pre-execute`, `tools/post-execute`), 8 built-in org/memory/governance plugins, append-only `SessionEvent` logs (`store.harnessSessions`), DeepSeek API tool-calling loop, and zero-key local plugin fallback.
  - `lib/routing.js` — Strict per-department command routing, CEO Elena → Boardroom SOPs → Team Lead → Employee task delegation, and active wire/stage calculation.
  - `lib/review-loop.js` — Closed-loop review state machine: `submit_to_lead`, `lead_send_back`, `lead_approve`, `transfer_dept`, `head_board_review`, `head_send_back`, `ceo_reject`, and `ceo_approve`.
  - `lib/mcps.js` — Registry of 76 open/community MCP server profiles (e.g., `@21st-dev/magic`, `figma-developer-mcp`, `semgrep-mcp`, `@playwright/mcp`, `@upstash/context7-mcp`) mapped across all 93 agents and 24 departments.
  - `lib/boardroom.js` — Records CEO Boardroom SOP meetings, Head sign-off meetings, and cross-department handoff meetings into `store.boardMeetings`.
  - `lib/ultron.js` — OpenUltron command router connected to DeepSeek Harness (dispatches work orders to CEO Elena, handles memory/status/agent chats, and triggers agent training).
  - `lib/payments.js` — Simulated payment intent endpoint (mock mode by default).
  - `lib/assistant.js` — Local intent-classification assistant for `/api/voice/command`.
- **Optional AI Gateway:** Uses `@google/genai` server-side when `GEMINI_API_KEY` is configured in the environment.

## Local Development

```sh
npm install
cp .env.example .env   # optional; customize env vars
npm run dev            # starts Express server on http://localhost:3000
```

## Verification & Tests

```sh
npm run build          # syntax checks server.js and lib/*.js via node --check
npm run lint           # same syntax checks across all server modules
node --test lib/routing.test.js lib/mcps.test.js lib/review-loop.test.js
```

## Key API Endpoints

- `GET /health` — Health check.
- `GET /api/db/status` — Database path, size, and table row counts.
- `GET /api/v2/snapshot` — Full directory, agents, departments, runtime bots, tables, active work state, and MCP catalog/summary.
- `GET /api/mcps` — Open MCP server catalog and per-department assignment summary.
- `GET /api/work/active` — Active routed tasks and stage/review wire state.
- `POST /api/work/dispatch` — Route an objective to CEO Elena and convene the Boardroom for SOP drafting.
- `POST /api/work/active/:taskId/stage` — Step between `boardroom`, `lead_briefing`, and `executing`.
- `POST /api/work/active/:taskId/review` — Execute closed-loop review actions (`submit_to_lead`, `lead_send_back`, `lead_approve`, `transfer_dept`, `head_board_review`, `head_send_back`, `ceo_reject`, `ceo_approve`).
- `DELETE /api/work/active` / `DELETE /api/work/active/:taskId` — Stand down active work and return departments to monochrome standby.
- `PUT /api/v2/agents/:agentId/capabilities` — Update an agent's skill scores, tags, and MCP tool metadata.
- `PUT /api/v2/agents/:agentId/runtime-link` — Link a directory agent to a runtime bot record.
- `GET /api/boardroom` & `GET /api/boardroom/debate` — List Boardroom meetings or run a rule-based demo review.
- `GET /api/ledger` & `GET /api/ledger/verify` — View ledger entries and verify SHA-256 hash-chain integrity.
- `POST /api/ultron/command` & `POST /api/ultron/train-all` — Send commands to Ultron or run agent training updates.
- `GET /api/ultron/voice-config` & `POST /api/ultron/speak` — Return 3-tier TTS config (`@andresaya/edge-tts` default, optional ElevenLabs, browser fallback) and synthesize MP3 speech server-side.
- `GET /api/harness/status` & `GET /api/harness/plugins` — DeepSeek Harness runtime status, Node compatibility info, and loaded plugin/tool registry.
- `GET/POST /api/harness/sessions`, `GET/DELETE /api/harness/sessions/:sessionId`, & `POST /api/harness/chat` — Durable event-sourced agent chat sessions bridged with OpenUltron.
- `POST /api/generate` & `POST /api/agency/execute` — Optional Gemini-backed endpoints (requires `GEMINI_API_KEY`).

## Environment Variables

See `.env.example` (never commit real secrets):

- `PORT` — HTTP port (default `3000`).
- `CRAFTI_DB_PATH` — Writable path for the JSON database file (default `./data/crafti_up_db.json`).
- `DEEPSEEK_API_KEY` / `DEEPSEEK_BASE_URL` / `DEEPSEEK_MODEL` / `DEEPSEEK_REASONING_EFFORT` — DeepSeek Harness API settings (server-side only; falls back to the local plugin loop when `DEEPSEEK_API_KEY` is unset).
- `TTS_PROVIDER` / `EDGE_TTS_VOICE` — Default TTS engine (`edge` via `@andresaya/edge-tts`, free neural voices) and voice name (default `en-US-ChristopherNeural`).
- `ELEVENLABS_API_KEY` / `ELEVENLABS_VOICE_ID` / `ELEVENLABS_MODEL_ID` — Optional ElevenLabs REST TTS credentials and voice settings (server-side only).
- `GEMINI_API_KEY` — Optional server-side Gemini API key.
- `GROQ_API_KEY` / `GROQ_MODEL` — Optional server-side provider settings.
- `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` — Optional Stripe keys (payment endpoint runs in simulated mode by default).

## Deployment

### Railway (Recommended for persistent JSON storage)

`railway.json` uses **Nixpacks** to install dependencies, run `npm run build`, and start the Express server with `npm start` (`node server.js`). The server listens on Railway's `PORT` and exposes `/health`.

To persist `crafti_up_db.json` across deploys, attach a **Railway Volume** mounted at `/data` and set:

```sh
CRAFTI_DB_PATH=/data/crafti_up_db.json
```

### Vercel

`vercel.json` routes all requests to `server.js` using `@vercel/node`.

> **Persistence caveat:** Vercel serverless functions use an ephemeral filesystem. Writes to `data/crafti_up_db.json` will not persist reliably across serverless invocations. Use Railway with a persistent volume (or swap the store for a hosted database) if you need durable writes in production.

## Honest Limitations & Security Notes

- **MCP entries are configuration metadata:** The 76 open MCP servers assigned to the 93 agents store authentic package names, categories, source repositories, and purposes—the server does not connect to or execute remote MCP servers.
- **Simulated finance & governance modes:** `/api/payment/process` runs in simulated/mock mode, Treasury runs in `DRY_RUN`, and deterministic Boardroom reviews are not independent production or financial authorizations.
- **Authentication:** Write endpoints (agent capability edits, active work dispatch/review, assistant teaching, simulated payments) do not yet enforce user authentication. Add authorization before exposing this service to untrusted users.
- **Legacy artifacts:** The earlier Python/FastAPI source files (`crafti-up-app/app_and_demo.py`, `firm_db.py`, `requirements.txt`) and separate Firebase Genkit `functions/` service referenced by older docs are no longer present in this repository. Only blueprint/static reference assets remain under `crafti-up-app/`.


## Supervised autonomous task worker

- Queued work is claimed only when `DEEPSEEK_API_KEY` is configured and the endpoint is valid. Without it, tasks remain queued and the status API reports the blocker.
- Each claimed task runs through the remote DeepSeek Harness as the selected employee, then stores the response, model, session ID, and tool results as `review_required`. Generated text is not treated as approved or completed work.
- Provider failures use bounded exponential backoff (three attempts maximum); expired leases are recovered on a later poll. The worker no longer fabricates task completion or generates random replacement objectives.
- Polling is controlled by `CRAFTI_WORKER_INTERVAL_MS` (default 15000 ms, bounded between 5000 and 300000 ms).
- The worker uses the JSON file store and is designed for one active server instance. Multiple replicas require a transactional shared queue and lease mechanism.
- Harness tools are currently internal application tools. The MCP directory remains metadata; remote MCP execution, customer calls, email sending, social publishing, external file editing, and deployment still require real provider adapters and scoped permissions.
