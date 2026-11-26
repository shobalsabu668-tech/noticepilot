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
