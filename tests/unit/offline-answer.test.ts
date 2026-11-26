import { describe, expect, it } from "vitest";
import type { StoredDocument } from "@/types";
import { answerOffline, looksLikeFollowUp } from "@/lib/offline/answer";
import { compareOffline } from "@/lib/offline/compare";
import { buildDemoDocument, DEMO_WRITTEN_FOR_DATE } from "@/lib/demo/seed";
import { chunk, CORRIGENDUM_TXT, HOSTEL_NOTICE_TXT } from "./fixtures/offlineSamples";

function textDoc(id: string, name: string, text: string): StoredDocument {
  return {
    id,
    name,
    mimeType: "text/plain",
    size: text.length,
    category: null,
    status: "ready",
    createdAt: 0,
    updatedAt: 0,
    isDemo: false,
    progress: 1,
    stageLabel: null,
    chunks: [chunk(text)],
    pageCount: null,
    metadata: null,
    analysis: null,
    error: null,
  };
}

describe("answerOffline", () => {
  const demo = buildDemoDocument(DEMO_WRITTEN_FOR_DATE);

  it("answers deadline questions from the extracted dates, with sources", () => {
    const r = answerOffline("What is the final submission date?", [demo]);
    expect(r.engine).toBe("offline");
    expect(r.answer).toMatch(/30 November 2026/);
    expect(r.sources.length).toBeGreaterThan(0);
    expect(r.sources[0]?.documentId).toBe(demo.id);
  });

  it("answers what to bring, fees and late penalties", () => {
    expect(answerOffline("What documents do I need?", [demo]).answer).toMatch(/hall ticket/i);
    expect(answerOffline("How much do I have to pay?", [demo]).answer).toMatch(/₹500/);
    expect(answerOffline("What happens if I submit late?", [demo]).answer).toMatch(/₹100 per day/);
  });

  it("explains the document using its summary", () => {
    const r = answerOffline("Explain this document in simple English.", [demo]);
    expect(r.answer).toContain(demo.analysis!.document.summary);
  });

  it("falls back to quoting the best-matching sentence", () => {
    const r = answerOffline("Where is room 204?", [demo]);
    expect(r.answer).toMatch(/Room 204/);
    expect(r.grounded).toBe(true);
  });

  it("works on documents without a stored analysis", () => {
    const hostel = textDoc("h", "hostel.txt", HOSTEL_NOTICE_TXT);
    const r = answerOffline("How much is the hostel fee?", [hostel]);
    expect(r.answer).toMatch(/₹45,000/);
  });

  it("says so when nothing matches", () => {
    const r = answerOffline("zebra quantum", [demo]);
    expect(r.grounded).toBe(false);
    expect(r.sources).toEqual([]);
  });
});

describe("compareOffline", () => {
  it("finds a changed deadline and the document that supersedes it", () => {
    const demo = buildDemoDocument(DEMO_WRITTEN_FOR_DATE);
    const corrigendum = textDoc("corr", "Corrigendum.txt", CORRIGENDUM_TXT);
    const conflicts = compareOffline([demo, corrigendum]);
    const deadline = conflicts.find((c) => c.kind === "deadline");
    expect(deadline).toBeDefined();
    expect(deadline!.description).toMatch(/30 November 2026/);
    expect(deadline!.description).toMatch(/3 December 2026/);
    expect(deadline!.supersededByDocumentId).toBe("corr");
    expect(deadline!.items.map((i) => i.documentId)).toEqual([demo.id, "corr"]);
  });

  it("reports nothing for unrelated documents", () => {
    const demo = buildDemoDocument(DEMO_WRITTEN_FOR_DATE);
    const hostel = textDoc("h", "hostel.txt", HOSTEL_NOTICE_TXT);
    expect(compareOffline([demo, hostel])).toEqual([]);
  });
});

describe("answerOffline intent routing", () => {
  it("treats 'what do I need to do, and by when?' as a task question", () => {
    const r = answerOffline("What do I need to do, and by when?", [buildDemoDocument(DEMO_WRITTEN_FOR_DATE)]);
    expect(r.answer).toMatch(/^What you need to do:/);
    expect(r.answer).toMatch(/Complete IA registration/);
  });
});

describe("answerOffline follow-up questions", () => {
  it("recognises follow-ups", () => {
    expect(looksLikeFollowUp("and the fee for that?")).toBe(true);
    expect(looksLikeFollowUp("When is it due?")).toBe(true);
    expect(looksLikeFollowUp("What documents do I need to bring to the examination hall?")).toBe(false);
    // "it" inside "submit" or "eligibility" is not a pronoun.
    expect(looksLikeFollowUp("When do I submit the Machine Learning assignment?")).toBe(false);
    expect(looksLikeFollowUp("Explain the eligibility rules for the internal assessment")).toBe(false);
  });

  it("borrows the subject of the previous question", () => {
    const demo = buildDemoDocument(DEMO_WRITTEN_FOR_DATE);
    const r = answerOffline("and what if it's late?", [demo], {
      previousQuestion: "When is the Machine Learning assignment due?",
    });
    expect(r.grounded).toBe(true);
    expect(r.answer).toMatch(/₹100 per day/);
  });
});
