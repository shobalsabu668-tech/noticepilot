import type {
  AnalysisResult,
  ChatResult,
  DocumentConflict,
  StoredDocument,
  TextChunk,
} from "@/types";

/** An API error that keeps the HTTP status, so callers can tell "AI unavailable" (503) apart. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function postJson<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    /* non-JSON error */
  }

  if (!res.ok) {
    const message =
      (payload as { error?: string } | null)?.error ??
      `Request failed (${res.status}).`;
    throw new ApiError(message, res.status);
  }
  return payload as T;
}

export interface AiStatus {
  available: boolean;
  model: string;
  demoMode: boolean;
}

export async function checkAiStatus(): Promise<AiStatus> {
  const res = await fetch("/api/ai-status", { cache: "no-store" });
  if (!res.ok) {
    return { available: false, model: "", demoMode: true };
  }
  return (await res.json()) as AiStatus;
}

export async function requestAnalysis(opts: {
  chunks: TextChunk[];
  format: "pdf" | "docx" | "txt" | "image";
  metadata?: { author?: string; title?: string; producer?: string } | null;
  dayFirst?: boolean;
  signal?: AbortSignal;
}): Promise<AnalysisResult> {
  const payload = await postJson<{ result: AnalysisResult }>(
    "/api/analyze",
    {
      chunks: opts.chunks.map((c) => ({
        id: c.id,
        page: c.page,
        section: c.section,
        text: c.text,
        order: c.order,
      })),
      format: opts.format,
      metadata: opts.metadata ?? null,
      dayFirst: opts.dayFirst ?? true,
    },
    opts.signal,
  );
  return payload.result;
}

export interface ChatExcerptRequest {
  documentId: string;
  documentName: string;
  chunkId: string;
  page: number | null;
  section: string | null;
  text: string;
}

/** Ask Gemini about the given excerpts only (selected in the browser). */
export async function requestChat(opts: {
  question: string;
  excerpts: ChatExcerptRequest[];
  history?: { role: "user" | "assistant"; content: string }[];
  signal?: AbortSignal;
}): Promise<ChatResult> {
  const payload = await postJson<{ result: ChatResult }>(
    "/api/chat",
    {
      question: opts.question,
      excerpts: opts.excerpts,
      history: opts.history ?? [],
    },
    opts.signal,
  );
  return payload.result;
}

export async function requestCompare(
  documents: StoredDocument[],
): Promise<DocumentConflict[]> {
  const payload = await postJson<{ conflicts: DocumentConflict[] }>(
    "/api/compare",
    {
      documents: documents.map((d) => ({
        id: d.id,
        name: d.name,
        chunks: d.chunks.map((c) => ({
          id: c.id,
          page: c.page,
          section: c.section,
          text: c.text,
          order: c.order,
        })),
        analysis: d.analysis
          ? {
              document: {
                title: d.analysis.document.title,
                summary: d.analysis.document.summary,
              },
              dates: d.analysis.dates.map((x) => ({
                title: x.title,
                originalExpression: x.originalExpression,
                normalisedDate: x.normalisedDate,
              })),
              fees: d.analysis.fees.map((f) => ({
                label: f.label,
                amount: f.amount,
              })),
            }
          : null,
      })),
    },
  );
  return payload.conflicts;
}
