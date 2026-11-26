import { describe, expect, it } from "vitest";
import { analysisSchema, chatResponseSchema } from "@/lib/validation/schemas";

const validAnalysis = {
  document: {
    title: "Internal Assessment Announcement",
    category: "notice",
    organisation: "College",
    issueDate: "2026-11-12",
    summary: "A notice about exams.",
    audience: ["Students"],
  },
  importantInformation: [
    { title: "Exam schedule", description: "", category: "Examination", source: { page: 1, quote: "from 28 November 2026" } },
  ],
  dates: [
    {
      title: "Exams begin",
      originalExpression: "28 November 2026",
      normalisedDate: "2026-11-28",
      type: "examination",
      confidence: "high",
      requiresConfirmation: false,
      reason: null,
      source: { page: 1, quote: "from 28 November 2026" },
    },
  ],
  tasks: [],
  requiredDocuments: [],
  eligibility: [],
  fees: [],
  attentionItems: [],
};

describe("analysisSchema", () => {
  it("accepts a complete valid payload", () => {
    expect(analysisSchema.safeParse(validAnalysis).success).toBe(true);
  });

  it("rejects a payload with no document title", () => {
    const bad = { ...validAnalysis, document: { ...validAnalysis.document, title: "" } };
    expect(analysisSchema.safeParse(bad).success).toBe(false);
  });

  it("tolerates missing optional arrays by defaulting them", () => {
    const minimal = { document: { title: "X", summary: "Y" } };
    const result = analysisSchema.safeParse(minimal);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.tasks).toEqual([]);
      expect(result.data.dates).toEqual([]);
      expect(result.data.document.category).toBe("other");
    }
  });

  it("coerces unknown category to 'other'", () => {
    const r = analysisSchema.safeParse({
      document: { title: "X", category: "banana" },
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.document.category).toBe("other");
  });
});

describe("chatResponseSchema", () => {
  it("accepts a valid chat response", () => {
    const r = chatResponseSchema.safeParse({ answer: "Hello", quotes: ["exact"] });
    expect(r.success).toBe(true);
  });

  it("rejects an empty answer", () => {
    expect(chatResponseSchema.safeParse({ answer: "" }).success).toBe(false);
  });
});
