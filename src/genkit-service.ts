import { genkit } from "genkit";
import { googleAI } from "@genkit-ai/google-genai";

let ai: ReturnType<typeof genkit> | undefined;

/**
 * Generates AI text completions securely using Gemini.
 * @param prompt The input message or prompt for the model
 */
export async function generateAIContent(prompt: string): Promise<string> {
  try {
    ai ??= genkit({
      plugins: [googleAI()],
    });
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
