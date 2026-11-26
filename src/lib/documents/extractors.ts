import type { TextChunk } from "@/types";
import { MAX_PDF_PAGES, MAX_TXT_CHARS, MIN_OCR_TEXT_LENGTH } from "@/constants";
import { uid } from "@/lib/utils";
import { raceAbort, throwIfAborted } from "./cancel";

/** Longest chunk produced for plain text; matches the paragraph chunker below. */
const MAX_CHUNK_CHARS = 2000;

export interface ExtractionResult {
  chunks: TextChunk[];
  pageCount: number | null;
  metadata: { author?: string; title?: string; producer?: string } | null;
  needsOcr: boolean;
  warning: string | null;
}

type ProgressFn = (fraction: number, label: string) => void;

async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url"))
    .default as string;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  return pdfjs;
}

export async function extractPdf(
  file: File,
  onProgress?: ProgressFn,
  signal?: AbortSignal,
): Promise<ExtractionResult> {
  const pdfjs = await loadPdfjs();
  throwIfAborted(signal);
  onProgress?.(0.05, "Reading PDF");
  const data = await file.arrayBuffer();

  let doc;
  try {
    doc = await pdfjs.getDocument({ data }).promise;
  } catch (err) {
    throw new Error(
      "This PDF could not be opened. It may be corrupted or password-protected.",
    );
  }

  try {
    return await readPdfText(doc, onProgress, signal);
  } finally {
    // Release the pdf.js document and its worker-side resources.
    void doc.destroy().catch(() => undefined);
  }
}

type PdfDocument = Awaited<
  ReturnType<Awaited<ReturnType<typeof loadPdfjs>>["getDocument"]>["promise"]
>;

async function readPdfText(
  doc: PdfDocument,
  onProgress: ProgressFn | undefined,
  signal: AbortSignal | undefined,
): Promise<ExtractionResult> {
  if (doc.numPages > MAX_PDF_PAGES) {
    throw new Error(
      `This PDF has ${doc.numPages} pages, which exceeds the ${MAX_PDF_PAGES}-page limit.`,
    );
  }

  const chunks: TextChunk[] = [];
  let total = 0;

  for (let i = 1; i <= doc.numPages; i++) {
    throwIfAborted(signal);
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const text = assemblePdfText(
      content.items.flatMap((item) =>
        "str" in item
          ? [{ str: item.str, hasEOL: item.hasEOL, transform: item.transform, width: item.width, height: item.height }]
          : [],
      ),
    );
    total += text.length;
    chunks.push({
      id: uid("chunk"),
      page: i,
      section: null,
      text: text.trim(),
      order: i - 1,
    });
    onProgress?.(0.05 + 0.75 * (i / doc.numPages), `Extracting page ${i}`);
  }

  let metadata: ExtractionResult["metadata"] = null;
  try {
    const info = await doc.getMetadata();
    const meta = (info?.info ?? {}) as Record<string, unknown>;
    metadata = {
      author: typeof meta.Author === "string" ? meta.Author : undefined,
      title: typeof meta.Title === "string" ? meta.Title : undefined,
      producer: typeof meta.Producer === "string" ? meta.Producer : undefined,
    };
  } catch {
    /* metadata is optional */
  }

  const needsOcr = total < MIN_OCR_TEXT_LENGTH;
  return {
    chunks,
    pageCount: doc.numPages,
    metadata,
    needsOcr,
    warning: needsOcr
      ? "This PDF appears to be scanned (no selectable text). OCR is recommended."
      : null,
  };
}

export async function extractDocx(file: File): Promise<ExtractionResult> {
  const mammoth = await import("mammoth/mammoth.browser");
  const arrayBuffer = await file.arrayBuffer();
  let result;
  try {
    result = await mammoth.extractRawText({ arrayBuffer });
  } catch {
    throw new Error("This Word document could not be read. It may be corrupted.");
  }
  const text = result.value ?? "";
  if (!text.trim()) {
    throw new Error("This Word document contains no readable text.");
  }
  return {
    chunks: chunkParagraphs(text, null),
    pageCount: null,
    metadata: null,
    needsOcr: false,
    warning: null,
  };
}

export async function extractTextFile(file: File): Promise<ExtractionResult> {
  const text = await file.text();
  if (text.length > MAX_TXT_CHARS) {
    throw new Error("This text file is too large to process.");
  }
  if (!text.trim()) {
    throw new Error("This text file is empty.");
  }
  return {
    chunks: chunkParagraphs(text, null),
    pageCount: null,
    metadata: null,
    needsOcr: false,
    warning: null,
  };
}

export async function ocrImage(
  file: File,
  onProgress?: ProgressFn,
  signal?: AbortSignal,
): Promise<ExtractionResult> {
  const text = await runTesseract(file, onProgress, signal);
  if (!text.trim()) {
    throw new Error("OCR found no readable text in this image.");
  }
  return {
    chunks: [{ id: uid("chunk"), page: null, section: null, text, order: 0 }],
    pageCount: null,
    metadata: null,
    needsOcr: false,
    warning:
      "Text was recognised with OCR and may contain minor errors — please review important details.",
  };
}

export async function ocrPdf(
  file: File,
  onProgress?: ProgressFn,
  signal?: AbortSignal,
): Promise<ExtractionResult> {
  const pdfjs = await loadPdfjs();
  throwIfAborted(signal);
  const data = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data }).promise;
  try {
    return await ocrPdfPages(doc, onProgress, signal);
  } finally {
    void doc.destroy().catch(() => undefined);
  }
}

async function ocrPdfPages(
  doc: PdfDocument,
  onProgress: ProgressFn | undefined,
  signal: AbortSignal | undefined,
): Promise<ExtractionResult> {
  const pageCount = Math.min(doc.numPages, MAX_PDF_PAGES);
  const chunks: TextChunk[] = [];

  for (let i = 1; i <= pageCount; i++) {
    throwIfAborted(signal);
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Could not prepare the page for OCR.");
    await page.render({ canvasContext: ctx, viewport }).promise;
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    if (!blob) continue;
    const imageFile = new File([blob], `page-${i}.png`, { type: "image/png" });
    const text = await runTesseract(
      imageFile,
      (f, label) =>
        onProgress?.(
          (i - 1 + f) / pageCount,
          `OCR page ${i} — ${label}`,
        ),
      signal,
    );
    chunks.push({ id: uid("chunk"), page: i, section: null, text, order: i - 1 });
  }

  return {
    chunks,
    pageCount,
    metadata: null,
    needsOcr: false,
    warning:
      "Text was recognised with OCR and may contain minor errors — please review important details.",
  };
}

async function runTesseract(
  file: File,
  onProgress?: ProgressFn,
  signal?: AbortSignal,
): Promise<string> {
  const { createWorker } = await import("tesseract.js");
  throwIfAborted(signal);
  const worker = await createWorker("eng", 1, {
    workerPath:
      "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js",
    corePath: "https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1",
    langPath: "https://tessdata.projectnaptha.com/4.0.0",
    logger: (m: { status?: string; progress?: number }) => {
      if (m.status === "recognizing text") {
        onProgress?.(
          Math.max(0, Math.min(1, m.progress ?? 0)),
          "Recognising text",
        );
      } else if (m.status) {
        onProgress?.(0, m.status);
      }
    },
  });
  try {
    // A Tesseract job cannot be interrupted, so stop waiting on abort and let
    // `terminate()` below kill the worker.
    const { data } = await raceAbort(worker.recognize(file), signal);
    return data.text ?? "";
  } finally {
    await worker.terminate().catch(() => undefined);
  }
}

export interface PdfTextItem {
  str: string;
  hasEOL?: boolean;
  /** pdf.js transform matrix: [a, b, c, d, x, y]. */
  transform: number[];
  width: number;
  height: number;
}

/**
 * Rebuild a page's text from pdf.js text items, keeping line breaks (from
 * `hasEOL` or a change in baseline) and paragraph breaks (a larger vertical
 * gap). Joining every item with a space, as before, turned each page into a
 * single run-on line, which hid headings, lists and table rows.
 */
export function assemblePdfText(items: PdfTextItem[]): string {
  let out = "";
  let prev: PdfTextItem | null = null;
  let lineHeight = 0;
  for (const item of items) {
    const x = item.transform[4] ?? 0;
    const y = item.transform[5] ?? 0;
    const h = Math.abs(item.height || item.transform[3] || 0) || lineHeight || 10;
    if (prev) {
      const px = prev.transform[4] ?? 0;
      const py = prev.transform[5] ?? 0;
      const ph = Math.abs(prev.height || prev.transform[3] || 0) || h;
      const sameLine = Math.abs(y - py) < Math.max(2, Math.min(h, ph) * 0.5);
      if (prev.hasEOL || !sameLine) {
        out = out.replace(/[ \t]+$/, "");
        const gap = Math.abs(py - y);
        const paragraphGap = !sameLine && gap > Math.max(h, ph) * 1.9;
        if (!out.endsWith("\n")) out += paragraphGap ? "\n\n" : "\n";
        else if (paragraphGap && !out.endsWith("\n\n")) out += "\n";
      } else if (item.str) {
        const gapX = x - (px + (prev.width || 0));
        if (gapX > Math.max(1, ph * 0.15) && !/\s$/.test(out) && !/^\s/.test(item.str)) out += " ";
      }
    }
    if (item.str) {
      out += item.str;
      lineHeight = h;
    }
    prev = item.str || item.hasEOL ? item : prev;
    if (!item.str && item.hasEOL && prev) prev = { ...prev, hasEOL: true };
  }
  return out
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Split plain text into ~2000-character chunks along paragraph boundaries. */
function chunkParagraphs(
  text: string,
  page: number | null,
): TextChunk[] {
  // Single line breaks are kept: they carry headings, list items and table
  // rows, and the offline reader rejoins wrapped prose itself.
  const paragraphs = text
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n+/)
    .map((p) =>
      p
        .split("\n")
        .map((l) => l.replace(/[ \t]+/g, " ").trim())
        .filter(Boolean)
        .join("\n"),
    )
    .filter(Boolean)
    .flatMap((p) => splitLongParagraph(p, MAX_CHUNK_CHARS));
  const chunks: TextChunk[] = [];
  let buffer = "";
  let order = 0;
  const flush = () => {
    if (buffer.trim()) {
      chunks.push({ id: uid("chunk"), page, section: null, text: buffer.trim(), order: order++ });
      buffer = "";
    }
  };
  for (const p of paragraphs) {
    if ((buffer + "\n\n" + p).length > MAX_CHUNK_CHARS) flush();
    buffer = buffer ? `${buffer}\n\n${p}` : p;
  }
  flush();
  return chunks.length ? chunks : [{ id: uid("chunk"), page, section: null, text: text.trim(), order: 0 }];
}

/**
 * Split a paragraph longer than `max` characters, preferring sentence
 * boundaries, then whitespace, so text with single line breaks (one giant
 * "paragraph") still produces retrievable, size-bounded chunks.
 */
export function splitLongParagraph(paragraph: string, max: number): string[] {
  const parts: string[] = [];
  let rest = paragraph;
  while (rest.length > max) {
    const window = rest.slice(0, max);
    let cut = Math.max(
      window.lastIndexOf(". "),
      window.lastIndexOf("? "),
      window.lastIndexOf("! "),
      window.lastIndexOf(".\n"),
    );
    const newline = window.lastIndexOf("\n");
    cut = cut > max * 0.5 ? cut + 1 : newline > max * 0.5 ? newline : window.lastIndexOf(" ");
    if (cut <= 0) cut = max;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}
