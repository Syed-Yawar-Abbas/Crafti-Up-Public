# Crafti-Up

A Google Colab notebook for working with and publishing this project to GitHub.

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
`/api/boardroom`. Set `CRAFTI_DB_PATH` to choose a writable database location.
The app runs in DRY_RUN mode by default; do not expose it publicly without
adding authentication and reviewing the trading-related code.

GitHub stores this source code but does not run the Python API. This project
has not been deployed to a public web host.

## Gemini with Firebase Genkit

The server-side Gemini service is in `src/genkit-service.ts`; an example API
server and test page are in `functions/` and `public/`. Install the server
dependencies with:

```sh
npm install --prefix functions
```

For local testing, create `.env` from `.env.example`; this file is ignored by
Git. Node.js does not load `.env` automatically; with Node.js 20.6 or later,
start the compiled server using
`node --env-file=.env functions/lib/functions/src/index.js`.

The web page uses Firebase Anonymous Authentication. Enable the Anonymous
provider in Firebase Authentication before testing. The function verifies the
Firebase ID token, caps prompt size, and limits scaling to two instances. Keep
the Gemini key server-side; add App Check and usage monitoring before wider
public use.

Other server-side routes and background jobs can import and call the service:

```ts
import { generateAIContent } from "../src/genkit-service.js";
const text = await generateAIContent(prompt);
```

The example page uses Firebase Anonymous Authentication. Enable the Anonymous
provider in Firebase Authentication before using it. Keep the Gemini key
server-side; GitHub repository hosting alone cannot run this backend.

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

1. Open `Crafti-Up-Colab.ipynb` in Google Colab.
2. In Colab, open **Secrets** and add `GITHUB_TOKEN` with a GitHub fine-grained personal access token that can write contents for this repository.
3. Run the cells in order.

The notebook targets the public `Syed-Yawar-Abbas/Crafti-Up-Public` repository. It clones into `/content/Crafti-Up-Public`, preserves the live Colab project files, and can push selected project files there.

The notebook does not upload database files.
