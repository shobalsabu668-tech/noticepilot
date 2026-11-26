import type { SourceRef, TextChunk } from "@/types";
import { fuzzyNormalise, normaliseWhitespace } from "@/lib/utils";

export interface VerificationResult {
  verified: boolean;
  score: number;
  matchedChunkId: string | null;
  page: number | null;
  section: string | null;
}

const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "of", "to", "in", "on", "for", "with",
  "is", "are", "was", "be", "by", "at", "as", "it", "this", "that",
  "will", "shall", "must", "should", "have", "has", "from", "their",
  "they", "you", "your", "students", "student", "all", "any", "not",
]);

function significantTokens(text: string): string[] {
  return fuzzyNormalise(text)
    .split(" ")
    .filter((t) => t.length >= 4 && !STOPWORDS.has(t));
}

/**
 * Verify a claimed quotation against extracted chunks using whitespace/punctuation
 * normalisation plus a token-overlap fallback for OCR inconsistencies.
 */
export function verifyQuote(
  quote: string,
  chunks: TextChunk[],
): VerificationResult {
  const empty: VerificationResult = {
    verified: false,
    score: 0,
    matchedChunkId: null,
    page: null,
    section: null,
  };
  if (!quote) return empty;

  const needle = fuzzyNormalise(quote);
  if (needle.length < 6) {
    return { ...empty, score: needle.length / 6 };
  }

  let best: VerificationResult = empty;

  for (const chunk of chunks) {
    const hay = fuzzyNormalise(chunk.text);
    let score = 0;

    if (hay.includes(needle)) {
      score = 1;
    } else {
      const qTokens = significantTokens(quote);
      if (qTokens.length === 0) continue;
      const matched = qTokens.filter((t) => hay.includes(t)).length;
      score = matched / qTokens.length;
    }

    if (score > best.score) {
      best = {
        verified: score >= 0.85,
        score,
        matchedChunkId: chunk.id,
        page: chunk.page,
        section: chunk.section,
      };
    }
  }

  // A single very short quote can trivially match common words; require substance.
  if (best.score === 1 && needle.length < 12) {
    best.verified = significantTokens(quote).length >= 2;
  }

  return best;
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
  if (verified && result.section && !section) {
    section = result.section;
  }

  return { ...ref, page, section, quote: normaliseWhitespace(ref.quote), verified };
}
