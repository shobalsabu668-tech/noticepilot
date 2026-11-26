import { NextResponse } from "next/server";
import { answerQuestion } from "@/lib/ai/chat";
import { AiUnavailableError, friendlyAiError } from "@/lib/ai/client";
import { toTextChunks } from "@/lib/api/routeHelpers";
import {
  guardAiRequest,
  invalidRequest,
  logAiEvent,
  reserveProviderCall,
} from "@/lib/api/aiGuard";
import {
  chatRequestSchema,
  MAX_CHAT_TEXT_CHARS,
  totalChunkChars,
} from "@/lib/validation/apiSchemas";
import type { StoredDocument } from "@/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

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

  const { question, documents } = parsed.data;
  const totalChars = documents.reduce((n, d) => n + totalChunkChars(d.chunks), 0);
  if (totalChars > MAX_CHAT_TEXT_CHARS) {
    return invalidRequest(
      "chat",
      "The selected documents contain too much text for one question. Select fewer documents.",
      413,
    );
  }

  const docs: StoredDocument[] = documents.map((d) => ({
    id: d.id,
    name: d.name,
    mimeType: "",
    size: 0,
    category: null,
    status: "ready",
    createdAt: 0,
    updatedAt: 0,
    isDemo: false,
    progress: 1,
    stageLabel: null,
    chunks: toTextChunks(d.chunks),
    pageCount: null,
    metadata: null,
    analysis: null,
    error: null,
  }));

  const capped = reserveProviderCall("chat");
  if (capped) return capped;

  const started = Date.now();
  try {
    const result = await answerQuestion({ question, documents: docs });
    logAiEvent("chat", "ok", 200, { ms: Date.now() - started, docs: docs.length });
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
