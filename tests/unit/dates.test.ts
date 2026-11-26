import { describe, expect, it } from "vitest";
import {
  bucketDeadline,
  formatIsoDate,
  isIsoDate,
  normaliseDateExpression,
} from "@/lib/dates";

describe("normaliseDateExpression", () => {
  it("normalises an unambiguous 'day month year' expression", () => {
    const r = normaliseDateExpression("28 November 2026");
    expect(r.iso).toBe("2026-11-28");
    expect(r.confidence).toBe("high");
  });

  it("normalises 'month day, year'", () => {
    const r = normaliseDateExpression("November 28, 2026");
    expect(r.iso).toBe("2026-11-28");
  });

  it("normalises numeric dd/mm/yyyy", () => {
    const r = normaliseDateExpression("28/11/2026");
    expect(r.iso).toBe("2026-11-28");
  });

  it("refuses a day/month without a year as ambiguous", () => {
    const r = normaliseDateExpression("15 November");
    expect(r.iso).toBeNull();
    expect(r.confidence).toBe("medium");
  });

  it("refuses relative expressions rather than guessing", () => {
    const r = normaliseDateExpression("within seven working days");
    expect(r.iso).toBeNull();
    expect(r.confidence).toBe("low");
    expect(r.reason).toBeTruthy();
  });

  it("rejects an impossible calendar date", () => {
    const r = normaliseDateExpression("31 February 2026");
    expect(r.iso).toBeNull();
  });

  it("rejects ambiguous numeric day/month (locale-dependent)", () => {
    const r = normaliseDateExpression("03/04");
    expect(r.iso).toBeNull();
  });
});

describe("isIsoDate", () => {
  it("accepts valid dates", () => {
    expect(isIsoDate("2026-11-28")).toBe(true);
  });
  it("rejects invalid dates", () => {
    expect(isIsoDate("2026-02-31")).toBe(false);
    expect(isIsoDate("not-a-date")).toBe(false);
    expect(isIsoDate(null)).toBe(false);
  });
});

describe("bucketDeadline", () => {
  const now = new Date("2026-11-24T12:00:00Z");
  it("classifies overdue", () => {
    expect(bucketDeadline("2026-11-20", now)).toBe("overdue");
  });
  it("classifies today", () => {
    expect(bucketDeadline("2026-11-24", now)).toBe("today");
  });
  it("classifies soon (within 3 days)", () => {
    expect(bucketDeadline("2026-11-26", now)).toBe("soon");
  });
  it("classifies upcoming", () => {
    expect(bucketDeadline("2026-12-10", now)).toBe("upcoming");
  });
  it("classifies no date", () => {
    expect(bucketDeadline(null, now)).toBe("none");
  });
});

describe("bucketDeadline in the selected timezone", () => {
  // 20:00 UTC on 24 Nov = 01:30 on 25 Nov in Kolkata = 12:00 on 24 Nov in Los Angeles.
  const now = new Date("2026-11-24T20:00:00Z");

  it("treats a same-day deadline as today west of UTC", () => {
    expect(bucketDeadline("2026-11-24", now, "America/Los_Angeles")).toBe("today");
  });

  it("rolls over to the next day east of UTC", () => {
    expect(bucketDeadline("2026-11-24", now, "Asia/Kolkata")).toBe("overdue");
    expect(bucketDeadline("2026-11-25", now, "Asia/Kolkata")).toBe("today");
  });

  it("falls back to UTC for an unknown timezone", () => {
    expect(bucketDeadline("2026-11-24", now, "Not/AZone")).toBe("today");
  });
});

describe("formatIsoDate", () => {
  it("formats the stored calendar date without shifting it", () => {
    expect(formatIsoDate("2026-11-24")).toBe("24/11/2026");
    expect(formatIsoDate("2026-11-24", "mm/dd/yyyy")).toBe("11/24/2026");
    expect(formatIsoDate("2026-11-24", "iso")).toBe("2026-11-24");
  });

  it("returns the raw value or a placeholder for invalid input", () => {
    expect(formatIsoDate("2026-02-31")).toBe("2026-02-31");
    expect(formatIsoDate(null)).toBe("No date");
  });
});
