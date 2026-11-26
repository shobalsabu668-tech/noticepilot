import type { StoredDocument } from "@/types";
import { fileExtension, uid } from "@/lib/utils";
import { classifyMime } from "@/lib/documents/validate";
import { extractFile, mergeOcrPages, ocrDocumentPdf } from "@/lib/documents/process";
import { analyzeBest, analyzeLocally } from "@/lib/ai/assist";
import {
  getDocument,
  getSettings,
  listTasks,
  putDocument,
  saveOriginalFile,
  updateDocument,
} from "@/lib/storage/repositories";
import { carryOverSuggestionIds } from "@/lib/tasks/suggestions";
import { requestPersistentStorage } from "@/lib/storage/persistence";
import { ProcessingCancelledError, throwIfAborted } from "./cancel";

export type PipelineFormat = "pdf" | "docx" | "txt" | "image";

export function detectFormat(name: string): PipelineFormat {
  const ext = fileExtension(name);
  if (ext === "pdf") return "pdf";
  if (ext === "docx") return "docx";
  if (ext === "txt") return "txt";
  return "image";
}

export { ProcessingCancelledError as PipelineCancelledError };

export const CANCELLED_PATCH: Partial<StoredDocument> = {
  status: "cancelled",
  stageLabel: "Cancelled",
  error: "Processing was cancelled.",
};

export interface ReanalyzeOutcome {
  engine: "ai" | "offline";
  /** Set when Gemini was tried but the offline reader had to be used. */
  note: string | null;
}

/**
 * Re-run analysis on a document whose text was already extracted: Gemini when
 * configured, otherwise the offline reader. A failed AI retry never throws
 * away an analysis the document already has.
 */
export async function reanalyzeDocument(doc: StoredDocument): Promise<ReanalyzeOutcome> {
  if (doc.chunks.length === 0) {
    throw new Error("This document has no extracted text. Upload the file again to process it.");
  }
  const previous = { status: doc.status, stageLabel: doc.stageLabel };
  await updateDocument(doc.id, { status: "analyzing", stageLabel: "Analysing" });
  try {
    const analysis = await analyzeBest({
      chunks: doc.chunks,
      format: detectFormat(doc.name),
      metadata: doc.metadata ?? null,
      fileName: doc.name,
      onAiStart: () => updateDocument(doc.id, { stageLabel: "Analysing with AI" }),
    });
    if (analysis.engine === "offline" && analysis.engineNote && doc.analysis && doc.analysis.engine !== "offline") {
      // Keep the existing AI analysis rather than downgrading it.
      await updateDocument(doc.id, { status: "ready", stageLabel: "Ready" });
      throw new Error(analysis.engineNote.replace(/, so .*$/, "."));
    }
    // Keep suggestion ids stable so tasks approved from the earlier analysis
    // stay linked instead of being offered (and added) a second time.
    const approved = new Set(
      (await listTasks())
        .filter((t) => t.documentId === doc.id && t.suggestionId)
        .map((t) => t.suggestionId as string),
    );
    const tasks = carryOverSuggestionIds(doc.analysis?.tasks ?? [], analysis.tasks, approved);
    await updateDocument(doc.id, {
      analysis: { ...analysis, tasks },
      category: analysis.document.category,
      status: "ready",
      progress: 1,
      stageLabel: "Ready",
      error: null,
    });
    return { engine: analysis.engine ?? "ai", note: analysis.engineNote ?? null };
  } catch (err) {
    const current = await getDocument(doc.id);
    if (current?.status === "analyzing") {
      await updateDocument(
        doc.id,
        current.analysis ? { status: "ready", stageLabel: "Ready" } : { status: previous.status, stageLabel: previous.stageLabel },
      );
    }
    throw err;
  }
}

/** Give a document an offline analysis in place (used to upgrade older text-only records). */
export async function analyzeExistingOffline(doc: StoredDocument): Promise<void> {
  if (doc.chunks.length === 0 || doc.analysis) return;
  const analysis = await analyzeLocally({
    chunks: doc.chunks,
    format: detectFormat(doc.name),
    metadata: doc.metadata ?? null,
    fileName: doc.name,
  });
  await updateDocument(doc.id, {
    analysis,
    category: analysis.document.category,
    status: "ready",
    progress: 1,
    stageLabel: "Ready",
    error: null,
  });
}

/**
 * Run the full client pipeline: extract text (with OCR fallback) then, when a
 * live AI key is available, request analysis. Progress is persisted to IndexedDB
 * so the document list updates live via useLiveQuery.
 */
export async function runPipeline(
  file: File,
  signal?: AbortSignal,
  docId: string = uid("doc"),
): Promise<void> {
  const format = detectFormat(file.name);

  const base: StoredDocument = {
    id: docId,
    name: file.name,
    mimeType: classifyMime(file.name),
    size: file.size,
    category: null,
    status: "extracting",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    isDemo: false,
    progress: 0.05,
    stageLabel: "Extracting text",
    chunks: [],
    pageCount: null,
    metadata: null,
    analysis: null,
    error: null,
  };
  await putDocument(base);
  // Keep the original so citations can be checked against the real page.
  void saveOriginalFile(docId, file);

  /** Progress updates are fire-and-forget and stop once cancelled. */
  const progress = (p: Partial<StoredDocument>) => {
    if (!signal?.aborted) void updateDocument(docId, p);
  };

  /** Stage transitions: refuse to write once cancelled, so a late stage never overwrites the cancelled state. */
  const patch = async (p: Partial<StoredDocument>) => {
    throwIfAborted(signal);
    await updateDocument(docId, p);
  };

  try {
    const ocr = { language: (await getSettings().catch(() => undefined))?.ocrLanguage };
    let result = await extractFile(
      file,
      (fraction, label) =>
        progress({ progress: 0.05 + fraction * 0.6, stageLabel: label }),
      signal,
      ocr,
    );

    if (result.needsOcr) {
      await patch({ status: "ocr", stageLabel: "Running OCR", progress: 0.6 });
      result = await ocrDocumentPdf(
        file,
        (fraction, label) =>
          progress({ progress: 0.6 + fraction * 0.35, stageLabel: label }),
        signal,
        ocr,
      );
    } else if (result.scannedPages.length > 0) {
      // A digital PDF with some scanned pages: read just those pages with OCR.
      await patch({ status: "ocr", stageLabel: "Reading scanned pages", progress: 0.6 });
      const scanned = await ocrDocumentPdf(
        file,
        (fraction, label) =>
          progress({ progress: 0.6 + fraction * 0.35, stageLabel: label }),
        signal,
        { ...ocr, pages: result.scannedPages },
      );
      result = mergeOcrPages(result, scanned);
    }

    const hasText = result.chunks.some((c) => c.text.trim().length > 0);
    if (!hasText) {
      throw new Error(
        "No readable text was found in this document. If it is a scanned image, OCR may have failed.",
      );
    }

    await patch({
      chunks: result.chunks,
      pageCount: result.pageCount,
      metadata: result.metadata ?? null,
      progress: 0.95,
    });

    // Gemini when configured; otherwise (or if it fails) the offline reader,
    // which only reports what it can quote from the extracted text.
    await patch({ status: "analyzing", stageLabel: "Reading deadlines, tasks and fees" });
    const analysis = await analyzeBest({
      chunks: result.chunks,
      format,
      metadata: result.metadata ?? null,
      fileName: file.name,
      signal,
      onAiStart: () => patch({ stageLabel: "Analysing with AI" }),
    });
    await patch({ status: "verifying", stageLabel: "Verifying quotes against the text" });
    await patch({
      analysis,
      category: analysis.document.category,
      status: "ready",
      progress: 1,
      stageLabel: "Ready",
    });
    // Now that there is something worth keeping, ask the browser not to evict it.
    void requestPersistentStorage();
  } catch (err) {
    // Terminal writes deliberately bypass `patch()`: it refuses to write once
    // the signal is aborted, which previously left cancelled documents stuck
    // in a processing state. An aborted fetch rejects with an AbortError
    // rather than ProcessingCancelledError, so check the signal too.
    if (signal?.aborted || err instanceof ProcessingCancelledError) {
      await updateDocument(docId, CANCELLED_PATCH);
      return;
    }
    const message = err instanceof Error ? err.message : "Processing failed.";
    await updateDocument(docId, { status: "failed", error: message, stageLabel: "Failed" });
  }
}
