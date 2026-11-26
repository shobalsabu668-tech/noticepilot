import { describe, expect, it } from "vitest";
import { retrieveRelevantChunks } from "@/lib/retrieval/lexical";
import type { StoredDocument } from "@/types";

const doc: StoredDocument = {
  id: "d1",
  name: "notice.pdf",
  mimeType: "application/pdf",
  size: 100,
  category: "notice",
  status: "ready",
  createdAt: 1,
  updatedAt: 1,
  isDemo: false,
  progress: 1,
  stageLabel: null,
  pageCount: 2,
  metadata: null,
  analysis: null,
  error: null,
  chunks: [
    { id: "c1", page: 1, section: null, text: "Registration closes on 24 November 2026.", order: 0 },
    { id: "c2", page: 2, section: "Contact", text: "Contact the office for help with fees.", order: 1 },
  ],
};

describe("retrieveRelevantChunks", () => {
  it("returns the most relevant chunk for a query", () => {
    const res = retrieveRelevantChunks("When does registration close?", [doc], 3);
    expect(res.length).toBeGreaterThan(0);
    expect(res[0]!.chunkId).toBe("c1");
    expect(res[0]!.page).toBe(1);
  });

  it("returns empty for an empty query", () => {
    expect(retrieveRelevantChunks("", [doc], 3)).toEqual([]);
  });

  it("returns empty when no documents provided", () => {
    expect(retrieveRelevantChunks("fees", [], 3)).toEqual([]);
  });
});
