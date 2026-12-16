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

The read-only API endpoints are `/api/overview`, `/api/ledger`, and
`/api/boardroom`; `/` serves the live dashboard, and `/api/dashboard` supplies
its combined data snapshot. The dashboard visualizes the registered departments,
recorded workflows, demo ledger, and a browser-based voice routing preview. The
voice visualization does not execute agent commands.

Set `CRAFTI_DB_PATH` to choose a writable database location.
The app runs in DRY_RUN mode by default; do not expose it publicly without
adding authentication and reviewing the trading-related code.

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
and run its cells from top to bottom. This uses a temporary Colab runtime; it
does not deploy the app as a permanent website. `GITHUB_TOKEN` is only needed
if you choose to push additional changes from Colab.

The notebook creates a separate demo database and does not upload or overwrite
your existing database.
