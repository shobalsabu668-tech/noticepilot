import type { TextChunk } from "@/types";
import { isIsoDate } from "@/lib/dates";
import { fuzzyNormalise, normaliseWhitespace } from "@/lib/utils";

/**
 * Text utilities for NoticePilot's offline (rule-based) reader: sentence
 * segmentation that keeps a pointer back to the source chunk, plus date and
 * money detection. Everything here is deterministic and every segment is an
 * exact excerpt of the extracted text, so quotes built from it always verify.
 */

export type SegmentKind = "heading" | "field" | "bullet" | "sentence";

export interface Segment {
  index: number;
  /** Whitespace-normalised excerpt of the chunk text. */
  text: string;
  kind: SegmentKind;
  chunkIndex: number;
  page: number | null;
  /** Nearest preceding heading, used as a section label. */
  section: string | null;
  /** Paragraph the segment came from. */
  block: number;
  /** For list items: index of the segment that introduced the list. */
  listIntro: number | null;
  /** True when the segment starts its own line (not mid-paragraph). */
  lineStart: boolean;
}

const TABLE_ROW = /\S\s*\|\s*\S.*\|/;
const LEADING_DATE = /^(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}(?:st|nd|rd|th)?\s+[A-Z][a-z]{2})/;

const BULLET_RE = /^(?:[-•▪●◦*–·]|\(?(?:\d{1,2}|[a-hj-z]|[ivx]{1,4})[.)])\s+/i;
const INLINE_BULLET_RE = /\s[-•▪●◦]\s+(?=\S)/g;
const FIELD_RE = /^[A-Z][A-Za-z .\/&()'-]{1,38}:\s*\S/;
const MINOR_WORDS = new Set([
  "of", "and", "the", "for", "to", "in", "on", "a", "an", "at", "by", "with", "or", "&", "—", "–", "-", "vs",
]);
const ABBREVIATIONS = new Set([
  "rs", "no", "nos", "dr", "mr", "mrs", "ms", "prof", "st", "sr", "jr", "vs", "etc", "eg", "ie",
  "approx", "dept", "govt", "ltd", "inc", "sem", "vol", "fig", "sl", "ref", "tel", "mob", "viz",
  "cf", "est", "hrs", "yr", "yrs", "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept",
  "oct", "nov", "dec", "am", "pm", "ph", "co", "pvt", "univ", "asst", "assoc", "hon", "sec",
  "regd", "dt", "ext", "min", "max", "pg", "pp", "art", "cl", "sch",
]);

export function stripBullet(text: string): string {
  return text.replace(BULLET_RE, "").trim();
}

const FINITE_VERB = /\b(?:is|are|was|were|will|shall|must|should|can|may|has|have|be|been|being|would|could)\b/i;

export function looksLikeHeading(raw: string): boolean {
  const s = stripBullet(raw);
  if (s.length < 3 || s.length > 90) return false;
  if (/[.;,!?]$/.test(s)) return false;
  if (/^[a-z]/.test(s)) return false;
  if (/@|https?:|www\./i.test(s)) return false;
  if (/\d{5,}/.test(s.replace(/\s/g, ""))) return false;
  if (FIELD_RE.test(s) || TABLE_ROW.test(s) || /\|/.test(s) || LEADING_DATE.test(s)) return false;
  const words = s.split(/\s+/);
  if (words.length > 12) return false;
  if (s === s.toUpperCase() && /[A-Z]{2}/.test(s)) return true;
  // Sentence-case headings: "Academic integrity", "Documents required:".
  if (words.length <= 4 && s.length <= 45 && /^[A-Z]/.test(s) && !FINITE_VERB.test(s) && !/\d/.test(s)) return true;
  const capped = words.filter(
    (w) => /^[A-Z0-9(“"'&—–-]/.test(w) || MINOR_WORDS.has(w.toLowerCase()),
  ).length;
  return capped / words.length >= 0.75;
}

/** A short noun phrase that can be a list item ("Two passport size photographs"). */
function looksLikeListItem(text: string): boolean {
  const words = text.split(/\s+/).length;
  return words <= 14 && text.length <= 110 && !FINITE_VERB.test(text) && !/:\s*$/.test(text);
}

/** Split a logical line into sentences, avoiding common abbreviations. */
export function splitSentences(line: string): string[] {
  const out: string[] = [];
  const re = /([.!?])(["”’')\]]*)\s+(?=["“‘(\[]?[A-Z0-9₹$£€])/g;
  let start = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    const before = line.slice(start, m.index);
    const lastRaw = /([A-Za-z.]+)$/.exec(before)?.[1] ?? "";
    const last = lastRaw.replace(/\./g, "").toLowerCase();
    if (m[1] === ".") {
      if (ABBREVIATIONS.has(last)) continue;
      if (/^[A-Z]$/.test(lastRaw)) continue; // initials: "A. Kumar"
      if (/^\s*(?:\d{1,2}|[a-z]|[ivx]{1,4})$/i.test(before)) continue; // "1." enumerator
    }
    const end = m.index + 1 + (m[2]?.length ?? 0);
    out.push(line.slice(start, end).trim());
    start = m.index + m[0].length;
  }
  out.push(line.slice(start).trim());
  const result: string[] = [];
  for (const s of out) {
    if (!s) continue;
    if (s.length > 450) result.push(...s.split(/;\s+/).map((x) => x.trim()).filter(Boolean));
    else result.push(s);
  }
  return result;
}

/** Merge physical lines of a paragraph into logical lines (wrapped prose rejoined). */
function logicalLines(paragraph: string): string[] {
  const lines = paragraph
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean);
  const out: string[] = [];
  let current = "";
  let prev = "";
  for (const line of lines) {
    if (!current) {
      current = line;
    } else {
      const startsNew =
        BULLET_RE.test(line) ||
        /[.!?:;]["”')]?$/.test(prev) ||
        looksLikeHeading(prev) ||
        FIELD_RE.test(line) ||
        TABLE_ROW.test(line) ||
        TABLE_ROW.test(prev) ||
        LEADING_DATE.test(line) ||
        (prev.length < 55 && !/[,(&/-]$/.test(prev) && /^[A-Z0-9"“(₹$]/.test(line));
      if (startsNew) {
        out.push(current);
        current = line;
      } else {
        current = `${current} ${line}`;
      }
    }
    prev = line;
  }
  if (current) out.push(current);
  return out;
}

function isNoise(text: string): boolean {
  if (text.length < 3) return true;
  if (!/[A-Za-z]{2}/.test(text)) return true;
  if (/^page\s+\d+(\s+of\s+\d+)?$/i.test(text)) return true;
  return false;
}

/** Break extracted chunks into sentence-level segments with source pointers. */
export function segmentChunks(chunks: TextChunk[]): Segment[] {
  const segments: Segment[] = [];
  let section: string | null = null;
  let block = 0;

  // Open list: the segment ending in ":" whose following lines are its items.
  // When a list was introduced by a heading ("Documents required:"), the
  // heading only labels the list, so the earlier section resumes after it.
  type OpenList = { intro: number; block: number; sameBlock: boolean | null; resume: string | null | undefined };
  const state: { list: OpenList | null } = { list: null };
  const closeList = () => {
    if (state.list && state.list.resume !== undefined) section = state.list.resume;
    state.list = null;
  };

  const ordered = [...chunks].sort((a, b) => a.order - b.order);
  ordered.forEach((chunk, chunkIndex) => {
    if (chunk.section) section = chunk.section;
    const paragraphs = chunk.text.replace(/\r\n?/g, "\n").split(/\n[ \t]*\n+/);
    for (const paragraph of paragraphs) {
      block++;
      // A list written inside one paragraph ends at the blank line after it;
      // a list of one-paragraph items (DOCX style) carries on.
      if (state.list?.sameBlock === true) closeList();
      for (const line of logicalLines(paragraph)) {
        let first = true;
        let previousSection: string | null = section;
        const push = (text: string, kind: SegmentKind, listIntro: number | null = null) => {
          const clean = normaliseWhitespace(text);
          if (isNoise(clean)) return;
          segments.push({
            index: segments.length,
            text: clean,
            kind,
            chunkIndex,
            page: chunk.page,
            section,
            block,
            listIntro,
            lineStart: first || kind === "bullet",
          });
          first = false;
          if (kind !== "bullet" && /:\s*$/.test(clean)) {
            state.list = {
              intro: segments.length - 1,
              block,
              sameBlock: null,
              resume: kind === "heading" ? previousSection : undefined,
            };
          }
        };

        const bulleted = BULLET_RE.test(line);
        const body = bulleted ? stripBullet(line) : line;

        const open = state.list;
        if (open && (bulleted || looksLikeListItem(body))) {
          if (open.sameBlock === null) open.sameBlock = open.block === block;
          push(body, "bullet", open.intro);
          continue;
        }
        closeList();

        previousSection = section;
        if (looksLikeHeading(line)) {
          section = normaliseWhitespace(body).replace(/:\s*$/, "");
          push(body, "heading");
          continue;
        }
        if (FIELD_RE.test(body) && body.length <= 120 && !/[.!?]\s+\S/.test(body)) {
          push(body, "field");
          continue;
        }

        // Inline list markers left behind when line breaks were collapsed.
        const inline = body.split(INLINE_BULLET_RE);
        const hasInlineList =
          inline.length >= 3 || (inline.length === 2 && /:\s*$/.test(inline[0] ?? ""));
        if (hasInlineList) {
          let intro: number | null = null;
          inline.forEach((part, i) => {
            if (i === 0) {
              splitSentences(part).forEach((s) => push(s, bulleted ? "bullet" : "sentence"));
              intro = /:\s*$/.test(part) ? segments.length - 1 : null;
            } else {
              push(part, "bullet", intro);
            }
          });
          state.list = null;
          continue;
        }

        for (const sentence of splitSentences(body)) {
          push(sentence, bulleted ? "bullet" : "sentence");
        }
      }
    }
  });
  return segments;
}

/** Cache of fuzzy-normalised chunk text, for checking quotes cheaply. */
export function normalisedChunks(chunks: TextChunk[]): string[] {
  return [...chunks].sort((a, b) => a.order - b.order).map((c) => fuzzyNormalise(c.text));
}

/** A contiguous window of `text` around [start, end) no longer than `max` characters. */
export function quoteWindow(text: string, max = 240, start = 0, end = text.length): string {
  if (text.length <= max) return text;
  const centre = Math.floor((start + end) / 2);
  let from = Math.max(0, centre - Math.floor(max / 2));
  let to = Math.min(text.length, from + max);
  from = Math.max(0, to - max);
  if (from > 0) {
    const space = text.indexOf(" ", from);
    if (space > 0 && space < start) from = space + 1;
  }
  if (to < text.length) {
    const space = text.lastIndexOf(" ", to);
    if (space > end) to = space;
  }
  return text.slice(from, to).trim();
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

const MONTH_NUM: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};
const MONTH_ALT =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const M = `(${MONTH_ALT})(?![a-z])\\.?`;
const D = `(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)`;
const Y = `(\\d{4})(?!\\d)`;
const RANGE_SEP = `\\s*(?:-|–|—|to|till|until|through|thru)\\s*`;

const RANGE_DMY = new RegExp(`\\b${D}(?:\\s+(?:of\\s+)?${M})?(?:,?\\s+${Y})?${RANGE_SEP}${D}\\s+(?:of\\s+)?${M},?\\s+${Y}`, "gi");
const RANGE_MDY = new RegExp(`\\b${M}\\s+${D}(?:,?\\s+${Y})?${RANGE_SEP}(?:${M}\\s+)?${D},?\\s+${Y}`, "gi");
const SINGLE_DMY = new RegExp(`\\b${D}\\s+(?:of\\s+)?${M}(?:,?\\s+${Y})?`, "gi");
const SINGLE_MDY = new RegExp(`\\b${M}\\s+${D}(?:,?\\s+${Y})?`, "gi");
const NUMERIC = /\b(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})(?![\d/.-]*\d)/g;
const ISO = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
const RELATIVE =
  /\b(?:within\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|thirty)\s+(?:working\s+|business\s+|calendar\s+)?(?:days?|weeks?|months?|hours?)(?:\s+(?:of|after|from)\s+[^,.;]{3,60})?|by\s+the\s+end\s+of\s+(?:the\s+|this\s+)?(?:week|month|semester|term|day|session)|to\s+be\s+(?:announced|notified|intimated|confirmed)(?:\s+later)?|will\s+be\s+(?:announced|notified|intimated|communicated)\s+(?:later|soon|separately|shortly)|\bTBA\b|\bTBD\b)/gi;

const DEADLINE_PREP =
  /(?:on\s+or\s+before|no\s+later\s+than|not\s+later\s+than|latest\s+by|on\s+or\s+after|before|after|by|until|till|from|on|w\.?e\.?f\.?|effective)\s*$/i;

export interface DateHit {
  start: number;
  end: number;
  /** Matched text, including a leading "before"/"by"/"from" when present. */
  expression: string;
  iso: string | null;
  role: "single" | "start" | "end";
  /** Explicit year written in the text (null when the year was inferred or absent). */
  explicitYear: number | null;
  yearInferred: boolean;
  numericAmbiguous: boolean;
  relative: boolean;
  /** Preposition directly before the date ("before", "by", "on or before"…). */
  preposition: string | null;
  reason: string | null;
}

export interface DateContext {
  /** Year used when a date omits it (from the rest of the document). */
  docYear: number | null;
  /** Issue date, used to roll an inferred year forward (Dec notice → Jan date). */
  issueIso: string | null;
  /** Read ambiguous numeric dates as day/month (true) or month/day (false). */
  dayFirst: boolean;
}

function monthNumber(token: string | undefined): number | null {
  if (!token) return null;
  return MONTH_NUM[token.slice(0, 3).toLowerCase()] ?? null;
}

function toIso(y: number, m: number, d: number): string | null {
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isIsoDate(iso) ? iso : null;
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function describeIso(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTH_NAMES[(m ?? 1) - 1]} ${y}`;
}

export function shortIso(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${(MONTH_NAMES[(m ?? 1) - 1] ?? "").slice(0, 3)} ${y}`;
}

function resolveYear(
  m: number,
  d: number,
  year: number | null,
  ctx: DateContext,
): { iso: string | null; inferred: boolean; reason: string | null } {
  if (year !== null) {
    const iso = toIso(year, m, d);
    return { iso, inferred: false, reason: iso ? null : "Not a real calendar date." };
  }
  if (ctx.docYear === null) {
    return {
      iso: null,
      inferred: false,
      reason: "A day and month are given but no year, so the date is ambiguous.",
    };
  }
  let y = ctx.docYear;
  let iso = toIso(y, m, d);
  if (iso && ctx.issueIso) {
    const gap = (Date.parse(ctx.issueIso) - Date.parse(iso)) / 86_400_000;
    if (gap > 60) {
      y += 1;
      iso = toIso(y, m, d);
    }
  }
  return {
    iso,
    inferred: true,
    reason: iso
      ? `The year isn't written; ${y} is assumed from the rest of the document.`
      : "Not a real calendar date.",
  };
}

/** Find every date expression in a piece of text. */
export function findDates(text: string, ctx: DateContext): DateHit[] {
  const hits: DateHit[] = [];
  const taken: [number, number][] = [];
  const free = (s: number, e: number) => taken.every(([a, b]) => e <= a || s >= b);

  const add = (start: number, end: number, base: Omit<DateHit, "start" | "end" | "expression" | "preposition">) => {
    const lookBehind = text.slice(Math.max(0, start - 24), start);
    const prep = DEADLINE_PREP.exec(lookBehind);
    const preposition = prep ? prep[0].trim().toLowerCase() : null;
    const exprStart = prep ? start - prep[0].length : start;
    hits.push({
      ...base,
      start,
      end,
      preposition,
      expression: normaliseWhitespace(text.slice(Math.max(0, exprStart), end)),
    });
  };

  const run = (re: RegExp, handler: (m: RegExpExecArray) => void) => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const s = m.index;
      const e = s + m[0].length;
      if (!free(s, e)) continue;
      handler(m);
    }
  };

  const range = (
    m: RegExpExecArray,
    d1: number, m1: number | null, y1: number | null,
    d2: number, m2: number, y2: number,
  ) => {
    const s = m.index;
    const e = s + m[0].length;
    const startMonth = m1 ?? m2;
    const startYear = y1 ?? (startMonth > m2 ? y2 - 1 : y2);
    const a = toIso(startYear, startMonth, d1);
    const b = toIso(y2, m2, d2);
    if (!a || !b || a > b) return;
    taken.push([s, e]);
    const common = {
      yearInferred: false, numericAmbiguous: false, relative: false, reason: null,
    };
    add(s, e, { ...common, iso: a, role: "start", explicitYear: y1 ?? y2 });
    add(s, e, { ...common, iso: b, role: "end", explicitYear: y2 });
  };

  run(RANGE_DMY, (m) => {
    const m2 = monthNumber(m[5]);
    if (!m2) return;
    range(m, Number(m[1]), monthNumber(m[2]), m[3] ? Number(m[3]) : null, Number(m[4]), m2, Number(m[6]));
  });
  run(RANGE_MDY, (m) => {
    const m1 = monthNumber(m[1]);
    if (!m1) return;
    const m2 = monthNumber(m[4]) ?? m1;
    range(m, Number(m[2]), m1, m[3] ? Number(m[3]) : null, Number(m[5]), m2, Number(m[6]));
  });

  const single = (m: RegExpExecArray, day: number, month: number | null, yearText: string | undefined) => {
    if (!month || day < 1 || day > 31) return;
    const s = m.index;
    const e = s + m[0].length;
    const year = yearText ? Number(yearText) : null;
    const r = resolveYear(month, day, year, ctx);
    if (year !== null && !r.iso) return;
    taken.push([s, e]);
    add(s, e, {
      iso: r.iso,
      role: "single",
      explicitYear: year,
      yearInferred: r.inferred,
      numericAmbiguous: false,
      relative: false,
      reason: r.reason,
    });
  };

  run(SINGLE_DMY, (m) => single(m, Number(m[1]), monthNumber(m[2]), m[3]));
  run(SINGLE_MDY, (m) => {
    // "students may 1 day…": lower-case "may" without a year is the verb, not the month.
    if (m[1] === "may" && !m[3]) return;
    single(m, Number(m[2]), monthNumber(m[1]), m[3]);
  });

  run(ISO, (m) => {
    const iso = toIso(Number(m[1]), Number(m[2]), Number(m[3]));
    if (!iso) return;
    taken.push([m.index, m.index + m[0].length]);
    add(m.index, m.index + m[0].length, {
      iso, role: "single", explicitYear: Number(m[1]), yearInferred: false,
      numericAmbiguous: false, relative: false, reason: null,
    });
  });

  run(NUMERIC, (m) => {
    const a = Number(m[1]);
    const b = Number(m[3]);
    let y = Number(m[4]);
    if ((m[4] ?? "").length === 2) y += 2000;
    let day: number;
    let month: number;
    let ambiguous = false;
    if (a > 12 && b <= 12) {
      day = a; month = b;
    } else if (b > 12 && a <= 12) {
      day = b; month = a;
    } else if (a <= 12 && b <= 12) {
      ambiguous = a !== b;
      day = ctx.dayFirst ? a : b;
      month = ctx.dayFirst ? b : a;
    } else {
      return;
    }
    const iso = toIso(y, month, day);
    if (!iso) return;
    taken.push([m.index, m.index + m[0].length]);
    add(m.index, m.index + m[0].length, {
      iso,
      role: "single",
      explicitYear: y,
      yearInferred: false,
      numericAmbiguous: ambiguous,
      relative: false,
      reason: ambiguous
        ? `Written as "${m[0]}" and read as ${describeIso(iso)} (${ctx.dayFirst ? "day" : "month"} first). Check the order the issuer uses.`
        : null,
    });
  });

  run(RELATIVE, (m) => {
    taken.push([m.index, m.index + m[0].length]);
    add(m.index, m.index + m[0].length, {
      iso: null,
      role: "single",
      explicitYear: null,
      yearInferred: false,
      numericAmbiguous: false,
      relative: true,
      reason: "The timing is relative or not yet announced, so no calendar date can be derived.",
    });
  });

  return hits.sort((x, y) => x.start - y.start || (x.role === "end" ? 1 : -1));
}

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------

export interface MoneyHit {
  start: number;
  end: number;
  raw: string;
  symbol: string;
  amount: string;
}

const MONEY =
  /(?:(₹|rs\.?|inr|usd|us\$|\$|£|€|eur|gbp)\s?(\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d{1,2})?(?:\s?\/-)?|(\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d{1,2})?\s?(rupees|inr|dollars|usd|euros?|pounds|gbp)\b)/gi;

function currencySymbol(token: string): string {
  const t = token.toLowerCase().replace(/\.$/, "");
  if (["₹", "rs", "inr", "rupees"].includes(t)) return "₹";
  if (["$", "usd", "us$", "dollars"].includes(t)) return "$";
  if (["£", "gbp", "pounds"].includes(t)) return "£";
  if (["€", "eur", "euro", "euros"].includes(t)) return "€";
  return token;
}

export function findMoney(text: string): MoneyHit[] {
  const out: MoneyHit[] = [];
  MONEY.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = MONEY.exec(text))) {
    const symbol = currencySymbol(m[1] ?? m[4] ?? "");
    const amount = (m[2] ?? m[3] ?? "").trim();
    if (!amount || Number(amount.replace(/,/g, "")) === 0) continue;
    out.push({ start: m.index, end: m.index + m[0].length, raw: m[0].trim(), symbol, amount });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Phrase helpers
// ---------------------------------------------------------------------------

const LEADING_FILLER =
  /^(?:the|their|your|his|her|his or her|his\/her|its|our|all|a|an|this|these|those|any|each|every|such|said|concerned|respective)\s+/i;
const TRAILING_FILLER =
  /\s+(?:the|a|an|and|or|of|to|for|in|on|at|by|with|from|as|is|are|be|will|shall|must|that|which|who|their|your)$/i;

/** Tidy a noun/verb phrase for use in a title: drop fillers, cap the length. */
export function cleanPhrase(raw: string, maxWords = 8): string {
  let s = normaliseWhitespace(raw).replace(/^[,;:.\-–—\s]+|[,;:.\-–—\s]+$/g, "");
  let prev = "";
  while (prev !== s) {
    prev = s;
    s = s.replace(LEADING_FILLER, "").replace(TRAILING_FILLER, "").trim();
  }
  const words = s.split(/\s+/).filter(Boolean);
  if (words.length > maxWords) {
    let cut = maxWords;
    for (let i = maxWords - 1; i >= 2; i--) {
      if (/^(?:through|via|using|at|with|along|in|on|from|for|to|of|by|and|or|as)$/i.test(words[i]!)) {
        cut = i;
        break;
      }
    }
    s = words.slice(0, cut).join(" ");
    prev = "";
    while (prev !== s) {
      prev = s;
      s = s.replace(TRAILING_FILLER, "").trim();
    }
  }
  // Balance a dangling "(".
  const open = (s.match(/\(/g) ?? []).length;
  const close = (s.match(/\)/g) ?? []).length;
  if (open > close) s = s.replace(/\s*\([^)]*$/, "");
  return s.replace(/[,;:\s]+$/, "");
}

export function capitalise(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

const STOP = new Set([
  "a", "an", "the", "and", "or", "of", "to", "in", "on", "for", "with", "is", "are", "was", "be",
  "by", "at", "as", "it", "this", "that", "will", "shall", "must", "should", "have", "has", "from",
  "their", "they", "you", "your", "all", "any", "not", "can", "may", "what", "when", "where",
  "which", "who", "how", "do", "does", "did", "i", "me", "my", "we", "our", "there", "here",
  "about", "if", "so", "than", "then", "also", "into", "its", "per",
]);

export function significantTokens(text: string): string[] {
  return fuzzyNormalise(text)
    .split(" ")
    .filter((t) => t.length >= 3 && !STOP.has(t))
    .map(stem);
}

const STEM_ALIASES: Record<string, string> = {
  exam: "exami", exams: "exami", test: "exami", tests: "exami",
  pay: "payme", paid: "payme", pays: "payme",
  fees: "fee", fine: "penal", fines: "penal",
  due: "deadl", last: "deadl",
  docs: "docum", doc: "docum",
  ids: "ident", id: "ident",
};

/** Crude stemmer so "submission"/"submit" and "registration"/"register" meet. */
export function stem(token: string): string {
  const alias = STEM_ALIASES[token];
  if (alias) return alias;
  return token.length > 5 ? token.slice(0, 5) : token;
}

export function tokenOverlap(a: string, b: string): number {
  const ta = new Set(significantTokens(a));
  const tb = new Set(significantTokens(b));
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / Math.min(ta.size, tb.size);
}
