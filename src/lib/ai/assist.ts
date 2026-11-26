"use client";

import type { AnalysisResult, ChatResult, DocumentConflict, StoredDocument, TextChunk } from "@/types";
import { getSettings } from "@/lib/storage/repositories";
import { analyzeOffline } from "@/lib/offline/analyze";
import { answerOffline } from "@/lib/offline/answer";
import { compareOffline } from "@/lib/offline/compare";
import { ApiError, checkAiStatus, requestAnalysis, requestChat, requestCompare, type AiStatus } from "./clientApi";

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
      const result = await requestAnalysis({
        chunks: req.chunks,
        format: req.format,
        metadata: req.metadata ?? null,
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

/** Answer with Gemini when available; otherwise quote the matching passages. */
export async function askDocuments(question: string, documents: StoredDocument[]): Promise<ChatResult> {
  const ai = await getAiStatus();
  if (ai.available) {
    try {
      return { ...(await requestChat({ question, documents })), engine: "ai" };
    } catch (err) {
      const offline = answerOffline(question, documents);
      const note =
        err instanceof ApiError && err.status === 503
          ? null
          : `Gemini didn't answer (${errorMessage(err)}), so this answer quotes your document directly.`;
      return { ...offline, uncertainty: note ?? offline.uncertainty };
    }
  }
  return answerOffline(question, documents);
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
