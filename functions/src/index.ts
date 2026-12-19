import express from "express";
import { getAuth } from "firebase-admin/auth";
import { initializeApp } from "firebase-admin/app";
import { generateAIContent } from "../../src/genkit-service.js";
import fetch from "node-fetch"; // Make sure to use standard fetch or node-fetch

initializeApp({ projectId: "crafti-up" });

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "10kb" }));
app.use(express.static("public"));

// Basic generation using Genkit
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
  try {
    const text = await generateAIContent(prompt);
    response.status(200).json({ text });
  } catch (error) {
    console.error("Gemini generation failed:", error);
    response.status(500).json({ error: "Could not generate content." });
  }
});

// Fully Free Open-Source model integration on Hugging Face Serverless API
app.post("/api/voice/command", async (request, response) => {
  const transcript = request.body?.transcript;
  if (typeof transcript !== "string" || !transcript.trim()) {
    response.status(400).json({ error: "A non-empty transcript is required." });
    return;
  }

  try {
    // Using a completely free, highly intelligent open-source model
    const model = "meta-llama/Llama-3.2-3B-Instruct";
    const hfToken = process.env.HF_TOKEN || ""; // Free token from huggingface.co

    const res = await fetch(`https://api-inference.huggingface.co/models/${model}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(hfToken ? { "Authorization": `Bearer ${hfToken}` } : {})
      },
      body: JSON.stringify({
        inputs: `<|system|>
You are a helpful and extremely concise voice assistant. Reply in 1 or 2 sentences max.
<|user|>
${transcript}
<|assistant|>
`,
        parameters: { max_new_tokens: 100, temperature: 0.7 }
      })
    });

    let replyText = "";
    if (res.ok) {
      const resultData = await res.json();
      const rawText = Array.isArray(resultData) ? resultData[0]?.generated_text : resultData?.generated_text;
      replyText = rawText ? rawText.split("<|assistant|>").pop().trim() : "I am here to help.";
    } else {
      throw new Error(`Hugging Face API returned status ${res.status}`);
    }

    response.status(200).json({
      reply: replyText,
      chips: ["Tell me more", "Free tools", "Next step"]
    });
  } catch (error) {
    console.error("Free AI model routing failed:", error);
    response.status(200).json({
      reply: "I encountered a network issue, but I am still online! How can I assist you?",
      chips: ["Retry"]
    });
  }
});

const port = Number(process.env.PORT ?? 8080);
app.listen(port, "0.0.0.0", () => {
  console.log(`Crafti-Up server listening on port ${port}`);
});
