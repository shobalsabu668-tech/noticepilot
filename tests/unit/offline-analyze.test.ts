import { describe, expect, it } from "vitest";
import type { AnalysisResult } from "@/types";
import { analyzeOffline, MAX_OFFLINE_TASKS, mostlyNotEnglish } from "@/lib/offline/analyze";
import { buildDemoDocument, DEMO_WRITTEN_FOR_DATE } from "@/lib/demo/seed";
import { verifyQuote } from "@/lib/extraction/quoteVerify";
import {
  ASSIGNMENT_BRIEF_TXT,
  chunk,
  CORRIGENDUM_TXT,
  EXAM_TIMETABLE_TXT,
  FLAT_PDF_PAGE,
  HOSTEL_NOTICE_TXT,
} from "./fixtures/offlineSamples";

const NOW = { now: new Date("2026-11-20T10:00:00Z") };

function allSources(a: AnalysisResult) {
  return [
    ...a.dates,
    ...a.tasks,
    ...a.fees,
    ...a.requiredDocuments,
    ...a.eligibility,
    ...a.importantInformation,
    ...a.attentionItems,
  ].map((x) => x.source);
}

const dated = (a: AnalysisResult) => Object.fromEntries(a.dates.filter((d) => d.normalisedDate).map((d) => [d.title, d.normalisedDate]));

describe("analyzeOffline — demo notice", () => {
  const demo = buildDemoDocument(DEMO_WRITTEN_FOR_DATE);
  const a = analyzeOffline({ chunks: demo.chunks, format: "pdf", fileName: demo.name }, NOW);

  it("reads the overview", () => {
    expect(a.engine).toBe("offline");
    expect(a.document.organisation).toBe("Holy Cross Institute of Technology");
    expect(a.document.issueDate).toBe("2026-11-12");
    expect(a.document.category).toBe("notice");
    expect(a.document.audience).toEqual(["BCA Semester V students"]);
  });

  it("extracts every dated deadline with a sensible title", () => {
    expect(dated(a)).toMatchObject({
      "Internal Assessment examinations start": "2026-11-28",
      "Internal Assessment examinations end": "2026-12-05",
      "IA registration deadline": "2026-11-24",
      "Machine Learning assignment (Assignment 3) submission": "2026-11-30",
    });
    // The issue date is metadata, not a deadline.
    expect(a.dates.some((d) => d.normalisedDate === "2026-11-12")).toBe(false);
    const relative = a.dates.find((d) => d.normalisedDate === null);
    expect(relative?.requiresConfirmation).toBe(true);
  });

  it("turns instructions into tasks with due dates", () => {
    const byTitle = Object.fromEntries(a.tasks.map((t) => [t.title, t]));
    expect(byTitle["Complete IA registration through the student portal"]?.dueDate).toBe("2026-11-24");
    expect(byTitle["Pay registration fee online (₹500)"]?.dueDate).toBe("2026-11-24");
    expect(byTitle["Submit Machine Learning assignment (Assignment 3)"]?.dueDate).toBe("2026-11-30");
    const conditional = a.tasks.find((t) => t.title.startsWith("Submit a written undertaking"));
    expect(conditional?.requiresConfirmation).toBe(true);
    expect(a.tasks.find((t) => t.title.startsWith("Carry"))?.title).toBe(
      "Carry student identity card, IA hall ticket and passport-sized photograph",
    );
  });

  it("finds fees, documents, eligibility and rules", () => {
    expect(a.fees.map((f) => [f.label, `${f.currency}${f.amount}`, f.lateFee])).toEqual([
      ["Registration fee", "₹500", null],
      ["Late submission penalty", "₹100", "₹100 per day"],
    ]);
    expect(a.requiredDocuments.map((r) => r.title)).toEqual(
      expect.arrayContaining(["Student identity card", "IA hall ticket", "Passport-sized photograph"]),
    );
    expect(a.eligibility.map((e) => e.title)).toEqual(["Minimum 75% attendance", "65%–75% attendance rule"]);
    expect(a.attentionItems.map((x) => x.title)).toEqual(expect.arrayContaining(["Mobile phones prohibited"]));
  });

  it("only ever quotes text that exists in the document", () => {
    for (const source of allSources(a)) {
      expect(source.verified).toBe(true);
      expect(verifyQuote(source.quote, demo.chunks).verified).toBe(true);
    }
  });
});

describe("analyzeOffline — other documents", () => {
  it("hostel notice: grouped amounts, numeric dates, list items, inferred year", () => {
    const a = analyzeOffline({ chunks: [chunk(HOSTEL_NOTICE_TXT)], format: "txt" }, NOW);
    expect(a.document.title).toBe("Hostel Room Renewal for the Academic Year 2027-28");
    expect(a.document.issueDate).toBe("2027-02-03");
    expect(a.document.audience).toEqual(["Hostel residents"]);
    expect(a.fees.find((f) => f.label === "Hostel fee")).toMatchObject({ amount: "45,000", currency: "₹", dueDate: "2027-02-28" });
    expect(a.tasks.map((t) => t.title)).toEqual(
      expect.arrayContaining(["Pay hostel fee at the accounts office (₹45,000)"]),
    );
    expect(a.requiredDocuments.map((r) => r.title)).toEqual([
      "Copy of the fee receipt",
      "Passport size photographs",
      "Signed parent consent form",
    ]);
    const inferred = a.dates.find((d) => d.originalExpression === "by 5 March");
    expect(inferred).toMatchObject({ normalisedDate: "2027-03-05", requiresConfirmation: true, confidence: "medium" });
  });

  it("exam timetable: one date per row, titled by subject", () => {
    const a = analyzeOffline({ chunks: [chunk(EXAM_TIMETABLE_TXT)], format: "txt" }, NOW);
    expect(a.document.category).toBe("exam_timetable");
    expect(dated(a)).toMatchObject({
      "Data Structures": "2026-12-14",
      "Database Management": "2026-12-16",
      "Digital Techniques": "2026-12-18",
      "Object Oriented Programming": "2026-12-21",
    });
    expect(a.dates.filter((d) => d.type === "examination")).toHaveLength(6);
    expect(a.importantInformation[0]?.title).toBe("Timetable");
  });

  it("US assignment brief: month-first dates and dollar fees", () => {
    const a = analyzeOffline(
      { chunks: [chunk(ASSIGNMENT_BRIEF_TXT)], format: "txt" },
      { now: new Date("2026-03-05T00:00:00Z"), dayFirst: false },
    );
    expect(a.document.title).toBe("Project 2: Query Optimizer");
    expect(a.document.category).toBe("assignment");
    expect(a.tasks[0]).toMatchObject({ title: "Submit code and a 3-page design report on Gradescope", dueDate: "2026-03-20" });
    expect(a.fees[0]).toMatchObject({ label: "Lab fee", amount: "25", currency: "$" });
    expect(a.attentionItems.map((x) => x.title)).toContain("Late submissions won't be accepted");
  });

  it("flattened PDF page: finds title, organisation and issue date inline", () => {
    const a = analyzeOffline({ chunks: [chunk(FLAT_PDF_PAGE, 1)], format: "pdf" }, NOW);
    expect(a.document.title).toBe("Annual Sports Meet 2026");
    expect(a.document.organisation).toBe("Kendriya Vidyalaya Sangathan Regional Office Bhopal");
    expect(a.document.issueDate).toBe("2026-11-10");
    expect(dated(a)).toMatchObject({ "Annual Sports Meet starts": "2026-12-02", "Annual Sports Meet ends": "2026-12-04" });
    expect(a.dates.every((d) => d.source.page === 1)).toBe(true);
  });

  it("corrigendum: flags that it changes earlier instructions", () => {
    const a = analyzeOffline({ chunks: [chunk(CORRIGENDUM_TXT)], format: "txt" }, NOW);
    expect(a.attentionItems[0]?.title).toBe("This document changes earlier instructions");
    expect(a.attentionItems[0]?.severity).toBe("high");
    expect(a.tasks[0]?.dueDate).toBe("2026-12-03");
  });

  it("copes with text that has nothing to extract", () => {
    const a = analyzeOffline({ chunks: [chunk("lorem ipsum dolor sit amet")], format: "txt", fileName: "notes_v2.txt" });
    expect(a.document.title).toBe("Notes v2");
    expect(a.dates).toEqual([]);
    expect(a.tasks).toEqual([]);
    expect(typeof a.document.summary).toBe("string");
  });

  it("every sample's quotes verify against its own text", () => {
    const samples = [HOSTEL_NOTICE_TXT, EXAM_TIMETABLE_TXT, ASSIGNMENT_BRIEF_TXT, FLAT_PDF_PAGE, CORRIGENDUM_TXT];
    for (const text of samples) {
      const chunks = [chunk(text)];
      const a = analyzeOffline({ chunks, format: "txt" }, NOW);
      for (const source of allSources(a)) expect(verifyQuote(source.quote, chunks).verified).toBe(true);
    }
  });
});

describe("analyzeOffline limits are visible", () => {
  it("flags a document that is mostly not in English", () => {
    const hindi = "सभी छात्रों को 30 नवंबर 2026 तक पंजीकरण पूरा करना होगा। शुल्क ₹500 है। ".repeat(8);
    const a = analyzeOffline({ chunks: [{ id: "h", page: null, section: null, text: hindi, order: 0 }], format: "txt" }, NOW);
    expect(a.attentionItems[0]?.title).toBe("Document isn't mainly in English");
    expect(mostlyNotEnglish([{ id: "e", page: null, section: null, text: "All students must register. ".repeat(20), order: 0 }])).toBe(false);
  });

  it("says when it stopped listing tasks", () => {
    const lines = Array.from({ length: MAX_OFFLINE_TASKS + 10 }, (_, i) => `Students must submit form ${i + 1} to office ${i + 1} before 30 November 2026.`).join("\n\n");
    const a = analyzeOffline({ chunks: [{ id: "m", page: null, section: null, text: lines, order: 0 }], format: "txt" }, NOW);
    expect(a.tasks.length).toBeLessThanOrEqual(MAX_OFFLINE_TASKS);
    if (a.tasks.length === MAX_OFFLINE_TASKS) {
      expect(a.attentionItems.some((x) => x.title === "More tasks than shown")).toBe(true);
    }
  });
});
