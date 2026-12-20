import { generateAIContent } from "../../src/genkit-service.js";
import fetch from "node-fetch";

export interface RouterOptions {
  temperature?: number;
  maxTokens?: number;
}

/**
 * Intelligent multi-model routing gateway.
 * Attempts Hugging Face Serverless endpoints first for optimal costing strategy,
 * then cascades to Gemini API (via Genkit) as a resilient fallback layer.
 */
export async function routeLLMRequest(prompt: string, systemPrompt?: string, options?: RouterOptions): Promise<string> {
  const hfToken = process.env.HF_TOKEN || "";
  const model = "meta-llama/Llama-3.2-3B-Instruct";
  const fullPrompt = systemPrompt ? `<|system|>\n${systemPrompt}\n<|user|>\n${prompt}\n<|assistant|>\n` : prompt;

  // Route 1: Hugging Face Serverless API (Zero-Cost Open Source Plan)
  try {
    console.log("Routing to primary Hugging Face serverless provider...");
    const hfResponse = await fetch(`https://api-inference.huggingface.co/models/${model}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(hfToken ? { "Authorization": `Bearer ${hfToken}` } : {})
      },
      body: JSON.stringify({
        inputs: fullPrompt,
        parameters: {
          max_new_tokens: options?.maxTokens || 200,
          temperature: options?.temperature || 0.7
        }
      })
    });

    if (hfResponse.ok) {
      const data = await hfResponse.json() as any;
      const generatedText = Array.isArray(data) ? data[0]?.generated_text : data?.generated_text;
      if (generatedText) {
        // Strip prompt scaffolding if returned
        return generatedText.split("<|assistant|>").pop().trim();
      }
    }
    throw new Error(`HF Primary failed with status code ${hfResponse.status}`);
  } catch (error) {
    console.warn("Hugging Face route failed, cascading to fallback provider (Gemini via Genkit)...", error);
    
    // Route 2: Gemini API Fallback (High-Availability & Reliability Guarantee)
    try {
      const combinedPrompt = systemPrompt ? `${systemPrompt}\n\nUser query: ${prompt}` : prompt;
      const reply = await generateAIContent(combinedPrompt);
      return reply;
    } catch (fallbackError) {
      console.error("All available LLM Gateway routes failed.", fallbackError);
      throw new Error("LLM Gateway Route Exhaustion Error");
    }
  }
}
