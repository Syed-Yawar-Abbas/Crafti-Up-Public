# Crafti-Up

A Google Colab notebook for working with and publishing this project to GitHub.

## Gemini with Firebase Genkit

This repository does not yet have a Node.js `package.json`. Initialize the
project once, then install the Genkit packages:

```sh
npm init -y
npm install genkit @genkit-ai/google-genai
```

The Gemini service is in `src/genkit-service.ts`. Create a local `.env` from
the example and replace the placeholder with your Gemini API key:

```sh
cp .env.example .env
```

Node.js does not load `.env` files automatically. With Node.js 20.6 or later,
start your compiled server with `node --env-file=.env ...`. Alternatively, load
the file using your existing environment loader. Never commit `.env` or expose
`GEMINI_API_KEY` in browser/client code; `.gitignore` excludes local env files.

Import and call the service from a server-side route, adapting the relative
path to your project:

```ts
import { generateAIContent } from "../src/genkit-service.js";

app.post("/api/generate", async (req, res, next) => {
  const prompt = req.body?.prompt;
  if (typeof prompt !== "string" || !prompt.trim()) {
    return res.status(400).json({ error: "A non-empty prompt is required." });
  }

  try {
    const text = await generateAIContent(prompt);
    return res.json({ text });
  } catch (error) {
    return next(error);
  }
});
```

Background jobs and cloud functions can call `generateAIContent(prompt)` in
the same way. Configure `GEMINI_API_KEY` as a server-side secret in the hosting
platform (for Firebase Functions, use Secret Manager) and make it available to
the function at runtime. Validate/authenticate requests and apply rate limits
in public endpoints.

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
