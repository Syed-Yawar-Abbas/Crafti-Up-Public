import { genkit } from "genkit";
import { googleAI } from "@genkit-ai/google-genai";

const ai = genkit({
  plugins: [googleAI()],
});

/**
 * Generates AI text completions securely using Gemini.
 * @param prompt The input message or prompt for the model
 */
export async function generateAIContent(prompt: string): Promise<string> {
  try {
    const { text } = await ai.generate({
      model: "googleai/gemini-2.5-flash",
      prompt,
    });
    return text;
  } catch (error) {
    console.error("Genkit Error:", error);
    throw error;
  }
}
