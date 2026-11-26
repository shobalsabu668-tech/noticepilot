import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerQuestion } from "@/lib/ai/chat";
import { selectExcerpts } from "@/lib/ai/assist";
import type { StoredDocument } from "@/types";

vi.mock("@/lib/ai/client", () => ({
  generateJsonText: vi.fn(),
  parseJsonLoose: (text: string) => JSON.parse(text),
}));

import { generateJsonText } from "@/lib/ai/client";

const mockGenerate = vi.mocked(generateJsonText);

const excerpt = {
  documentId: "d1",
  documentName: "Notice.pdf",
  chunkId: "c1",
  page: 2,
  section: null,
  text: "Late submissions will incur a penalty of ₹100 per day. The final deadline is 30 November 2026.",
};

function doc(id: string, pages: string[]): StoredDocument {
  return {
    id,
    name: `${id}.pdf`,
    mimeType: "application/pdf",
    size: 1,
    category: null,
    status: "ready",
    createdAt: 0,
    updatedAt: 0,
    isDemo: false,
    progress: 1,
    stageLabel: null,
    chunks: pages.map((text, i) => ({ id: `${id}_${i}`, page: i + 1, section: null, text, order: i })),
    pageCount: pages.length,
    metadata: null,
    analysis: null,
    error: null,
  };
}

describe("answerQuestion", () => {
  beforeEach(() => mockGenerate.mockReset());

  it("cites only quotes found in the excerpts and marks the answer grounded", async () => {
    mockGenerate.mockResolvedValue(
      JSON.stringify({
        answer: "₹100 per day.",
        generalOnly: false,
        uncertainty: null,
        quotes: ["Late submissions will incur a penalty of ₹100 per day.", "A fine of ₹500 applies."],
      }),
    );
    const r = await answerQuestion({ question: "What if I'm late?", excerpts: [excerpt] });
    expect(r.grounded).toBe(true);
    expect(r.sources).toHaveLength(1);
    expect(r.sources[0]).toMatchObject({ documentId: "d1", page: 2 });
    expect(r.unmatchedQuotes).toBe(1);
  });

  it("is not grounded when no quote can be found", async () => {
    mockGenerate.mockResolvedValue(
      JSON.stringify({ answer: "The deadline is 5 December.", generalOnly: false, uncertainty: null, quotes: ["The deadline is 5 December 2026."] }),
    );
    const r = await answerQuestion({ question: "When is it due?", excerpts: [excerpt] });
    expect(r.grounded).toBe(false);
    expect(r.sources).toEqual([]);
  });

  it("sends the conversation so follow-ups make sense", async () => {
    mockGenerate.mockResolvedValue(JSON.stringify({ answer: "₹100 per day.", generalOnly: false, uncertainty: null, quotes: [] }));
    await answerQuestion({
      question: "and if it's late?",
      excerpts: [excerpt],
      history: [
        { role: "user", content: "When is the assignment due?" },
        { role: "assistant", content: "30 November 2026." },
      ],
    });
    const prompt = mockGenerate.mock.calls[0]![0];
    expect(prompt).toContain("Student: When is the assignment due?");
    expect(prompt).toContain("Assistant: 30 November 2026.");
    expect(prompt).toContain("USER QUESTION\nand if it's late?");
  });
});

describe("selectExcerpts", () => {
  it("sends only the relevant passages, not whole documents", () => {
    const filler = "Unrelated campus news about the library and sports day. ".repeat(40);
    const documents = [
      doc("a", [filler, "The examination fee must be paid before 2 December 2026.", filler]),
      doc("b", [filler, filler]),
    ];
    const picked = selectExcerpts("When is the exam fee due?", documents);
    expect(picked.length).toBeGreaterThan(0);
    expect(picked[0]!.text).toContain("examination fee");
    const total = picked.reduce((n, e) => n + e.text.length, 0);
    const all = documents.flatMap((d) => d.chunks).reduce((n, c) => n + c.text.length, 0);
    expect(total).toBeLessThan(all);
  });
});
