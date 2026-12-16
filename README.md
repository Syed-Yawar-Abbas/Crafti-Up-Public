# Crafti-Up

A Google Colab notebook for working with and publishing this project to GitHub.

## Gemini with Firebase Genkit

The server-side Gemini service is in `src/genkit-service.ts`; the test page and
authenticated API server are in `public/` and `functions/`. The project is
configured for Cloud Run, not Firebase Hosting. Install the server dependencies
with:

```sh
npm install --prefix functions
```

The Cloud Run service reads `GEMINI_API_KEY` from Google Secret Manager. For
local testing, create `.env` from `.env.example`; this file is ignored by Git.
Node.js does not load `.env` automatically; with Node.js 20.6 or later, start
the compiled server using `node --env-file=.env functions/lib/functions/src/index.js`.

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

The web page uses Firebase Anonymous Authentication. Enable the Anonymous
provider in Firebase Authentication before testing. The API verifies Firebase
ID tokens, caps prompt size, and limits Cloud Run scaling to two instances.
Keep the Gemini key server-side; add App Check and usage monitoring before
wider public use.

To publish without Firebase Hosting, configure GitHub Actions with:

- Repository variable `GCP_PROJECT_ID` set to `crafti-up`.
- Repository secret `GCP_SA_KEY` containing a Google Cloud service-account JSON key. Grant it Cloud Run Admin, Cloud Build Editor, Artifact Registry Writer, Service Account User, Service Usage Consumer, and Secret Manager Secret Version Adder.
- Repository secret `GEMINI_API_KEY` containing your Gemini API key.

Create a Secret Manager secret named `gemini-api-key`, and grant the Cloud Run
runtime service account Secret Manager Secret Accessor. Enable the Cloud Run,
Cloud Build, Artifact Registry, and Secret Manager APIs. Then manually run
**Deploy Crafti-Up to Cloud Run** in the repository's Actions tab. The workflow
prints the public app URL when deployment succeeds.

```sh
npm --prefix functions run build
```

Do not commit Gemini keys or expose them in browser code. Review
`npm audit --prefix functions` before deployment; the current Genkit dependency
tree still reports high severity advisories without a nonbreaking fix.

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
