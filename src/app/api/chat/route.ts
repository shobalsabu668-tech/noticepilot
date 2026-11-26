import { NextResponse } from "next/server";
import { answerQuestion } from "@/lib/ai/chat";
import { AiUnavailableError, friendlyAiError } from "@/lib/ai/client";
import {
  guardAiRequest,
  invalidRequest,
  logAiEvent,
  reserveProviderCall,
} from "@/lib/api/aiGuard";
import { chatRequestSchema, MAX_CHAT_TEXT_CHARS } from "@/lib/validation/apiSchemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Answer a question from excerpts the browser selected as relevant. Only those
 * excerpts (and a few earlier messages, for follow-ups) are sent, never the
 * full text of the user's documents.
 */
export async function POST(req: Request) {
  const guard = await guardAiRequest(req, "chat");
  if (!guard.ok) return guard.response;

  const parsed = chatRequestSchema.safeParse(guard.body);
  if (!parsed.success) {
    return invalidRequest(
      "chat",
      `Invalid request: ${parsed.error.issues[0]?.message ?? "check your input"}.`,
    );
  }

  const { question, excerpts, history } = parsed.data;
  const totalChars = excerpts.reduce((n, e) => n + e.text.length, 0);
  if (totalChars > MAX_CHAT_TEXT_CHARS) {
    return invalidRequest("chat", "The question came with too much document text.", 413);
  }

  const capped = reserveProviderCall("chat");
  if (capped) return capped;

  const started = Date.now();
  try {
    const result = await answerQuestion({ question, excerpts, history });
    logAiEvent("chat", "ok", 200, {
      ms: Date.now() - started,
      excerpts: excerpts.length,
      docs: new Set(excerpts.map((e) => e.documentId)).size,
    });
    return NextResponse.json({ result });
  } catch (err) {
    if (err instanceof AiUnavailableError) {
      logAiEvent("chat", "ai_unavailable", 503);
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    logAiEvent("chat", "provider_error", 502, { ms: Date.now() - started });
    return NextResponse.json({ error: friendlyAiError(err) }, { status: 502 });
  }
}
