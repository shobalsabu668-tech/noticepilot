import { beforeEach, describe, expect, it, vi } from "vitest";
import { compareDocuments } from "@/lib/ai/compare";
import type { AnalysisResult, StoredDocument } from "@/types";

vi.mock("@/lib/ai/client", () => ({
  generateJsonText: vi.fn(),
  parseJsonLoose: (text: string) => JSON.parse(text),
}));

import { generateJsonText } from "@/lib/ai/client";

const mockGenerate = vi.mocked(generateJsonText);

function analysis(): AnalysisResult {
  return {
    document: { title: "Notice", category: "notice", organisation: null, issueDate: null, summary: "A notice.", audience: [] },
    importantInformation: [],
    dates: [],
    tasks: [],
    requiredDocuments: [],
    eligibility: [],
    fees: [],
    attentionItems: [],
    engine: "ai",
    engineNote: null,
  };
}

function doc(id: string, text: string): StoredDocument {
  return {
    id,
    name: "Notice.pdf", // same name on purpose
    mimeType: "application/pdf",
    size: 1,
    category: null,
    status: "ready",
    createdAt: 0,
    updatedAt: 0,
    isDemo: false,
    progress: 1,
    stageLabel: null,
    chunks: [{ id: `${id}_c`, page: 1, section: null, text, order: 0 }],
    pageCount: 1,
    metadata: null,
    analysis: analysis(),
    error: null,
  };
}

describe("compareDocuments", () => {
  beforeEach(() => mockGenerate.mockReset());

  const first = doc("a", "Reports must be submitted in printed form to the department office.");
  const second = doc("b", "Reports must now be uploaded to the LMS only; printed copies are no longer accepted.");

  it("sends each document's text, labelled by reference", async () => {
    mockGenerate.mockResolvedValue(JSON.stringify({ conflicts: [] }));
    await compareDocuments([first, second]);
    const prompt = mockGenerate.mock.calls[0]![0];
    expect(prompt).toContain("[DOCUMENT D1: Notice.pdf]");
    expect(prompt).toContain("[DOCUMENT D2: Notice.pdf]");
    expect(prompt).toContain("printed copies are no longer accepted");
  });

  it("maps items by reference even when names repeat, and verifies quotes", async () => {
    mockGenerate.mockResolvedValue(
      JSON.stringify({
        conflicts: [
          {
            kind: "instruction",
            title: "How to submit reports",
            description: "",
            items: [
              { documentRef: "D1", claim: "Printed", quote: "Reports must be submitted in printed form" },
              { documentRef: "D2", claim: "LMS only", quote: "Reports must now be uploaded to the LMS only" },
            ],
            supersededByDocumentRef: null,
            supersededByQuote: null,
          },
        ],
      }),
    );
    const [conflict] = await compareDocuments([first, second]);
    expect(conflict!.items.map((i) => i.documentId)).toEqual(["a", "b"]);
    expect(conflict!.items.every((i) => i.source.verified)).toBe(true);
  });

  it("drops a 'conflict' that only cites one document", async () => {
    mockGenerate.mockResolvedValue(
      JSON.stringify({
        conflicts: [
          {
            kind: "other",
            title: "Only one side",
            description: "",
            items: [{ documentRef: "D1", claim: "x", quote: "Reports must be submitted" }],
            supersededByDocumentRef: null,
            supersededByQuote: null,
          },
        ],
      }),
    );
    expect(await compareDocuments([first, second])).toEqual([]);
  });
});
