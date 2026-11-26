import type { ExtractionResult } from "./extractors";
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
      return ocrImage(file, onProgress, signal);
    default:
      throw new Error(`Unsupported file type ".${ext}".`);
  }
}

/** Run OCR over a scanned PDF, page by page. */
export async function ocrDocumentPdf(
  file: File,
  onProgress?: ProgressFn,
  signal?: AbortSignal,
): Promise<ExtractionResult> {
  return ocrPdf(file, onProgress, signal);
}
