import { getAuth } from "firebase-admin/auth";
import { initializeApp } from "firebase-admin/app";
import { defineSecret } from "firebase-functions/params";
import { onRequest } from "firebase-functions/v2/https";
import { generateAIContent } from "../../src/genkit-service.js";

initializeApp();

const geminiApiKey = defineSecret("GEMINI_API_KEY");

export const generate = onRequest(
  {
    region: "us-central1",
    secrets: [geminiApiKey],
    timeoutSeconds: 120,
    maxInstances: 2,
  },
  async (request, response) => {
    if (request.method !== "POST") {
      response.set("Allow", "POST").status(405).json({ error: "Method not allowed." });
      return;
    }

    const authorization = request.get("authorization");
    const idToken = authorization?.startsWith("Bearer ")
      ? authorization.slice("Bearer ".length)
      : undefined;
    if (!idToken) {
      response.status(401).json({ error: "Sign in before generating content." });
      return;
    }

    try {
      await getAuth().verifyIdToken(idToken);
    } catch (error) {
      console.warn("Request authentication failed:", error);
      response.status(401).json({ error: "Authentication failed. Please sign in again." });
      return;
    }

    const prompt = request.body?.prompt;
    if (typeof prompt !== "string" || !prompt.trim()) {
      response.status(400).json({ error: "A non-empty prompt is required." });
      return;
    }
    if (prompt.length > 5000) {
      response.status(413).json({ error: "Prompts must be 5,000 characters or fewer." });
      return;
    }

    try {
      process.env.GEMINI_API_KEY = geminiApiKey.value();
      const text = await generateAIContent(prompt);
      response.status(200).json({ text });
    } catch (error) {
      console.error("Gemini generation failed:", error);
      response.status(500).json({ error: "Could not generate content. Please try again." });
    }
  }
);
