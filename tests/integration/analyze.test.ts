import { beforeEach, describe, expect, it, vi } from "vitest";
import { analyzeDocument } from "@/lib/ai/analyze";
import type { TextChunk } from "@/types";

vi.mock("@/lib/ai/client", () => ({
  generateJsonText: vi.fn(),
  parseJsonLoose: (text: string) => JSON.parse(text),
}));

import { generateJsonText } from "@/lib/ai/client";

const mockGenerate = vi.mocked(generateJsonText);

const chunks: TextChunk[] = [
  {
    id: "c1",
    page: 1,
    section: null,
    text: "All students must complete registration before 24 November 2026. The fee is ₹500.",
    order: 0,
  },
];

const aiJson = {
  document: {
    title: "Registration Notice",
    category: "registration",
    organisation: "College",
    issueDate: "2026-11-01",
    summary: "Register before the deadline.",
    audience: ["Students"],
  },
  importantInformation: [],
  dates: [
    {
      title: "Registration deadline",
      originalExpression: "24 November 2026",
      normalisedDate: "2026-11-24",
      type: "registration",
      confidence: "high",
      requiresConfirmation: false,
      reason: null,
      source: { page: 1, quote: "complete registration before 24 November 2026" },
    },
  ],
  tasks: [
    {
      title: "Register",
      description: "",
      priority: "high",
      dueDate: "2026-11-24",
      requiresConfirmation: false,
      source: { page: 1, quote: "complete registration before 24 November 2026" },
    },
  ],
  requiredDocuments: [],
  eligibility: [],
  fees: [],
  attentionItems: [],
};

describe("analyzeDocument (integration)", () => {
  beforeEach(() => {
    mockGenerate.mockReset();
  });

  it("post-processes a valid response: adds ids, verifies quotes, re-derives dates", async () => {
    mockGenerate.mockResolvedValue(JSON.stringify(aiJson));

    const result = await analyzeDocument({ chunks, format: "pdf" });

    expect(result.document.title).toBe("Registration Notice");
    expect(result.dates).toHaveLength(1);
    expect(result.dates[0]!.normalisedDate).toBe("2026-11-24");
    expect(result.dates[0]!.source.verified).toBe(true);
    expect(result.dates[0]!.id).toBeTruthy();
    expect(result.tasks[0]!.id).toBeTruthy();
    expect(result.tasks[0]!.source.verified).toBe(true);
  });

  it("marks a hallucinated quotation as unverified", async () => {
    const bad = {
      ...aiJson,
      dates: [
        {
          ...aiJson.dates[0],
          source: { page: 1, quote: "the deadline is next Tuesday" },
        },
      ],
    };
    mockGenerate.mockResolvedValue(JSON.stringify(bad));

    const result = await analyzeDocument({ chunks, format: "pdf" });
    expect(result.dates[0]!.source.verified).toBe(false);
  });

  it("re-derives an ambiguous date to null rather than trusting the model", async () => {
    const ambiguous = {
      ...aiJson,
      dates: [
        {
          ...aiJson.dates[0],
          originalExpression: "within seven working days",
          normalisedDate: "2026-12-05",
          requiresConfirmation: false,
        },
      ],
    };
    mockGenerate.mockResolvedValue(JSON.stringify(ambiguous));

    const result = await analyzeDocument({ chunks, format: "pdf" });
    expect(result.dates[0]!.normalisedDate).toBeNull();
    expect(result.dates[0]!.requiresConfirmation).toBe(true);
  });

  it("throws after repeated invalid responses", async () => {
    mockGenerate.mockResolvedValue("not json at all");
    await expect(
      analyzeDocument({ chunks, format: "pdf" }),
    ).rejects.toThrow();
  });
});
