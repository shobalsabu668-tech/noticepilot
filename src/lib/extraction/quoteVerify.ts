import type { SourceRef, TextChunk } from "@/types";
import { fuzzyNormalise, normaliseWhitespace } from "@/lib/utils";

/**
 * Checks that a quotation really appears in the extracted text.
 *
 * A quote is verified when its words appear in the same order in one compact
 * stretch of a chunk. Matching is done word by word after normalising case,
 * punctuation and whitespace, and longer words may differ by one letter so OCR
 * noise ("Novernber") still matches. Some words must match exactly, because
 * changing them changes the meaning while keeping almost every other word:
 *
 *  - numbers (days, years, amounts, room numbers),
 *  - month names,
 *  - negations ("not", "no", "never", "without", "don't"…). A quote that adds a
 *    negation, or drops one that the source has inside or just before the
 *    quoted stretch, is rejected.
 *
 * So "submit by 18 November" does not verify against "submit by 15 November",
 * and "a late fee will be charged" does not verify against "no late fee will be
 * charged".
 */

export interface VerificationResult {
  verified: boolean;
  /** 0–1: share of the quote's words found in order in the best stretch. */
  score: number;
  matchedChunkId: string | null;
  page: number | null;
  section: string | null;
  /** Why a close match was still rejected, when it was. */
  reason?: string | null;
}

/** Minimum share of the quote's words that must be found in order. */
export const VERIFIED_THRESHOLD = 0.85;

const MONTHS = new Set([
  "january", "february", "march", "april", "may", "june", "july", "august",
  "september", "october", "november", "december",
  "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
]);

const NEGATIONS = new Set([
  "not", "no", "never", "non", "without", "cannot", "nor", "neither", "none",
  "nothing", "nobody", "nowhere", "unless", "except",
]);

/** "don't" is normalised to "don t": the "t" after a word ending in "n" is a negation. */
const NT_STEMS = new Set([
  "don", "won", "can", "isn", "aren", "wasn", "weren", "doesn", "didn", "hasn",
  "haven", "hadn", "shouldn", "wouldn", "couldn", "mustn", "needn", "ain", "shan",
]);

const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "of", "to", "in", "on", "for", "with",
  "is", "are", "was", "be", "by", "at", "as", "it", "this", "that",
  "will", "shall", "must", "should", "have", "has", "from", "their",
  "they", "you", "your", "students", "student", "all", "any",
]);

/**
 * Canonical form of a word: ordinal suffixes and leading zeros removed from
 * numbers ("05th" → "5"), and month names shortened ("September", "Sept" → "sep").
 */
function canon(token: string): string {
  const ordinal = /^(\d+)(?:st|nd|rd|th)$/.exec(token);
  const digits = ordinal ? ordinal[1]! : token;
  if (/^\d+$/.test(digits)) return String(Number(digits));
  if (MONTHS.has(token)) return token.slice(0, 3);
  return token;
}

export function quoteTokens(text: string): string[] {
  return fuzzyNormalise(text).split(" ").filter(Boolean).map(canon);
}

function isNumberish(token: string): boolean {
  return /\d/.test(token);
}

/** Words that must match exactly: numbers and month names. */
function isCritical(token: string): boolean {
  return isNumberish(token) || MONTHS.has(token);
}

function isNegationAt(tokens: string[], i: number): boolean {
  const t = tokens[i]!;
  if (NEGATIONS.has(t)) return true;
  return t === "t" && i > 0 && NT_STEMS.has(tokens[i - 1]!);
}

function countNegations(tokens: string[], from = 0, to = tokens.length): number {
  let n = 0;
  for (let i = from; i < to; i++) if (isNegationAt(tokens, i)) n++;
  return n;
}

/** True when `a` and `b` differ by at most `max` single-letter edits. */
function withinEdits(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return false;
    prev = cur;
  }
  return prev[b.length]! <= max;
}

/** Word equality with OCR tolerance for longer ordinary words. */
function tokenEq(a: string, b: string): boolean {
  if (a === b) return true;
  if (isCritical(a) || isCritical(b)) return false;
  if (NEGATIONS.has(a) || NEGATIONS.has(b)) return false;
  const shorter = Math.min(a.length, b.length);
  if (shorter < 5) return false;
  return withinEdits(a, b, shorter >= 9 ? 2 : 1);
}

interface ChunkIndex {
  tokens: string[];
  set: Set<string>;
  /** Tokens joined with single spaces and padded, for whole-word substring search. */
  padded: string;
}

const chunkCache = new WeakMap<TextChunk, ChunkIndex>();

function indexChunk(chunk: TextChunk): ChunkIndex {
  let idx = chunkCache.get(chunk);
  if (!idx || idx.tokens.length === 0) {
    const tokens = quoteTokens(chunk.text);
    idx = { tokens, set: new Set(tokens), padded: ` ${tokens.join(" ")} ` };
    chunkCache.set(chunk, idx);
  }
  return idx;
}

/** Token index of the match that starts at character offset `charPos` of `padded`. */
function tokenIndexAt(padded: string, charPos: number): number {
  let count = 0;
  for (let i = 1; i < charPos; i++) if (padded[i] === " ") count++;
  return count;
}

interface Span {
  score: number;
  first: number;
  last: number;
}

/**
 * Longest in-order match of `q` inside `h[from, to)`, as a share of `q`,
 * plus the first and last matched positions in `h`.
 */
function alignWindow(q: string[], h: string[], from: number, to: number): Span {
  const m = q.length;
  const w = to - from;
  // dp[i][j]: best match count of q[0..i) within h[from..from+j); track the
  // earliest start for the best count so the span stays as tight as possible.
  const count: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(w + 1).fill(0));
  const start: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(w + 1).fill(-1));
  const end: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(w + 1).fill(-1));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= w; j++) {
      let best = count[i - 1]![j]!;
      let s = start[i - 1]![j]!;
      let e = end[i - 1]![j]!;
      if (count[i]![j - 1]! > best) {
        best = count[i]![j - 1]!;
        s = start[i]![j - 1]!;
        e = end[i]![j - 1]!;
      }
      if (tokenEq(q[i - 1]!, h[from + j - 1]!)) {
        const c = count[i - 1]![j - 1]! + 1;
        const cs = start[i - 1]![j - 1]! < 0 ? from + j - 1 : start[i - 1]![j - 1]!;
        if (c > best || (c === best && cs > s)) {
          best = c;
          s = cs;
          e = from + j - 1;
        }
      }
      count[i]![j] = best;
      start[i]![j] = s;
      end[i]![j] = e;
    }
  }
  return { score: count[m]![w]! / m, first: start[m]![w]!, last: end[m]![w]! };
}

/** Best fuzzy stretch for `q` in one chunk, anchored on the quote's rarest words. */
function bestFuzzySpan(q: string[], idx: ChunkIndex): Span | null {
  const h = idx.tokens;
  const m = q.length;
  const slack = Math.max(2, Math.ceil(m * 0.25));

  // Anchor on up to three distinctive quote words that occur in the chunk.
  const anchors = q
    .map((t, k) => ({ t, k }))
    .filter(({ t }) => (t.length >= 4 || isCritical(t)) && !STOPWORDS.has(t))
    .map((a) => ({ ...a, hits: h.reduce<number[]>((acc, x, p) => (tokenEq(a.t, x) ? (acc.push(p), acc) : acc), []) }))
    .filter((a) => a.hits.length > 0)
    .sort((a, b) => a.hits.length - b.hits.length)
    .slice(0, 3);

  let best: Span | null = null;
  const tried = new Set<number>();
  for (const a of anchors) {
    for (const p of a.hits.slice(0, 25)) {
      const from = Math.max(0, p - a.k - slack);
      if (tried.has(from)) continue;
      tried.add(from);
      const to = Math.min(h.length, p - a.k + m + slack);
      if (to <= from) continue;
      const span = alignWindow(q, h, from, to);
      if (span.first < 0) continue;
      if (!best || span.score > best.score || (span.score === best.score && span.last - span.first < best.last - best.first)) {
        best = span;
      }
    }
  }
  return best;
}

/** Reasons a well-aligned stretch still does not support the quote. */
function guardFailure(q: string[], h: string[], first: number, last: number): string | null {
  const span = h.slice(first, last + 1);

  if (span.length > Math.ceil(q.length * 1.5) + 1) {
    return "The quoted words are spread across the text rather than written together.";
  }

  const spanCritical = new Map<string, number>();
  for (const t of span) if (isCritical(t)) spanCritical.set(t, (spanCritical.get(t) ?? 0) + 1);
  for (const t of q) {
    if (!isCritical(t)) continue;
    const left = spanCritical.get(t) ?? 0;
    if (left === 0) {
      return isNumberish(t)
        ? `The number "${t}" in the quote doesn't match the document.`
        : `The month "${t}" in the quote doesn't match the document.`;
    }
    spanCritical.set(t, left - 1);
  }

  const quoteNeg = countNegations(q);
  const spanNeg = countNegations(h, first, last + 1);
  if (quoteNeg !== spanNeg) {
    return quoteNeg > spanNeg
      ? "The quote says \"not\" (or similar) where the document doesn't."
      : "The quote leaves out a \"not\" (or similar) that the document has.";
  }
  if (quoteNeg === 0 && precededByNegation(h, first)) {
    return "The quote leaves out a \"not\" (or similar) just before it in the document.";
  }
  return null;
}

/** True when one of the two words before position `first` is a negation ("is not | required…"). */
function precededByNegation(h: string[], first: number): boolean {
  for (let i = Math.max(0, first - 2); i < first; i++) {
    if (isNegationAt(h, i)) return true;
  }
  return false;
}

/**
 * Verify a claimed quotation against extracted chunks. Never throws.
 */
export function verifyQuote(quote: string, chunks: TextChunk[]): VerificationResult {
  const empty: VerificationResult = {
    verified: false,
    score: 0,
    matchedChunkId: null,
    page: null,
    section: null,
    reason: null,
  };
  if (!quote) return empty;

  const q = quoteTokens(quote);
  const needle = q.join(" ");
  if (needle.length < 6 || q.length === 0) {
    return { ...empty, score: needle.length / 6, reason: "The quote is too short to check." };
  }

  const ordered = [...chunks].sort((a, b) => a.order - b.order);
  const significant = q.filter((t) => (t.length >= 4 || isCritical(t)) && !STOPWORDS.has(t));

  // 1. Exact whole-word match in one chunk.
  const quoteHasNegation = countNegations(q) > 0;
  let negatedExact: VerificationResult | null = null;
  for (const chunk of ordered) {
    const idx = indexChunk(chunk);
    const base = {
      score: 1,
      matchedChunkId: chunk.id,
      page: chunk.page,
      section: chunk.section,
    };
    for (let at = idx.padded.indexOf(` ${needle} `); at >= 0; at = idx.padded.indexOf(` ${needle} `, at + 1)) {
      const first = tokenIndexAt(idx.padded, at + 1);
      if (!quoteHasNegation && precededByNegation(idx.tokens, first)) {
        negatedExact ??= {
          ...base,
          score: 0.6,
          verified: false,
          reason: "The quote leaves out a \"not\" (or similar) just before it in the document.",
        };
        continue;
      }
      // A very short quote can match common words by chance; require substance.
      const verified = needle.length >= 12 || significant.length >= 2;
      return { ...base, verified, reason: verified ? null : "The quote is too short to check." };
    }
  }
  if (negatedExact) return negatedExact;
  if (significant.length === 0) {
    return { ...empty, reason: "The quote doesn't match the document." };
  }

  // 2. In-order fuzzy match for OCR noise and small wording differences.
  let best: (VerificationResult & { first: number; last: number; chunk: TextChunk }) | null = null;
  for (const chunk of ordered) {
    const idx = indexChunk(chunk);
    // Cheap filter: skip chunks that share too few of the quote's words.
    const present = significant.filter((t) => idx.set.has(t)).length;
    if (present / significant.length < 0.5) continue;
    const span = bestFuzzySpan(q, idx);
    if (!span) continue;
    if (!best || span.score > best.score) {
      best = {
        verified: false,
        score: span.score,
        matchedChunkId: chunk.id,
        page: chunk.page,
        section: chunk.section,
        first: span.first,
        last: span.last,
        chunk,
      };
    }
  }
  if (!best) return empty;

  const { first, last, chunk, ...result } = best;
  if (result.score < VERIFIED_THRESHOLD) {
    return { ...result, verified: false, reason: "The quote doesn't match the document closely enough." };
  }
  const failure = guardFailure(q, indexChunk(chunk).tokens, first, last);
  if (failure) {
    return { ...result, verified: false, score: Math.min(result.score, 0.6), reason: failure };
  }
  return { ...result, verified: true, reason: null };
}

/**
 * Verify a full source reference and, when the quote matches a different page
 * than claimed, correct the page to the matched chunk. Returns an updated ref
 * with a `verified` flag and (for page-less formats) a resolved section.
 */
export function verifySourceRef(
  ref: SourceRef,
  chunks: TextChunk[],
  format: "pdf" | "docx" | "txt" | "image" | "unknown",
): SourceRef {
  const result = verifyQuote(ref.quote, chunks);
  const verified = result.verified;
  let page = ref.page;
  let section = ref.section;

  if (format !== "pdf") {
    // Non-paginated formats have no real page numbers.
    page = null;
  }

  if (verified && result.page !== null && page !== null && page !== result.page) {
    // The quote actually lives on a different page — correct it.
    page = result.page;
  }
  if (verified && result.page !== null && format === "pdf" && page === null) {
    page = result.page;
  }
  if (verified && result.section && !section) {
    section = result.section;
  }

  return { ...ref, page, section, quote: normaliseWhitespace(ref.quote), verified };
}
