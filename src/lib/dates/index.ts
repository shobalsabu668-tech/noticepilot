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

export interface NormalisedDate {
  iso: string | null;
  confidence: Confidence;
  reason: string | null;
  /**
   * True when a date was derived but should still be confirmed, e.g. a numeric
   * date such as 03/04/2026 read in the user's preferred day/month order.
   */
  needsConfirmation: boolean;
}

const MONTH_INDEX: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};
/** A whole month word: "Nov", "Nov.", "November", "Sept" — never "marks" or "decide". */
const MONTH_WORD =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?![a-z])\\.?";
const DAY = "(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)";
const DMY_RE = new RegExp(`\\b${DAY}\\s+(?:of\\s+)?${MONTH_WORD},?\\s+(\\d{4})(?!\\d)`, "i");
const MDY_RE = new RegExp(`\\b${MONTH_WORD}\\s+${DAY},?\\s+(\\d{4})(?!\\d)`, "i");
const DM_RE = new RegExp(`\\b${DAY}\\s+(?:of\\s+)?${MONTH_WORD}`, "i");
const MD_RE = new RegExp(`\\b${MONTH_WORD}\\s+${DAY}`, "i");
const NUMERIC_RE = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?![\d/.-]*\d)/;
const YMD_RE = /\b(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?!\d)/;

function monthIndex(word: string): number | null {
  return MONTH_INDEX[word.slice(0, 3).toLowerCase()] ?? null;
}

function calendarIso(year: number, month: number, day: number): string | null {
  const iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return isIsoDate(iso) ? iso : null;
}

const NOT_A_DAY: NormalisedDate = {
  iso: null,
  confidence: "low",
  reason: "Resulting date is not a real calendar day.",
  needsConfirmation: true,
};

/**
 * Normalise a human date expression to YYYY-MM-DD. Returns `iso: null` when
 * the expression is ambiguous or impossible. Purely deterministic: it never
 * guesses a year that is not written.
 *
 * Numeric dates such as 03/04/2026 are read in the user's preferred order
 * (`dayFirst`, default true) and flagged `needsConfirmation` when both orders
 * would give a real date.
 */
export function normaliseDateExpression(
  raw: string,
  opts: { dayFirst?: boolean } = {},
): NormalisedDate {
  const text = raw.trim();
  if (!text) {
    return { iso: null, confidence: "low", reason: "Empty date expression.", needsConfirmation: true };
  }
  const dayFirst = opts.dayFirst ?? true;

  // Already ISO: still has to be a real calendar day.
  const isoMatch = ISO_DATE_RE.exec(text);
  if (isoMatch) {
    return isIsoDate(text)
      ? { iso: text, confidence: "high", reason: null, needsConfirmation: false }
      : NOT_A_DAY;
  }

  // "28 November 2026", "28th of Nov. 2026", "November 28, 2026"
  const dmy = DMY_RE.exec(text);
  const mdy = MDY_RE.exec(text);
  const named = dmy && (!mdy || dmy.index <= mdy.index)
    ? { day: Number(dmy[1]), month: monthIndex(dmy[2]!), year: Number(dmy[3]) }
    : mdy
      ? { day: Number(mdy[2]), month: monthIndex(mdy[1]!), year: Number(mdy[3]) }
      : null;
  if (named) {
    if (!named.month) return NOT_A_DAY;
    const iso = calendarIso(named.year, named.month, named.day);
    return iso ? { iso, confidence: "high", reason: null, needsConfirmation: false } : NOT_A_DAY;
  }

  // "2026/11/28", "2026.11.28"
  const ymd = YMD_RE.exec(text);
  if (ymd) {
    const iso = calendarIso(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));
    return iso ? { iso, confidence: "high", reason: null, needsConfirmation: false } : NOT_A_DAY;
  }

  // "28/11/2026", "28-11-26", "11/28/2026"
  const numeric = NUMERIC_RE.exec(text);
  if (numeric) {
    const a = Number(numeric[1]);
    const b = Number(numeric[2]);
    let year = Number(numeric[3]);
    if (numeric[3]!.length === 2) year += 2000;
    let day: number;
    let month: number;
    let ambiguous = false;
    if (a > 12 && b <= 12) {
      day = a;
      month = b;
    } else if (b > 12 && a <= 12) {
      day = b;
      month = a;
    } else if (a <= 12 && b <= 12) {
      ambiguous = a !== b;
      day = dayFirst ? a : b;
      month = dayFirst ? b : a;
    } else {
      return { iso: null, confidence: "low", reason: "Invalid day or month value.", needsConfirmation: true };
    }
    const iso = calendarIso(year, month, day);
    if (!iso) return NOT_A_DAY;
    if (ambiguous) {
      return {
        iso,
        confidence: "low",
        reason: `"${numeric[0]}" could be read either way; it was read ${dayFirst ? "day first" : "month first"}, as in your settings. Check the order the issuer uses.`,
        needsConfirmation: true,
      };
    }
    return { iso, confidence: "high", reason: null, needsConfirmation: false };
  }

  // "15 November" / "November 15" (no year) -> ambiguous year.
  if (DM_RE.test(text) || MD_RE.test(text)) {
    return {
      iso: null,
      confidence: "medium",
      reason: "A day and month are given but no year, so the date is ambiguous.",
      needsConfirmation: true,
    };
  }

  // Numeric without year "15/11" is too ambiguous across locales -> refuse.
  if (/^\d{1,2}[/\-.]\d{1,2}$/.test(text)) {
    return {
      iso: null,
      confidence: "low",
      reason: "Day/month without a year is ambiguous.",
      needsConfirmation: true,
    };
  }

  // Relative phrases we can never resolve without a starting date.
  if (
    /within\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|thirty)\s+(?:working|business|calendar)?\s*(?:days?|weeks?|months?)/i.test(text) ||
    /by\s+the\s+end\s+of/i.test(text) ||
    /\bnext\s+(week|month|semester|term)\b/i.test(text) ||
    /\bsoon\b|\bshortly\b|\btba\b|\btbd\b|\bto be (announced|confirmed|notified)\b/i.test(text)
  ) {
    return {
      iso: null,
      confidence: "low",
      reason: "Relative or unspecified timing; no reliable calendar date can be derived.",
      needsConfirmation: true,
    };
  }

  return {
    iso: null,
    confidence: "low",
    reason: "Could not normalise this expression to an unambiguous date.",
    needsConfirmation: true,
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
