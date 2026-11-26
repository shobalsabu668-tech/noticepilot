import { NextResponse } from "next/server";
import { compareDocuments } from "@/lib/ai/compare";
import { AiUnavailableError, friendlyAiError } from "@/lib/ai/client";
import { toTextChunks } from "@/lib/api/routeHelpers";
import {
  guardAiRequest,
  invalidRequest,
  logAiEvent,
  reserveProviderCall,
} from "@/lib/api/aiGuard";
import {
  compareRequestSchema,
  MAX_COMPARE_TEXT_CHARS,
  totalChunkChars,
} from "@/lib/validation/apiSchemas";
import type { AnalysisResult, StoredDocument } from "@/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  const guard = await guardAiRequest(req, "compare");
  if (!guard.ok) return guard.response;

  const parsed = compareRequestSchema.safeParse(guard.body);
  if (!parsed.success) {
    return invalidRequest(
      "compare",
      `Invalid request: ${parsed.error.issues[0]?.message ?? "check your input"}.`,
    );
  }

  const totalChars = parsed.data.documents.reduce((n, d) => n + totalChunkChars(d.chunks), 0);
  if (totalChars > MAX_COMPARE_TEXT_CHARS) {
    return invalidRequest(
      "compare",
      "The selected documents contain too much text to compare. Select fewer documents.",
      413,
    );
  }

  const documents: StoredDocument[] = parsed.data.documents.map((d) => {
    const analysis = d.analysis
      ? (d.analysis as unknown as AnalysisResult)
      : null;
    return {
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
      analysis,
      error: null,
    };
  });

  const capped = reserveProviderCall("compare");
  if (capped) return capped;

  const started = Date.now();
  try {
    const conflicts = await compareDocuments(documents);
    logAiEvent("compare", "ok", 200, { ms: Date.now() - started, docs: documents.length });
    return NextResponse.json({ conflicts });
  } catch (err) {
    if (err instanceof AiUnavailableError) {
      logAiEvent("compare", "ai_unavailable", 503);
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    logAiEvent("compare", "provider_error", 502, { ms: Date.now() - started });
    return NextResponse.json({ error: friendlyAiError(err) }, { status: 502 });
  }
}
