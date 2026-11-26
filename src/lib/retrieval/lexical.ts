import type { StoredDocument } from "@/types";
import { fuzzyNormalise } from "@/lib/utils";

export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  documentName: string;
  page: number | null;
  section: string | null;
  text: string;
  score: number;
}

function tokenize(text: string): string[] {
  return fuzzyNormalise(text)
    .split(" ")
    .filter((t) => t.length >= 2);
}

/**
 * Minimal BM25-style lexical retrieval over page-aware chunks.
 * The interface is deliberately storage-agnostic so embeddings / vector
 * retrieval can replace the scoring function later without touching callers.
 */
export function retrieveRelevantChunks(
  query: string,
  documents: StoredDocument[],
  limit = 8,
): RetrievedChunk[] {
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0 || documents.length === 0) return [];

  // Pre-tokenize every chunk.
  const allChunks = documents.flatMap((doc) =>
    doc.chunks.map((chunk) => {
      const tokens = tokenize(chunk.text);
      return { doc, chunk, tokens };
    }),
  );

  // Document frequency (how many chunks contain a token) for IDF.
  const df = new Map<string, number>();
  for (const entry of allChunks) {
    const unique = new Set(entry.tokens);
    for (const t of unique) df.set(t, (df.get(t) ?? 0) + 1);
  }
  const N = allChunks.length || 1;
  const avgLen =
    allChunks.reduce((sum, e) => sum + e.tokens.length, 0) / N || 1;

  const k1 = 1.5;
  const b = 0.75;

  const scored: RetrievedChunk[] = allChunks.map(({ doc, chunk, tokens }) => {
    let score = 0;
    for (const q of queryTokens) {
      const f = tokens.filter((t) => t === q).length;
      if (f === 0) continue;
      const idf = Math.log(1 + (N - (df.get(q) ?? 0) + 0.5) / ((df.get(q) ?? 0) + 0.5));
      const tf = (f * (k1 + 1)) / (f + k1 * (1 - b + (b * tokens.length) / avgLen));
      score += idf * tf;
    }
    return {
      chunkId: chunk.id,
      documentId: doc.id,
      documentName: doc.name,
      page: chunk.page,
      section: chunk.section,
      text: chunk.text,
      score,
    };
  });

  return scored
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
