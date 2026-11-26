import { NextResponse } from "next/server";
import { analyzeDocument } from "@/lib/ai/analyze";
import { AiUnavailableError, friendlyAiError } from "@/lib/ai/client";
import { toTextChunks } from "@/lib/api/routeHelpers";
import {
  guardAiRequest,
  invalidRequest,
  logAiEvent,
  reserveExtraProviderCall,
  reserveProviderCall,
} from "@/lib/api/aiGuard";
import {
  analyzeRequestSchema,
  MAX_ANALYZE_TEXT_CHARS,
  totalChunkChars,
} from "@/lib/validation/apiSchemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  const guard = await guardAiRequest(req, "analyze");
  if (!guard.ok) return guard.response;

  const parsed = analyzeRequestSchema.safeParse(guard.body);
  if (!parsed.success) {
    return invalidRequest(
      "analyze",
      `Invalid request: ${parsed.error.issues[0]?.message ?? "check your input"}.`,
    );
  }

  const { chunks, format, metadata, dayFirst } = parsed.data;
  const totalChars = totalChunkChars(chunks);
  if (totalChars === 0) {
    return invalidRequest("analyze", "The document has no readable text to analyse.");
  }
  if (totalChars > MAX_ANALYZE_TEXT_CHARS) {
    return invalidRequest("analyze", "The document text is too large to analyse.", 413);
  }

  const capped = reserveProviderCall("analyze");
  if (capped) return capped;

  const started = Date.now();
  try {
    const result = await analyzeDocument({
      chunks: toTextChunks(chunks),
      format,
      metadata: metadata ?? null,
      dayFirst: dayFirst ?? true,
      allowRetry: () => reserveExtraProviderCall("analyze"),
    });
    logAiEvent("analyze", "ok", 200, { ms: Date.now() - started, chars: totalChars });
    return NextResponse.json({ result });
  } catch (err) {
    if (err instanceof AiUnavailableError) {
      logAiEvent("analyze", "ai_unavailable", 503);
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    logAiEvent("analyze", "provider_error", 502, { ms: Date.now() - started });
    return NextResponse.json({ error: friendlyAiError(err) }, { status: 502 });
  }
}
