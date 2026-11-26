import type { ChatResult, ChatSource, TextChunk } from "@/types";
import { verifyQuote } from "@/lib/extraction/quoteVerify";
import { generateJsonText, parseJsonLoose } from "./client";
import { CHAT_SYSTEM_PROMPT, buildChatUserPrompt } from "./prompts";
import { chatResponseSchema } from "@/lib/validation/schemas";

/** A passage of one document, chosen by the browser as relevant to the question. */
export interface ChatExcerpt {
  documentId: string;
  documentName: string;
  chunkId?: string;
  page: number | null;
  section: string | null;
  text: string;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ChatInput {
  question: string;
  excerpts: ChatExcerpt[];
  /** Earlier messages, oldest first, so follow-up questions make sense. */
  history?: ChatTurn[];
}

/**
 * Answer from the given excerpts only. Every quote the model returns is checked
 * against those excerpts; only verified quotes become sources, and the answer
 * is marked `grounded` only when at least one quote verified.
 */
export async function answerQuestion(input: ChatInput): Promise<ChatResult> {
  const excerpts = input.excerpts.map((e, i) => ({
    id: e.chunkId || `excerpt_${i + 1}`,
    page: e.page,
    section: e.section,
    text: e.text,
  }));

  const prompt = buildChatUserPrompt({
    question: input.question,
    excerpts,
    history: input.history ?? [],
  });

  const text = await generateJsonText(prompt, CHAT_SYSTEM_PROMPT, {
    temperature: 0.2,
    maxOutputTokens: 4096,
  });

  let parsed: unknown;
  try {
    parsed = parseJsonLoose(text);
  } catch {
    throw new Error("The AI returned an unreadable answer. Please try again.");
  }

  const result = chatResponseSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error("The AI returned an invalid answer. Please try again.");
  }

  const data = result.data;
  const quotes = [...new Set(data.quotes.map((q) => q.trim()).filter(Boolean))];
  const sources = mapQuotesToSources(quotes, input.excerpts);
  const unmatchedQuotes = quotes.length - sources.length;

  return {
    answer: data.answer,
    generalOnly: data.generalOnly,
    uncertainty: data.uncertainty,
    sources,
    grounded: sources.length > 0,
    unmatchedQuotes,
  };
}

function mapQuotesToSources(quotes: string[], excerpts: ChatExcerpt[]): ChatSource[] {
  const sources: ChatSource[] = [];
  for (const quote of quotes) {
    let best: { excerpt: ChatExcerpt; score: number } | null = null;
    excerpts.forEach((excerpt, i) => {
      const chunk: TextChunk = {
        id: excerpt.chunkId || `excerpt_${i + 1}`,
        page: excerpt.page,
        section: excerpt.section,
        text: excerpt.text,
        order: i,
      };
      const res = verifyQuote(quote, [chunk]);
      if (res.verified && res.score > (best?.score ?? 0)) best = { excerpt, score: res.score };
    });
    if (!best) continue;
    const { excerpt } = best as { excerpt: ChatExcerpt; score: number };
    sources.push({
      documentId: excerpt.documentId,
      documentName: excerpt.documentName,
      page: excerpt.page,
      section: excerpt.section,
      quote,
    });
  }
  return sources;
}
