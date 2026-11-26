import { describe, expect, it } from "vitest";
import { mergeOcrPages } from "@/lib/documents/process";
import { sanitiseLanguage } from "@/lib/documents/extractors";
import { ProcessingCancelledError, raceAbort } from "@/lib/documents/cancel";
import { splitLongParagraph } from "@/lib/documents/extractors";
import { detectDuplicate } from "@/lib/documents/validate";
import { buildDemoDocument, DEMO_WRITTEN_FOR_DATE } from "@/lib/demo/seed";

describe("raceAbort", () => {
  it("resolves normally when not aborted", async () => {
    await expect(raceAbort(Promise.resolve(5), new AbortController().signal)).resolves.toBe(5);
  });

  it("rejects with a cancellation error as soon as the signal aborts", async () => {
    const controller = new AbortController();
    const never = new Promise<number>(() => undefined);
    const raced = raceAbort(never, controller.signal);
    controller.abort();
    await expect(raced).rejects.toBeInstanceOf(ProcessingCancelledError);
  });

  it("rejects immediately for an already-aborted signal", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(raceAbort(Promise.resolve(1), controller.signal)).rejects.toBeInstanceOf(
      ProcessingCancelledError,
    );
  });
});

describe("splitLongParagraph", () => {
  it("leaves short paragraphs alone", () => {
    expect(splitLongParagraph("Short text.", 2000)).toEqual(["Short text."]);
  });

  it("splits long text into bounded parts, preferring sentence ends", () => {
    const sentence = "Students must register before the deadline. ";
    const text = sentence.repeat(200).trim();
    const parts = splitLongParagraph(text, 2000);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(2000);
    expect(parts[0]!.endsWith(".")).toBe(true);
    expect(parts.join(" ")).toBe(text);
  });

  it("hard-splits text with no spaces", () => {
    const parts = splitLongParagraph("x".repeat(4500), 2000);
    expect(parts.map((p) => p.length)).toEqual([2000, 2000, 500]);
  });
});

describe("detectDuplicate", () => {
  const file = { name: "DCA-Internal-Assessment-Announcement.pdf", size: 0 } as File;

  it("flags a matching processed document", () => {
    const doc = { ...buildDemoDocument(DEMO_WRITTEN_FOR_DATE), size: 0 };
    expect(detectDuplicate(file, [doc])).not.toBeNull();
  });

  it("ignores a cancelled upload that never extracted text", () => {
    const doc = { ...buildDemoDocument(DEMO_WRITTEN_FOR_DATE), size: 0, status: "cancelled" as const, chunks: [] };
    expect(detectDuplicate(file, [doc])).toBeNull();
  });
});

describe("OCR helpers", () => {
  it("puts OCR text into the scanned pages only", () => {
    const base = {
      chunks: [
        { id: "p1", page: 1, section: null, text: "Typed cover page with plenty of selectable text.", order: 0 },
        { id: "p2", page: 2, section: null, text: "", order: 1 },
        { id: "p3", page: 3, section: null, text: "Typed final page.", order: 2 },
      ],
      pageCount: 3,
      metadata: null,
      needsOcr: false,
      scannedPages: [2],
      warning: null,
    };
    const ocr = {
      chunks: [{ id: "o2", page: 2, section: null, text: " Fee must be paid by 2 December 2026. ", order: 1 }],
      pageCount: 3,
      metadata: null,
      needsOcr: false,
      scannedPages: [],
      warning: "OCR warning",
    };
    const merged = mergeOcrPages(base, ocr);
    expect(merged.chunks.map((c) => c.text)).toEqual([
      "Typed cover page with plenty of selectable text.",
      "Fee must be paid by 2 December 2026.",
      "Typed final page.",
    ]);
    expect(merged.chunks[1]!.id).toBe("p2");
    expect(merged.scannedPages).toEqual([]);
  });

  it("only accepts well-formed OCR language codes", () => {
    expect(sanitiseLanguage("eng+hin")).toBe("eng+hin");
    expect(sanitiseLanguage("../../etc")).toBe("eng");
    expect(sanitiseLanguage(undefined)).toBe("eng");
  });
});
