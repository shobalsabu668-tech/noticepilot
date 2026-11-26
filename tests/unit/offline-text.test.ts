import { describe, expect, it } from "vitest";
import { findDates, findMoney, segmentChunks, splitSentences, type DateContext } from "@/lib/offline/text";
import { assemblePdfText } from "@/lib/documents/extractors";

const ctx: DateContext = { docYear: 2026, issueIso: null, dayFirst: true };

describe("findDates", () => {
  it("reads day-month-year, month-day-year and ISO dates", () => {
    const hits = findDates("Register by 24 November 2026, pay by Dec 1, 2026 and attend on 2026-12-09.", ctx);
    expect(hits.map((h) => h.iso)).toEqual(["2026-11-24", "2026-12-01", "2026-12-09"]);
    expect(hits[0]?.preposition).toBe("by");
    expect(hits[0]?.expression).toBe("by 24 November 2026");
  });

  it("splits ranges into a start and an end, including shared months and years", () => {
    const a = findDates("held from 28 November 2026 to 5 December 2026", ctx);
    expect(a.map((h) => [h.role, h.iso])).toEqual([
      ["start", "2026-11-28"],
      ["end", "2026-12-05"],
    ]);
    const b = findDates("The meet runs 2 to 4 December 2026.", ctx);
    expect(b.map((h) => h.iso)).toEqual(["2026-12-02", "2026-12-04"]);
    const c = findDates("Winter break: 28 December – 3 January 2027", ctx);
    expect(c.map((h) => h.iso)).toEqual(["2026-12-28", "2027-01-03"]);
  });

  it("infers a missing year from the document and flags it", () => {
    const [hit] = findDates("Rooms not renewed by 5 March will be re-allotted.", { ...ctx, docYear: 2027 });
    expect(hit?.iso).toBe("2027-03-05");
    expect(hit?.yearInferred).toBe(true);
    expect(hit?.reason).toMatch(/year isn't written/);
  });

  it("rolls an inferred year forward when the date would fall long before the issue date", () => {
    const [hit] = findDates("Classes resume on 6 January.", { docYear: 2026, issueIso: "2026-12-10", dayFirst: true });
    expect(hit?.iso).toBe("2027-01-06");
  });

  it("never guesses a year when the document has none", () => {
    const [hit] = findDates("Submit by 15 November.", { docYear: null, issueIso: null, dayFirst: true });
    expect(hit?.iso).toBeNull();
    expect(hit?.reason).toMatch(/no year/);
  });

  it("flags day/month order only when it is genuinely ambiguous", () => {
    const [amb] = findDates("Pay before 05/12/2026.", ctx);
    expect(amb?.iso).toBe("2026-12-05");
    expect(amb?.numericAmbiguous).toBe(true);
    const [us] = findDates("Pay before 05/12/2026.", { ...ctx, dayFirst: false });
    expect(us?.iso).toBe("2026-05-12");
    const [clear] = findDates("Pay before 28/02/2027.", ctx);
    expect(clear?.iso).toBe("2027-02-28");
    expect(clear?.numericAmbiguous).toBe(false);
  });

  it("rejects impossible dates and recognises relative timing", () => {
    expect(findDates("on 31 November 2026", ctx)).toHaveLength(0);
    const [rel] = findDates("Results will be declared within seven working days of the exams.", ctx);
    expect(rel?.relative).toBe(true);
    expect(rel?.iso).toBeNull();
  });

  it("does not read the modal verb 'may' as a month", () => {
    expect(findDates("Students may 1 day bring a guest.", ctx)).toHaveLength(0);
  });
});

describe("findMoney", () => {
  it("normalises currency symbols and keeps grouped amounts intact", () => {
    const hits = findMoney("Fee Rs. 45,000 per semester, late fee ₹200 per day, lab fee $25 and 500 rupees deposit.");
    expect(hits.map((h) => `${h.symbol}${h.amount}`)).toEqual(["₹45,000", "₹200", "$25", "₹500"]);
  });
});

describe("splitSentences", () => {
  it("does not split on abbreviations, initials or enumerators", () => {
    expect(splitSentences("Pay Rs. 500 at Room No. 4 by 10 a.m. Then report to Dr. A. Kumar. Done.")).toEqual([
      "Pay Rs. 500 at Room No. 4 by 10 a.m. Then report to Dr. A. Kumar.",
      "Done.",
    ]);
  });
});

describe("segmentChunks", () => {
  it("attaches list items to their intro and ends the list at the next paragraph", () => {
    const segs = segmentChunks([
      {
        id: "c",
        page: null,
        section: null,
        order: 0,
        text: "Documents required:\nCopy of the fee receipt\nTwo passport size photographs\n\nStudents with pending dues will not be eligible.",
      },
    ]);
    const items = segs.filter((s) => s.listIntro !== null).map((s) => s.text);
    expect(items).toEqual(["Copy of the fee receipt", "Two passport size photographs"]);
    const after = segs.find((s) => s.text.startsWith("Students with pending"));
    expect(after?.listIntro).toBeNull();
    expect(after?.section).not.toBe("Documents required");
  });

  it("keeps table rows as separate segments rather than headings", () => {
    const segs = segmentChunks([
      { id: "c", page: null, section: null, order: 0, text: "14/12/2026 | Monday | Data Structures | 10:00 AM\n16/12/2026 | Wednesday | Database Management | 10:00 AM - 1:00 PM" },
    ]);
    expect(segs).toHaveLength(2);
    expect(segs.every((s) => s.kind !== "heading")).toBe(true);
  });
});

describe("assemblePdfText", () => {
  const item = (str: string, x: number, y: number, width: number, hasEOL = false) => ({
    str,
    x,
    hasEOL,
    transform: [10, 0, 0, 10, x, y],
    width,
    height: 10,
  });

  it("keeps line and paragraph breaks instead of one run-on line", () => {
    const text = assemblePdfText([
      item("NOTICE", 50, 700, 40, true),
      item("All students must", 50, 688, 90),
      item("register.", 145, 688, 45, true),
      item("Fees", 50, 640, 25),
    ]);
    expect(text).toBe("NOTICE\nAll students must register.\n\nFees");
  });

  it("does not insert spaces inside words split across items", () => {
    expect(assemblePdfText([item("Exami", 50, 700, 30), item("nation", 80, 700, 34)])).toBe("Examination");
  });
});
