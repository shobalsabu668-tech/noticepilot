import { GoogleGenerativeAI } from "@google/generative-ai";
import { DEFAULT_MODEL } from "@/constants";

export class AiUnavailableError extends Error {
  constructor(message = "Live AI is not configured.") {
    super(message);
    this.name = "AiUnavailableError";
  }
}

export interface AiConfig {
  apiKey: string;
  model: string;
  available: boolean;
}

export function getAiConfig(): AiConfig {
  const apiKey = (process.env.GEMINI_API_KEY ?? "").trim();
  const model =
    (process.env.GEMINI_MODEL ?? "").trim() || DEFAULT_MODEL;
  return { apiKey, model, available: apiKey.length > 0 };
}

function createModel(systemInstruction: string) {
  const { apiKey, model } = getAiConfig();
  if (!apiKey) {
    throw new AiUnavailableError(
      "No Gemini API key is configured. Set GEMINI_API_KEY to use live analysis.",
    );
  }
  const genAI = new GoogleGenerativeAI(apiKey);
  return genAI.getGenerativeModel({ model, systemInstruction });
}

export interface GenerateJsonOptions {
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
}

export async function generateJsonText(
  prompt: string,
  systemInstruction: string,
  options: GenerateJsonOptions = {},
): Promise<string> {
  const model = createModel(systemInstruction);

  try {
    const result = await model.generateContent(
      {
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: options.temperature ?? 0.1,
          maxOutputTokens: options.maxOutputTokens ?? 8192,
          responseMimeType: "application/json",
        },
      },
      { timeout: options.timeoutMs ?? 60_000 },
    );
    const text = result.response.text();
    if (!text) throw new Error("The AI returned an empty response.");
    return text;
  } finally {
    /* no-op */
  }
}

/** Map raw provider errors to user-safe messages (never leak keys or stack traces). */
export function friendlyAiError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const m = msg.toLowerCase();
  if (/401|api key not valid|invalid.*key|bad request: api key/.test(m)) {
    return "The Gemini API key appears to be invalid. Check your GEMINI_API_KEY value.";
  }
  if (/429|quota|rate limit|resource_exhausted|too many requests/.test(m)) {
    return "The Gemini API quota has been exceeded. Wait a while or check your billing plan.";
  }
  if (/403|permission denied/.test(m)) {
    return "The Gemini API key does not have permission to use the configured model.";
  }
  if (/404|model .*not found|not found for model/.test(m)) {
    return "The configured Gemini model could not be found. Check GEMINI_MODEL.";
  }
  if (/503|overloaded|unavailable|503/.test(m)) {
    return "The Gemini service is temporarily unavailable. Please try again shortly.";
  }
  if (/abort|timeout/.test(m)) {
    return "The AI request timed out. Please try again.";
  }
  if (/fetch failed|econnreset|enotfound|network|connection/.test(m)) {
    return "Could not reach the Gemini service. Check your internet connection.";
  }
  return "The AI request failed. Please try again.";
}

export function parseJsonLoose(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // Strip a markdown code fence if present.
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenced?.[1]) {
      return JSON.parse(fenced[1]);
    }
    // Fall back to the outermost {...} block.
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error("The AI response was not valid JSON.");
  }
}
