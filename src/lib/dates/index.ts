import type { Confidence } from "@/types";

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface DateParts {
  year: number;
  month: number;
  day: number;
}

/**
 * Parse a strict YYYY-MM-DD into calendar-date components, validating that it
 * is a real calendar day. Date-only values are timezone-independent, so we
 * never convert them through a `Date` instant for comparison or formatting.
 */
export function parseIsoParts(
  value: string | null | undefined,
): DateParts | null {
  if (!value) return null;
  const m = ISO_DATE_RE.exec(value.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function isIsoDate(value: string | null | undefined): boolean {
  return parseIsoParts(value) !== null;
}

/** Calendar-date components for the current instant in a given timezone. */
export function datePartsInTimezone(now: Date, timezone: string): DateParts {
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  } catch {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  }
  const parts = fmt.formatToParts(now);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { year: get("year"), month: get("month"), day: get("day") };
}

/** Whole-day difference: `b - a` in days, using calendar-date components. */
export function daysBetweenParts(a: DateParts, b: DateParts): number {
  const aUtc = Date.UTC(a.year, a.month - 1, a.day);
  const bUtc = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((bUtc - aUtc) / 86_400_000);
}

/**
 * Format a YYYY-MM-DD string. A calendar date has the same label in every
 * timezone, so this formats the stored components directly and never shifts
 * through a UTC instant.
 */
export function formatIsoDate(
  iso: string | null | undefined,
  format: "dd/mm/yyyy" | "mm/dd/yyyy" | "iso" = "dd/mm/yyyy",
): string {
  const p = parseIsoParts(iso);
  if (!p) return iso ?? "No date";
  const dd = String(p.day).padStart(2, "0");
  const mm = String(p.month).padStart(2, "0");
  const yyyy = String(p.year).padStart(4, "0");
  if (format === "iso") return `${yyyy}-${mm}-${dd}`;
  if (format === "mm/dd/yyyy") return `${mm}/${dd}/${yyyy}`;
  return `${dd}/${mm}/${yyyy}`;
}

export type DeadlineBucket =
  | "overdue"
  | "today"
  | "soon"
  | "upcoming"
  | "none";

/**
 * Classify a date-only deadline relative to "today" in the selected timezone.
 * Comparison uses calendar-date components, so a same-day deadline is never
 * shifted across the date line by timezone conversion.
 */
export function bucketDeadline(
  iso: string | null,
  now: Date = new Date(),
  timezone = "UTC",
): DeadlineBucket {
  const target = parseIsoParts(iso);
  if (!target) return "none";
  const today = datePartsInTimezone(now, timezone);
  const diff = daysBetweenParts(today, target);
  if (diff < 0) return "overdue";
  if (diff === 0) return "today";
  if (diff <= 3) return "soon";
  return "upcoming";
}

export const DEADLINE_BUCKET_LABELS: Record<DeadlineBucket, string> = {
  overdue: "Overdue",
  today: "Due today",
  soon: "Due soon",
  upcoming: "Upcoming",
  none: "No confirmed deadline",
};

/**
 * Normalise a wide range of human date expressions to YYYY-MM-DD.
 * Returns null when ambiguous or impossible. Purely deterministic and safe:
 * it never guesses a year that was not present or recoverable from context.
 */
export function normaliseDateExpression(
  raw: string,
  opts: { referenceYear?: number } = {},
): {
  iso: string | null;
  confidence: Confidence;
  reason: string | null;
} {
  const text = raw.trim();
  if (!text) return { iso: null, confidence: "low", reason: "Empty date expression." };

  // Already ISO.
  const isoMatch = ISO_DATE_RE.exec(text);
  if (isoMatch) {
    return { iso: text, confidence: "high", reason: null };
  }

  const year = opts.referenceYear ?? new Date().getFullYear();
  const MONTHS: Record<string, number> = {
    january: 1, jan: 1,
    february: 2, feb: 2,
    march: 3, mar: 3,
    april: 4, apr: 4,
    may: 5,
    june: 6, jun: 6,
    july: 7, jul: 7,
    august: 8, aug: 8,
    september: 9, sep: 9, sept: 9,
    october: 10, oct: 10,
    november: 11, nov: 11,
    december: 12, dec: 12,
  };

  // "15 November 2026", "November 15, 2026", "15th Nov 2026", "15/11/2026", "15-11-2026"
  const withYear =
    /(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s*,?\s*(\d{4})/i.exec(
      text,
    ) ||
    /(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s*(\d{4})/i.exec(
      text,
    ) ||
    /(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/.exec(text);

  if (withYear) {
    const g1 = withYear[1] ?? "";
    const g2 = withYear[2] ?? "";
    const yr = Number(withYear[3]);
    let day: number;
    let month: number;

    if (/[a-z]/i.test(g1)) {
      // Month name first: "November 28, 2026"
      month = MONTHS[g1.toLowerCase()]!;
      day = Number(g2);
    } else if (/[a-z]/i.test(g2)) {
      // Day first: "28 November 2026"
      day = Number(g1);
      month = MONTHS[g2.toLowerCase()]!;
    } else {
      // Numeric "28/11/2026"
      day = Number(g1);
      month = Number(g2);
    }

    if (
      !Number.isFinite(month) ||
      month < 1 ||
      month > 12 ||
      !Number.isFinite(day) ||
      day < 1 ||
      day > 31
    ) {
      return { iso: null, confidence: "low", reason: "Invalid day or month value." };
    }
    const iso = `${yr}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (!isIsoDate(iso)) {
      return { iso: null, confidence: "low", reason: "Resulting date is not a real calendar day." };
    }
    return { iso, confidence: "high", reason: null };
  }

  // "15 November" / "November 15" (no year) -> ambiguous year.
  const noYear =
    /(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*/i.exec(
      text,
    ) ||
    /(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?/i.exec(
      text,
    );
  if (noYear) {
    return {
      iso: null,
      confidence: "medium",
      reason: "A day and month are given but no year, so the date is ambiguous.",
    };
  }

  // Numeric without year "15/11" is too ambiguous across locales -> refuse.
  if (/^\d{1,2}[\/\-.]\d{1,2}$/.test(text)) {
    return {
      iso: null,
      confidence: "low",
      reason: "Day/month without a year is ambiguous.",
    };
  }

  // Relative phrases we can never resolve without a starting date.
  if (
    /within\s+\d+\s+(working|business|calendar)?\s*days?/i.test(text) ||
    /by\s+the\s+end\s+of/i.test(text) ||
    /\bnext\s+(week|month|semester)\b/i.test(text) ||
    /\bsoon\b|\bshortly\b|\btba\b|\bto be (announced|confirmed)\b/i.test(text)
  ) {
    return {
      iso: null,
      confidence: "low",
      reason: "Relative or unspecified timing; no reliable calendar date can be derived.",
    };
  }

  return {
    iso: null,
    confidence: "low",
    reason: "Could not normalise this expression to an unambiguous date.",
  };
}

/** Format a timestamp for a greeting using the configured timezone. */
export function greetingForTime(
  now: Date = new Date(),
  timezone = "UTC",
): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      hour: "numeric",
      hour12: false,
    }).format(now),
  );
  if (hour < 5) return "Good night";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export function formatLongDate(now: Date = new Date(), timezone = "UTC"): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(now);
}
