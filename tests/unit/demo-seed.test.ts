import { describe, expect, it } from "vitest";
import { verifyQuote } from "@/lib/extraction/quoteVerify";
import {
  buildDemoDocument,
  buildDemoTasks,
  demoDayOffset,
  demoShifter,
  DEMO_WRITTEN_FOR_DATE,
} from "@/lib/demo/seed";

describe("demo notice stays current", () => {
  it("keeps the dates as written on the reference day", () => {
    expect(demoDayOffset(DEMO_WRITTEN_FOR_DATE)).toBe(0);
    const doc = buildDemoDocument(DEMO_WRITTEN_FOR_DATE);
    expect(doc.analysis!.tasks[0]!.dueDate).toBe("2026-11-24");
    expect(doc.chunks[0]!.text).toContain("before 24 November 2026");
  });

  it("moves every date by the days since the reference day", () => {
    const later = new Date(2027, 2, 10, 12); // 109 days later
    expect(demoDayOffset(later)).toBe(109);
    const doc = buildDemoDocument(later);
    const text = doc.chunks[0]!.text;
    // Registration was 3 days after the reference day; it still is.
    expect(doc.analysis!.tasks[0]!.dueDate).toBe("2027-03-13");
    expect(text).toContain("before 13 March 2027");
    expect(text).not.toContain("2026 session");
    expect(text).toMatch(/held from 17 March 2027 to 24 March 2027/);
    expect(text).toContain("March 2027 session");
    expect(doc.analysis!.document.issueDate).toBe("2027-03-01");
  });

  it("keeps every quote verifiable after shifting", () => {
    const later = new Date(2027, 0, 2, 12);
    const doc = buildDemoDocument(later);
    const a = doc.analysis!;
    const sources = [
      ...a.importantInformation,
      ...a.dates,
      ...a.tasks,
      ...a.requiredDocuments,
      ...a.eligibility,
      ...a.fees,
      ...a.attentionItems,
    ].map((x) => x.source);
    for (const s of sources) {
      expect(verifyQuote(s.quote, doc.chunks).verified, s.quote).toBe(true);
    }
    for (const t of buildDemoTasks(later)) {
      expect(verifyQuote(t.source!.quote, doc.chunks).verified, t.source!.quote).toBe(true);
    }
  });

  it("names the session across a year boundary", () => {
    const shift = demoShifter(new Date(2027, 0, 22, 12)); // exams 29 Dec 2026 – 5 Jan 2027... shifted
    expect(shift("for the November-December 2026 session")).toMatch(/session$/);
    const doc = buildDemoDocument(new Date(2026, 11, 20, 12)); // +29 days: 27 Dec – 3 Jan
    expect(doc.chunks[0]!.text).toContain("December 2026-January 2027 session");
  });
});
