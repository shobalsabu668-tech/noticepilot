import { z } from "zod";

/**
 * Size limits for the AI routes. These bound what an unauthenticated caller can
 * make the server send to the paid provider in one request; per-IP and global
 * request limits live in `@/lib/api/aiGuard`.
 */

/** Longest single chunk: a dense PDF page is ~6k characters; plain text is chunked at 2k. */
export const MAX_CHUNK_CHARS = 30_000;
/** Total document text accepted for one analysis (all of it goes to the model). */
export const MAX_ANALYZE_TEXT_CHARS = 120_000;
/**
 * Total excerpt text accepted for one chat request. The browser picks the
 * passages relevant to the question and sends only those (a handful of pages
 * at most), never the whole document.
 */
export const MAX_CHAT_TEXT_CHARS = 80_000;
/** Most excerpts accepted for one question. */
export const MAX_CHAT_EXCERPTS = 12;
/** Earlier messages sent with a question, for follow-ups. */
export const MAX_CHAT_HISTORY = 6;
/** Total document text accepted for one comparison (used for quote verification only). */
export const MAX_COMPARE_TEXT_CHARS = 500_000;

export const chunkPayloadSchema = z.object({
  id: z.string().max(200).optional(),
  page: z.number().int().positive().nullable().optional().default(null),
  section: z.string().max(500).nullable().optional().default(null),
  text: z.string().max(MAX_CHUNK_CHARS, "A text chunk is too large"),
  order: z.number().int().optional().default(0),
});

export const analyzeRequestSchema = z.object({
  chunks: z.array(chunkPayloadSchema).min(1, "No document text provided").max(60),
  format: z.enum(["pdf", "docx", "txt", "image"]),
  /** Read ambiguous numeric dates (03/04/2026) day first (default) or month first. */
  dayFirst: z.boolean().optional(),
  metadata: z
    .object({
      author: z.string().max(500).optional(),
      title: z.string().max(500).optional(),
      producer: z.string().max(500).optional(),
    })
    .nullable()
    .optional(),
});

export const chatExcerptSchema = z.object({
  documentId: z.string().min(1).max(200),
  documentName: z.string().max(500).default("Document"),
  chunkId: z.string().max(200).optional(),
  page: z.number().int().positive().nullable().optional().default(null),
  section: z.string().max(500).nullable().optional().default(null),
  text: z.string().min(1).max(MAX_CHUNK_CHARS, "An excerpt is too large"),
});

export const chatRequestSchema = z.object({
  question: z.string().min(1, "Question is empty").max(2000),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(4000),
      }),
    )
    .max(MAX_CHAT_HISTORY)
    .optional()
    .default([]),
  excerpts: z.array(chatExcerptSchema).min(1, "No document excerpts provided").max(MAX_CHAT_EXCERPTS),
});

export type ChatExcerptPayload = z.infer<typeof chatExcerptSchema>;

const analysisPayloadSchema = z.object({
  document: z
    .object({
      title: z.string().max(500).default(""),
      summary: z.string().max(5_000).default(""),
    })
    // zod 4: `prefault` parses the fallback, so the inner defaults apply.
    .prefault({}),
  dates: z
    .array(
      z.object({
        title: z.string().max(500),
        originalExpression: z.string().max(500).default(""),
        normalisedDate: z.string().max(20).nullable().optional().default(null),
      }),
    )
    .max(200)
    .default([]),
  fees: z
    .array(
      z.object({
        label: z.string().max(500),
        amount: z.string().max(100).nullable().optional().default(null),
      }),
    )
    .max(100)
    .default([]),
});

export const compareRequestSchema = z.object({
  documents: z
    .array(
      z.object({
        id: z.string().min(1).max(200),
        name: z.string().max(500).default("Document"),
        chunks: z.array(chunkPayloadSchema).min(1).max(60),
        analysis: analysisPayloadSchema.nullable().optional(),
      }),
    )
    .min(2, "At least two documents are required")
    .max(20),
});

export function totalChunkChars(chunks: { text: string }[]): number {
  return chunks.reduce((n, c) => n + c.text.length, 0);
}
