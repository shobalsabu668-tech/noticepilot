import { describe, expect, it } from "vitest";
import { ProcessingCancelledError, raceAbort } from "@/lib/documents/cancel";
import { splitLongParagraph } from "@/lib/documents/extractors";
import { detectDuplicate } from "@/lib/documents/validate";
import { buildDemoDocument } from "@/lib/demo/seed";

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
    const doc = { ...buildDemoDocument(), size: 0 };
    expect(detectDuplicate(file, [doc])).not.toBeNull();
  });

  it("ignores a cancelled upload that never extracted text", () => {
    const doc = { ...buildDemoDocument(), size: 0, status: "cancelled" as const, chunks: [] };
    expect(detectDuplicate(file, [doc])).toBeNull();
  });
});
