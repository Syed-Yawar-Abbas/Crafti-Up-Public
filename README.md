# Crafti-Up

A Google Colab notebook for working with and publishing this project to GitHub.

## Gemini with Firebase Genkit

The server-side Gemini service is in `src/genkit-service.ts`; the test page and
authenticated HTTPS function are in `public/` and `functions/`. Install the
function dependencies with:

```sh
npm install --prefix functions
```

The function reads `GEMINI_API_KEY` from Firebase Secret Manager. To test with
the Firebase emulators, create a root `.secret.local` file containing
`GEMINI_API_KEY=your_api_key_here`; this file is ignored by Git. For other local
Node processes, `.env.example` shows the variable name. Node.js does not load
`.env` files automatically; with Node.js 20.6 or later use
`node --env-file=.env ...`, or use your existing environment loader.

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

To publish the test app, install the Firebase CLI if needed, authenticate, add
the Gemini key to Secret Manager, and deploy:

```sh
npm install -g firebase-tools
firebase login
firebase functions:secrets:set GEMINI_API_KEY
firebase deploy --only functions,hosting
```

The site is configured for `https://crafti-up.web.app`. Do not commit Gemini
keys or expose them in browser code. Review `npm audit --prefix functions`
before deployment; the current Genkit dependency tree still reports high
severity advisories without a nonbreaking fix.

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
