import express from "express";
import { getAuth } from "firebase-admin/auth";
import { initializeApp } from "firebase-admin/app";
import { generateAIContent } from "../../src/genkit-service.js";

initializeApp({ projectId: "crafti-up" });

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "10kb" }));
app.use(express.static("public"));

app.post("/api/generate", async (request, response) => {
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
    const text = await generateAIContent(prompt);
    response.status(200).json({ text });
  } catch (error) {
    console.error("Gemini generation failed:", error);
    response.status(500).json({ error: "Could not generate content. Please try again." });
  }
});

// Added real-time voice control endpoint matched with crafti-up-app/voice.js
app.post("/api/voice/command", async (request, response) => {
  const transcript = request.body?.transcript;
  const sessionId = request.body?.session_id || "default";

  if (typeof transcript !== "string" || !transcript.trim()) {
    response.status(400).json({ error: "A non-empty transcript is required." });
    return;
  }

  try {
    // Formulate a structured system instruction to guide the AI behavior like a real-time conversational agent
    const voicePrompt = `You are a real-time conversational voice assistant for Crafti-Up. Keep your reply conversational, intelligent, highly concise (under 2-3 sentences), and direct as it will be spoken out loud by text-to-speech. 
Session ID: ${sessionId}
User voice transcript: "${transcript}"
Provide a helpful, natural response.`;

    const replyText = await generateAIContent(voicePrompt);

    // Return JSON matching the expectation of voice.js
    response.status(200).json({
      reply: replyText,
      chips: ["Explain more", "Help with code", "Next step"]
    });
  } catch (error) {
    console.error("Voice command generation failed:", error);
    response.status(500).json({ error: "Could not process voice command." });
  }
});

const port = Number(process.env.PORT ?? 8080);
app.listen(port, "0.0.0.0", () => {
  console.log(`Crafti-Up server listening on port ${port}`);
});
