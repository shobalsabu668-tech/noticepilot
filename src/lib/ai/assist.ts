"use client";

import type { AnalysisResult, ChatResult, DocumentConflict, StoredDocument, TextChunk } from "@/types";
import { getSettings } from "@/lib/storage/repositories";
import { analyzeOffline } from "@/lib/offline/analyze";
import { answerOffline, looksLikeFollowUp } from "@/lib/offline/answer";
import { retrieveRelevantChunks } from "@/lib/retrieval/lexical";
import { MAX_CHAT_EXCERPTS, MAX_CHAT_HISTORY, MAX_CHAT_TEXT_CHARS } from "@/lib/validation/apiSchemas";
import { compareOffline } from "@/lib/offline/compare";
import {
  ApiError,
  checkAiStatus,
  requestAnalysis,
  requestChat,
  requestCompare,
  type AiStatus,
  type ChatExcerptRequest,
} from "./clientApi";

/**
 * Client-side orchestration: use Gemini when it is configured, and fall back
 * to NoticePilot's offline reader when it is not (or when a request fails),
 * so every feature produces a real, document-specific result either way.
 */

let status: Promise<AiStatus> | null = null;

/** AI availability, fetched once per page load. */
export function getAiStatus(refresh = false): Promise<AiStatus> {
  if (!status || refresh) {
    status = checkAiStatus().catch(() => ({ available: false, model: "", demoMode: true }));
  }
  return status;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message.replace(/\.$/, "") : "The AI request failed";
}

async function offlineOptions() {
  const settings = await getSettings().catch(() => undefined);
  return {
    timezone: settings?.timezone,
    dayFirst: settings?.dateFormat !== "mm/dd/yyyy",
  };
}

export interface AnalyzeRequest {
  chunks: TextChunk[];
  format: "pdf" | "docx" | "txt" | "image";
  metadata?: StoredDocument["metadata"];
  fileName: string;
  signal?: AbortSignal;
  /** Called just before the AI request starts, to update the progress label. */
  onAiStart?: () => Promise<void> | void;
}

export async function analyzeLocally(req: AnalyzeRequest): Promise<AnalysisResult> {
  return analyzeOffline(
    { chunks: req.chunks, format: req.format, metadata: req.metadata ?? null, fileName: req.fileName },
    await offlineOptions(),
  );
}

/** Analyse with Gemini when available; otherwise (or on failure) analyse offline. */
export async function analyzeBest(req: AnalyzeRequest): Promise<AnalysisResult> {
  const ai = await getAiStatus();
  if (ai.available) {
    await req.onAiStart?.();
    try {
      const { dayFirst } = await offlineOptions();
      const result = await requestAnalysis({
        chunks: req.chunks,
        format: req.format,
        metadata: req.metadata ?? null,
        dayFirst,
        signal: req.signal,
      });
      return { ...result, engine: "ai", engineNote: null };
    } catch (err) {
      if (req.signal?.aborted) throw err;
      const offline = await analyzeLocally(req);
      return {
        ...offline,
        engineNote: `Gemini couldn't analyse this document (${errorMessage(err)}), so NoticePilot's offline reader was used instead.`,
      };
    }
  }
  return analyzeLocally(req);
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

const EXCERPTS_PER_QUESTION = 8;

/**
 * The passages most relevant to a question, picked in the browser so only
 * these (not the whole document) are sent to the server. Stays inside the
 * route's size limits.
 */
export function selectExcerpts(query: string, documents: StoredDocument[]): ChatExcerptRequest[] {
  const out: ChatExcerptRequest[] = [];
  let total = 0;
  for (const r of retrieveRelevantChunks(query, documents, MAX_CHAT_EXCERPTS)) {
    if (out.length >= EXCERPTS_PER_QUESTION) break;
    if (total + r.text.length > MAX_CHAT_TEXT_CHARS) continue;
    total += r.text.length;
    out.push({
      documentId: r.documentId,
      documentName: r.documentName,
      chunkId: r.chunkId,
      page: r.page,
      section: r.section,
      text: r.text,
    });
  }
  return out;
}

/**
 * Answer with Gemini when available; otherwise quote the matching passages.
 * `history` (oldest first) lets follow-ups such as "and the fee for that?"
 * borrow the subject of the previous question.
 */
export async function askDocuments(
  question: string,
  documents: StoredDocument[],
  history: ChatTurn[] = [],
): Promise<ChatResult> {
  const previousQuestion = [...history].reverse().find((m) => m.role === "user")?.content ?? null;
  const offline = () => answerOffline(question, documents, { previousQuestion });

  const ai = await getAiStatus();
  if (!ai.available) return offline();

  const query = previousQuestion && looksLikeFollowUp(question) ? `${previousQuestion} ${question}` : question;
  const excerpts = selectExcerpts(query, documents);
  // Nothing in the documents matches: the offline reader may still answer
  // from the analysis (dates, fees…), and Gemini would have nothing to cite.
  if (excerpts.length === 0) return offline();

  try {
    const result = await requestChat({
      question,
      excerpts,
      history: history.slice(-MAX_CHAT_HISTORY).map((m) => ({ role: m.role, content: m.content.slice(0, 1500) })),
    });
    return { ...result, engine: "ai" };
  } catch (err) {
    const fallback = offline();
    const note =
      err instanceof ApiError && err.status === 503
        ? null
        : `Gemini didn't answer (${errorMessage(err)}), so this answer quotes your document directly.`;
    return { ...fallback, uncertainty: note ?? fallback.uncertainty };
  }
}

export interface CompareOutcome {
  conflicts: DocumentConflict[];
  engine: "ai" | "offline";
  note: string | null;
}

/** Compare with Gemini when available; otherwise match dates and fees offline. */
export async function compareSelected(documents: StoredDocument[]): Promise<CompareOutcome> {
  const ai = await getAiStatus();
  if (ai.available && documents.every((d) => d.analysis)) {
    try {
      return { conflicts: await requestCompare(documents), engine: "ai", note: null };
    } catch (err) {
      return {
        conflicts: compareOffline(documents),
        engine: "offline",
        note: `Gemini comparison failed (${errorMessage(err)}). Showing the offline comparison.`,
      };
    }
  }
  return { conflicts: compareOffline(documents), engine: "offline", note: null };
}
