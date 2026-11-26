import type { TextChunk } from "@/types";
import { MAX_PDF_PAGES, MAX_TXT_CHARS, MIN_OCR_TEXT_LENGTH } from "@/constants";
import { uid } from "@/lib/utils";
import { raceAbort, throwIfAborted } from "./cancel";

/** Longest chunk produced for plain text; matches the paragraph chunker below. */
const MAX_CHUNK_CHARS = 2000;
/** A PDF page with less selectable text than this, and an image on it, is treated as scanned. */
const MIN_PAGE_TEXT_CHARS = 30;

export interface ExtractionResult {
  chunks: TextChunk[];
  pageCount: number | null;
  metadata: { author?: string; title?: string; producer?: string } | null;
  /** The whole PDF has no selectable text, so every page needs OCR. */
  needsOcr: boolean;
  /**
   * Pages of an otherwise digital PDF that have (almost) no selectable text
   * but do contain an image, i.e. scanned pages. They need OCR too.
   */
  scannedPages: number[];
  warning: string | null;
}

type ProgressFn = (fraction: number, label: string) => void;

/**
 * Load pdf.js with its worker. The worker file is served from /pdfjs, copied
 * there from the installed pdfjs-dist by scripts/copy-ocr-assets.mjs (run by
 * next.config.mjs), so its version always matches the library.
 */
export async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = `${window.location.origin}/pdfjs/pdf.worker.min.mjs`;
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
    return await readPdfText(doc, pdfjs.OPS, onProgress, signal);
  } finally {
    // Release the pdf.js document and its worker-side resources.
    void doc.destroy().catch(() => undefined);
  }
}

type PdfDocument = Awaited<
  ReturnType<Awaited<ReturnType<typeof loadPdfjs>>["getDocument"]>["promise"]
>;

/** True when the page paints an image (a scan, a photo of a notice). */
async function pageHasImage(
  page: Awaited<ReturnType<PdfDocument["getPage"]>>,
  ops: Record<string, number>,
): Promise<boolean> {
  try {
    const list = await page.getOperatorList();
    const imageOps = new Set(
      [ops.paintImageXObject, ops.paintInlineImageXObject, ops.paintImageXObjectRepeat, ops.paintImageMaskXObject]
        .filter((x): x is number => typeof x === "number"),
    );
    return list.fnArray.some((fn) => imageOps.has(fn));
  } catch {
    return false;
  }
}

async function readPdfText(
  doc: PdfDocument,
  ops: Record<string, number>,
  onProgress: ProgressFn | undefined,
  signal: AbortSignal | undefined,
): Promise<ExtractionResult> {
  if (doc.numPages > MAX_PDF_PAGES) {
    throw new Error(
      `This PDF has ${doc.numPages} pages, which exceeds the ${MAX_PDF_PAGES}-page limit.`,
    );
  }

  const chunks: TextChunk[] = [];
  const thinPages: number[] = [];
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
    if (text.trim().length < MIN_PAGE_TEXT_CHARS && (await pageHasImage(page, ops))) thinPages.push(i);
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
  const scannedPages = needsOcr ? [] : thinPages;
  return {
    chunks,
    pageCount: doc.numPages,
    metadata,
    needsOcr,
    scannedPages,
    warning: needsOcr
      ? "This PDF appears to be scanned (no selectable text). OCR is recommended."
      : scannedPages.length
        ? `${scannedPages.length} page${scannedPages.length === 1 ? " is" : "s are"} scanned and will be read with OCR.`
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
    scannedPages: [],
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
    scannedPages: [],
    warning: null,
  };
}

export async function ocrImage(
  file: File,
  onProgress?: ProgressFn,
  signal?: AbortSignal,
  opts: OcrOptions = {},
): Promise<ExtractionResult> {
  const ocr = await createOcrWorker(opts.language, signal);
  let text: string;
  try {
    text = await ocr.recognize(file, onProgress, signal);
  } finally {
    await ocr.terminate();
  }
  if (!text.trim()) {
    throw new Error("OCR found no readable text in this image.");
  }
  return {
    chunks: [{ id: uid("chunk"), page: null, section: null, text, order: 0 }],
    pageCount: null,
    metadata: null,
    needsOcr: false,
    scannedPages: [],
    warning:
      "Text was recognised with OCR and may contain minor errors — please review important details.",
  };
}

/**
 * OCR a PDF page by page. With `pages`, only those pages are recognised (the
 * scanned pages of an otherwise digital PDF); otherwise every page is.
 */
export async function ocrPdf(
  file: File,
  onProgress?: ProgressFn,
  signal?: AbortSignal,
  opts: OcrOptions & { pages?: number[] } = {},
): Promise<ExtractionResult> {
  const pdfjs = await loadPdfjs();
  throwIfAborted(signal);
  const data = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data }).promise;
  try {
    return await ocrPdfPages(doc, onProgress, signal, opts);
  } finally {
    void doc.destroy().catch(() => undefined);
  }
}

async function ocrPdfPages(
  doc: PdfDocument,
  onProgress: ProgressFn | undefined,
  signal: AbortSignal | undefined,
  opts: OcrOptions & { pages?: number[] },
): Promise<ExtractionResult> {
  const last = Math.min(doc.numPages, MAX_PDF_PAGES);
  const pages = (opts.pages ?? Array.from({ length: last }, (_, i) => i + 1)).filter((p) => p >= 1 && p <= last);
  const chunks: TextChunk[] = [];

  // One OCR worker for the whole document: starting a worker loads the
  // engine and language data, which used to happen again for every page.
  const ocr = await createOcrWorker(opts.language, signal);
  try {
    for (const [n, i] of pages.entries()) {
      throwIfAborted(signal);
      const page = await doc.getPage(i);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Could not prepare the page for OCR.");
      await page.render({ canvasContext: ctx, viewport }).promise;
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      canvas.width = 0;
      canvas.height = 0;
      page.cleanup();
      if (!blob) continue;
      const text = await ocr.recognize(
        blob,
        (f, label) => onProgress?.((n + f) / pages.length, `OCR page ${i} — ${label}`),
        signal,
      );
      chunks.push({ id: uid("chunk"), page: i, section: null, text, order: i - 1 });
    }
  } finally {
    await ocr.terminate();
  }

  return {
    chunks,
    pageCount: last,
    metadata: null,
    needsOcr: false,
    scannedPages: [],
    warning:
      "Text was recognised with OCR and may contain minor errors — please review important details.",
  };
}

export interface OcrOptions {
  /** Tesseract language code(s), e.g. "eng" or "eng+hin". Defaults to English. */
  language?: string;
}

/** Language data is fetched once per language and cached by Tesseract in IndexedDB. */
const TESSDATA_URL = "https://tessdata.projectnaptha.com/4.0.0";

interface OcrWorker {
  recognize(image: Blob, onProgress: ProgressFn | undefined, signal: AbortSignal | undefined): Promise<string>;
  terminate(): Promise<void>;
}

/**
 * Start a Tesseract worker. The worker script and WebAssembly core are served
 * by NoticePilot from /ocr (copied there from node_modules at build time), so
 * no third-party code runs on the page; only the language data comes from the
 * Tesseract data host.
 */
async function createOcrWorker(language: string | undefined, signal: AbortSignal | undefined): Promise<OcrWorker> {
  const { createWorker } = await import("tesseract.js");
  throwIfAborted(signal);
  let report: ProgressFn | undefined;
  const origin = window.location.origin;
  const worker = await createWorker(sanitiseLanguage(language), 1, {
    workerPath: `${origin}/ocr/worker.min.js`,
    corePath: `${origin}/ocr/core`,
    langPath: TESSDATA_URL,
    logger: (m: { status?: string; progress?: number }) => {
      if (m.status === "recognizing text") {
        report?.(Math.max(0, Math.min(1, m.progress ?? 0)), "Recognising text");
      } else if (m.status) {
        report?.(0, m.status);
      }
    },
  });
  return {
    async recognize(image, onProgress, abortSignal) {
      report = onProgress;
      // A Tesseract job cannot be interrupted, so stop waiting on abort and
      // let terminate() kill the worker.
      const { data } = await raceAbort(worker.recognize(image), abortSignal);
      return data.text ?? "";
    },
    async terminate() {
      await worker.terminate().catch(() => undefined);
    },
  };
}

/** Only well-formed Tesseract codes ("eng", "eng+hin"); anything else falls back to English. */
export function sanitiseLanguage(language: string | undefined): string {
  const value = (language ?? "").trim();
  return /^[a-z_]{3,10}(\+[a-z_]{3,10}){0,3}$/.test(value) ? value : "eng";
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
