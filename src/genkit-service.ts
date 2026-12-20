import { genkit } from "genkit";
import { googleAI } from "@genkit-ai/google-genai";

const ai = genkit({
  plugins: [googleAI()],
  model: 'googleAI/gemini-2.5-flash-lite'
});

export async function generateAIContent(prompt: string): Promise<string> {
  try {
    const response = await ai.generate({
      prompt: prompt,
      config: {
        temperature: 0.7,
        maxOutputTokens: 1000
      }
    });
    return response.text;
  } catch (error) {
    console.error("Genkit service failed content generation:", error);
    throw error;
  }
}
