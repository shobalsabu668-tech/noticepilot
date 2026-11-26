import type { TextChunk } from "@/types";
import { uid } from "@/lib/utils";
import type { chunkPayloadSchema } from "@/lib/validation/apiSchemas";
import { z } from "zod";

export function toTextChunks(
  chunks: z.infer<typeof chunkPayloadSchema>[],
): TextChunk[] {
  return chunks.map((c, i) => ({
    id: c.id ?? uid("chunk"),
    page: c.page,
    section: c.section,
    text: c.text,
    order: c.order ?? i,
  }));
}
