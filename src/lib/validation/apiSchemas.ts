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
 * Total document text accepted for one chat request. Only the top retrieved
 * excerpts are sent to the model; the rest is used for retrieval and quote
 * verification, so this is a server-work bound, not a prompt size.
 */
export const MAX_CHAT_TEXT_CHARS = 500_000;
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
  metadata: z
    .object({
      author: z.string().max(500).optional(),
      title: z.string().max(500).optional(),
      producer: z.string().max(500).optional(),
    })
    .nullable()
    .optional(),
});

export const chatRequestSchema = z.object({
  question: z.string().min(1, "Question is empty").max(2000),
  documents: z
    .array(
      z.object({
        id: z.string().min(1).max(200),
        name: z.string().max(500).default("Document"),
        chunks: z.array(chunkPayloadSchema).min(1).max(60),
      }),
    )
    .min(1, "No document context provided")
    .max(20),
});

const analysisPayloadSchema = z.object({
  document: z
    .object({
      title: z.string().max(500).default(""),
      summary: z.string().max(5_000).default(""),
    })
    .default({}),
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
