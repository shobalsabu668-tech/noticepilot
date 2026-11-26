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

  it("keeps a task due date that the source quote supports", async () => {
    mockGenerate.mockResolvedValue(JSON.stringify(aiJson));
    const result = await analyzeDocument({ chunks, format: "pdf" });
    expect(result.tasks[0]!.dueDate).toBe("2026-11-24");
    expect(result.tasks[0]!.requiresConfirmation).toBe(false);
  });

  it("flags a task due date the document doesn't contain", async () => {
    const wrong = { ...aiJson, tasks: [{ ...aiJson.tasks[0], dueDate: "2026-11-27" }] };
    mockGenerate.mockResolvedValue(JSON.stringify(wrong));
    const result = await analyzeDocument({ chunks, format: "pdf" });
    expect(result.tasks[0]!.dueDate).toBe("2026-11-27");
    expect(result.tasks[0]!.requiresConfirmation).toBe(true);
  });

  it("flags a task due date that isn't a real calendar day", async () => {
    const impossible = { ...aiJson, tasks: [{ ...aiJson.tasks[0], dueDate: "2026-02-30" }] };
    mockGenerate.mockResolvedValue(JSON.stringify(impossible));
    const result = await analyzeDocument({ chunks, format: "pdf" });
    expect(result.tasks[0]!.dueDate).toBeNull();
    expect(result.tasks[0]!.requiresConfirmation).toBe(true);
  });

  it("drops a fee due date the document doesn't contain", async () => {
    const withFee = {
      ...aiJson,
      fees: [
        { label: "Registration fee", amount: "500", currency: "INR", reason: null, dueDate: "2026-12-01", lateFee: null, source: { page: 1, quote: "The fee is ₹500." } },
      ],
    };
    mockGenerate.mockResolvedValue(JSON.stringify(withFee));
    const result = await analyzeDocument({ chunks, format: "pdf" });
    expect(result.fees[0]!.dueDate).toBeNull();
  });

  it("reads an ambiguous numeric date in the user's order and flags it", async () => {
    const numeric: TextChunk[] = [{ id: "n", page: 1, section: null, order: 0, text: "Fees must be paid by 03/04/2027." }];
    const json = {
      ...aiJson,
      dates: [{ ...aiJson.dates[0], originalExpression: "03/04/2027", normalisedDate: "2027-04-03", source: { page: 1, quote: "Fees must be paid by 03/04/2027." } }],
      tasks: [],
    };
    mockGenerate.mockResolvedValue(JSON.stringify(json));
    const us = await analyzeDocument({ chunks: numeric, format: "pdf", dayFirst: false });
    expect(us.dates[0]!.normalisedDate).toBe("2027-03-04");
    expect(us.dates[0]!.requiresConfirmation).toBe(true);
    const uk = await analyzeDocument({ chunks: numeric, format: "pdf", dayFirst: true });
    expect(uk.dates[0]!.normalisedDate).toBe("2027-04-03");
  });

  it("flags a date whose quote can't be found", async () => {
    const bad = { ...aiJson, dates: [{ ...aiJson.dates[0], source: { page: 1, quote: "the deadline is next Tuesday" } }] };
    mockGenerate.mockResolvedValue(JSON.stringify(bad));
    const result = await analyzeDocument({ chunks, format: "pdf" });
    expect(result.dates[0]!.requiresConfirmation).toBe(true);
    expect(result.dates[0]!.confidence).toBe("low");
  });

  it("throws after repeated invalid responses", async () => {
    mockGenerate.mockResolvedValue("not json at all");
    await expect(
      analyzeDocument({ chunks, format: "pdf" }),
    ).rejects.toThrow();
  });
});
