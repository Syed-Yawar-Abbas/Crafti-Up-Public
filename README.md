# Crafti-Up

Source repository for the Crafti-Up bot project.

## Crafti-Up Python application

The original Python project files and blueprint are in `crafti-up-app/`.
The SQLite database is intentionally not included because it may contain
account and ledger data. To run locally or in Colab:

```sh
python -m pip install -r crafti-up-app/requirements.txt
cd crafti-up-app
python firm_db.py
uvicorn app_and_demo:app --host 0.0.0.0 --port 8000
```

The dashboard at `/` is the interactive organization map. `/api/v2/snapshot`
reads the 93-agent directory, 24 departments, reporting and collaboration links,
skills, MCP metadata, and runtime-bot links from the same SQLite database used
by the rest of the app. The directory is initialized from
`crafti-up-app/crafti_agents_snapshot.json`; edits are saved in SQLite and are
not overwritten on restart. The `org_*` tables keep these records normalized
and link agents to runtime bots with foreign keys.
The notebook's existing `corporate_*` tables are synchronized into this
directory at startup and after its agent/MCP seeding and distillation steps;
profile uploads are written back to those legacy rows when present.

Select an agent to download its JSON template or upload a file with this shape:

```json
{
  "agent_id": 3,
  "skills": {
    "technical": 0.9,
    "comms": 0.85,
    "compliance": 0.95,
    "tags": ["Python", "Code review"]
  },
  "mcp": ["repository_search"]
}
```

Scores range from `0` to `1`; `skills` and `mcp` can be updated independently.
The profile panel also links a directory agent to an existing runtime bot.
MCP names and skills are stored as metadata only; this dashboard does not
connect to or execute MCP services. `/api/overview`, `/api/ledger`,
`/api/boardroom`, and `/api/dashboard` continue to serve the finance/demo data.
The Python voice assistant uses a local intent classifier and session context;
it is not yet a general-purpose LLM agent. The Boardroom endpoint is a
deterministic demo review, not an independent multi-agent debate. A Passed
review does not authorize production deployment or financial activity.

Set `CRAFTI_DB_PATH` to choose a writable database location.
The app runs in DRY_RUN mode by default. Several write endpoints (including
agent profile/runtime links, assistant teaching, and simulated payments) do not
yet enforce user authentication. Do not expose these operations to untrusted
users; add and test authorization before treating the service as production.
The payment endpoint is simulated and must not be represented as a real bank
integration.

GitHub stores this source code but does not run the Python API. This project
has not been deployed to a public web host.

## Gemini with Firebase Genkit

The server-side Gemini service is in `src/genkit-service.ts`; an example API
server and test page are in `functions/` and `public/`. This is source code,
not a deployed service. Install the server dependencies with:

```sh
npm install --prefix functions
```

For local testing, create `.env` from `.env.example`; this file is ignored by
Git. Node.js does not load `.env` automatically; with Node.js 20.6 or later,
start the compiled server using
`node --env-file=.env functions/lib/functions/src/index.js`.

Other server-side routes and background jobs can import and call the service:

```ts
import { generateAIContent } from "../src/genkit-service.js";
const text = await generateAIContent(prompt);
```

The example page uses Firebase Anonymous Authentication. Enable the Anonymous
provider in Firebase Authentication before testing. The API verifies Firebase
ID tokens and caps prompt size. Keep the Gemini key server-side. GitHub stores
the code but does not execute this backend.

```sh
npm --prefix functions run build
```

Do not commit Gemini keys or expose them in browser code.

## Firebase web app

`firebase-config.js` contains the Firebase web SDK configuration for the
`crafti-up` project. Install the Firebase SDK in your JavaScript app:

```sh
npm install firebase
```

Import `app` and `analytics` from `firebase.js` where needed. `analytics` is a
promise that resolves to the Analytics instance when supported, or `null` when
the current environment does not support Analytics.

The web configuration is intended to be included in client-side code; it is
not a Firebase Admin credential. Protect data with Firebase Security Rules and
restrict the API key in Google Cloud as appropriate. Firebase Authentication,
Firestore, and other services must be enabled and configured separately.

The Firebase console currently reports that this app is not linked to a Google
Analytics stream. The SDK config includes a `measurementId`, but Analytics
reporting requires linking or creating a stream for this app in the Firebase
console. Until then, Firebase app initialization works independently; skip
Analytics if you do not want reporting.

## Connect Colab

Open [the notebook in Google Colab](https://colab.research.google.com/github/Syed-Yawar-Abbas/Crafti-Up-Public/blob/main/Crafti-Up-Colab.ipynb)
and run its cells from top to bottom. `Crafti-Up-Colab.ipynb` is the canonical
notebook for running the Python app; use it instead of maintaining separate,
diverging copies. This uses a temporary Colab runtime; it does not deploy the
app as a permanent website. The dashboard's voice interface previews routing
only, and the organization map reflects bots registered in that demo database.
`GITHUB_TOKEN` is only needed if you choose to push additional changes from
Colab.

The notebook creates a separate demo database and does not upload or overwrite
your existing database.


## Railway deployment and persistence

The Python service is built from `crafti-up-app/Dockerfile` (set Railway's
service root directory to `/crafti-up-app`, or configure the Dockerfile path
accordingly). The container listens on Railway's `PORT` and exposes `/health`.

**Attach a Railway Volume before using the SQLite database for persistent data.**
Mount the volume at `/data` and set `CRAFTI_DB_PATH=/data/crafti_up_firm.db`.
Without a persistent volume, SQLite data stored in the container filesystem can
be lost when Railway replaces or redeploys the container. Back up the database
before changing mounts or deployment settings.

The Node/Genkit service under `functions/` is a separate service and is not
started by the Python Dockerfile. It must be deployed and configured separately
if you want to use its `/api/generate` endpoint. The Python app's voice endpoint
does not currently call that Genkit service.
