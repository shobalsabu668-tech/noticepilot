import type { ChatResult, ChatSource, StoredDocument } from "@/types";
import { retrieveRelevantChunks } from "@/lib/retrieval/lexical";
import { verifyQuote } from "@/lib/extraction/quoteVerify";
import { generateJsonText, parseJsonLoose } from "./client";
import { CHAT_SYSTEM_PROMPT, buildChatUserPrompt } from "./prompts";
import { chatResponseSchema } from "@/lib/validation/schemas";

export interface ChatInput {
  question: string;
  documents: StoredDocument[];
}

export async function answerQuestion(input: ChatInput): Promise<ChatResult> {
  const retrieved = retrieveRelevantChunks(input.question, input.documents, 8);

  if (retrieved.length === 0) {
    return {
      answer:
        "I couldn't find that information in your uploaded document(s). Try uploading the relevant notice first, or rephrase your question.",
      generalOnly: false,
      uncertainty: "No relevant excerpts were found.",
      sources: [],
      grounded: false,
    };
  }

  const excerpts = retrieved.map((r) => ({
    id: r.chunkId,
    page: r.page,
    section: r.section,
    text: r.text,
  }));

  const prompt = buildChatUserPrompt({
    question: input.question,
    excerpts,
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
  const sources = mapQuotesToSources(data.quotes, input.documents);

  return {
    answer: data.answer,
    generalOnly: data.generalOnly,
    uncertainty: data.uncertainty,
    sources,
    grounded: sources.length > 0 || data.quotes.length > 0,
  };
}

function mapQuotesToSources(
  quotes: string[],
  documents: StoredDocument[],
): ChatSource[] {
  const seen = new Set<string>();
  const sources: ChatSource[] = [];

  for (const quote of quotes) {
    if (!quote || seen.has(quote)) continue;
    let best: {
      score: number;
      doc: StoredDocument;
      page: number | null;
      section: string | null;
    } | null = null;

    for (const doc of documents) {
      const res = verifyQuote(quote, doc.chunks);
      if (res.score > (best?.score ?? 0)) {
        best = { score: res.score, doc, page: res.page, section: res.section };
      }
    }

    if (best && best.score >= 0.85) {
      seen.add(quote);
      sources.push({
        documentId: best.doc.id,
        documentName: best.doc.name,
        page: best.page,
        section: best.section,
        quote,
      });
    }
  }

  return sources;
}
