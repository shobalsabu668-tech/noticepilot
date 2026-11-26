import { describe, expect, it } from "vitest";
import { verifyQuote, verifySourceRef } from "@/lib/extraction/quoteVerify";
import type { TextChunk } from "@/types";

const chunks: TextChunk[] = [
  {
    id: "c1",
    page: 1,
    section: null,
    text: "All students must submit their registration forms before 24 November 2026.",
    order: 0,
  },
  {
    id: "c2",
    page: 2,
    section: "Contact",
    text: "Contact the office at Room 204 for assistance.",
    order: 1,
  },
];

describe("verifyQuote", () => {
  it("verifies an exact quotation", () => {
    const r = verifyQuote("submit their registration forms before 24 November 2026", chunks);
    expect(r.verified).toBe(true);
    expect(r.page).toBe(1);
  });

  it("tolerates whitespace differences", () => {
    const r = verifyQuote("  submit their   registration forms before 24 November 2026 ", chunks);
    expect(r.verified).toBe(true);
  });

  it("marks an unsupported quotation as unverified", () => {
    const r = verifyQuote("The deadline is next Friday", chunks);
    expect(r.verified).toBe(false);
  });
});

describe("verifyQuote rejects quotes that change the meaning", () => {
  const notice: TextChunk[] = [
    {
      id: "n1",
      page: 1,
      section: null,
      order: 0,
      text:
        "The last date for submission of the assignment is 15 November 2026. " +
        "A late fee of Rs. 500 will be charged after the deadline. " +
        "Students are not required to bring their laptops. " +
        "Examinations begin in December 2026.",
    },
  ];
  const check = (q: string) => verifyQuote(q, notice);

  it("rejects a wrong day", () => {
    const r = check("The last date for submission of the assignment is 18 November 2026.");
    expect(r.verified).toBe(false);
    expect(r.reason).toMatch(/number "18"/);
  });

  it("rejects a wrong month and day", () => {
    expect(check("Submission of the assignment is 25 December 2026").verified).toBe(false);
    expect(check("the last date for submission of the assignment is 15 December 2026").verified).toBe(false);
  });

  it("rejects a wrong amount", () => {
    expect(check("A late fee of Rs. 5 will be charged").verified).toBe(false);
    expect(check("A late fee of Rs. 5000 will be charged after the deadline").verified).toBe(false);
  });

  it("rejects an added negation", () => {
    const r = check("Late fee will not be charged after the deadline");
    expect(r.verified).toBe(false);
  });

  it("rejects a quote that drops the negation before it", () => {
    const r = check("required to bring their laptops");
    expect(r.verified).toBe(false);
    expect(r.reason).toMatch(/not/);
  });

  it("rejects a dropped negation inside the quote", () => {
    expect(check("Students are required to bring their laptops").verified).toBe(false);
  });

  it("does not match a number inside a longer number", () => {
    expect(check("A late fee of Rs. 50 will be charged").verified).toBe(false);
  });

  it("still verifies the real sentences", () => {
    expect(check("The last date for submission of the assignment is 15 November 2026").verified).toBe(true);
    expect(check("A late fee of Rs. 500 will be charged").verified).toBe(true);
    expect(check("Students are not required to bring their laptops").verified).toBe(true);
  });
});

describe("verifyQuote tolerates OCR noise and formatting", () => {
  const scanned: TextChunk[] = [
    {
      id: "s1",
      page: 3,
      section: null,
      order: 0,
      text: "Al1 candidates must subrnit the cornpleted application form on or before 30th Sept 2026 at the exarnination office.",
    },
  ];

  it("accepts one-letter OCR errors in longer words", () => {
    const r = verifyQuote(
      "candidates must submit the completed application form on or before 30th Sept 2026 at the examination office",
      scanned,
    );
    expect(r.verified).toBe(true);
    expect(r.page).toBe(3);
  });

  it("treats month spellings and ordinals as the same date", () => {
    const r = verifyQuote("application form on or before 30 September 2026", scanned);
    expect(r.verified).toBe(true);
  });

  it("still rejects a changed date in noisy text", () => {
    const r = verifyQuote("application form on or before 20th Sept 2026 at the examination office", scanned);
    expect(r.verified).toBe(false);
  });

  it("checks every exact occurrence before rejecting for a nearby negation", () => {
    const twice: TextChunk[] = [
      { id: "t1", page: null, section: null, order: 0, text: "Rule 1: no fee is payable for re-evaluation. Rule 2: fee is payable for re-evaluation of practicals." },
    ];
    expect(verifyQuote("fee is payable for re-evaluation", twice).verified).toBe(true);
  });
});

describe("verifySourceRef", () => {
  it("corrects a page number when the quote lives elsewhere", () => {
    const ref = verifySourceRef(
      { page: 1, section: null, quote: "Contact the office at Room 204" },
      chunks,
      "pdf",
    );
    expect(ref.page).toBe(2);
    expect(ref.verified).toBe(true);
  });

  it("forces page to null for non-paginated formats", () => {
    const ref = verifySourceRef(
      { page: 9, section: null, quote: "Contact the office at Room 204" },
      chunks,
      "docx",
    );
    expect(ref.page).toBeNull();
  });
});
