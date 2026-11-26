import type { ExtractionResult, OcrOptions } from "./extractors";
import {
  extractDocx,
  extractPdf,
  extractTextFile,
  ocrImage,
  ocrPdf,
} from "./extractors";
import { fileExtension } from "@/lib/utils";

export type ProgressFn = (fraction: number, label: string) => void;

/**
 * Extract text from a supported file. For scanned PDFs (no selectable text),
 * the returned result has `needsOcr: true` and the caller may offer OCR.
 * Aborting `signal` stops PDF and OCR work between pages.
 */
export async function extractFile(
  file: File,
  onProgress?: ProgressFn,
  signal?: AbortSignal,
  ocr: OcrOptions = {},
): Promise<ExtractionResult> {
  const ext = fileExtension(file.name);
  switch (ext) {
    case "pdf":
      return extractPdf(file, onProgress, signal);
    case "docx":
      return extractDocx(file);
    case "txt":
      return extractTextFile(file);
    case "png":
    case "jpg":
    case "jpeg":
    case "webp":
      return ocrImage(file, onProgress, signal, ocr);
    default:
      throw new Error(`Unsupported file type ".${ext}".`);
  }
}

/** Run OCR over a scanned PDF page by page, or over just `opts.pages`. */
export async function ocrDocumentPdf(
  file: File,
  onProgress?: ProgressFn,
  signal?: AbortSignal,
  opts: OcrOptions & { pages?: number[] } = {},
): Promise<ExtractionResult> {
  return ocrPdf(file, onProgress, signal, opts);
}

/** Put OCR text into the matching pages of a digital PDF's extraction. */
export function mergeOcrPages(base: ExtractionResult, ocr: ExtractionResult): ExtractionResult {
  const byPage = new Map(ocr.chunks.map((c) => [c.page, c]));
  return {
    ...base,
    chunks: base.chunks.map((c) => {
      const scanned = c.page !== null ? byPage.get(c.page) : undefined;
      return scanned && scanned.text.trim() ? { ...c, text: scanned.text.trim() } : c;
    }),
    scannedPages: [],
    warning: ocr.warning,
  };
}
