import type { DocumentConflict, StoredDocument } from "@/types";
import { verifyQuote } from "@/lib/extraction/quoteVerify";
import { uid } from "@/lib/utils";
import { generateJsonText, parseJsonLoose } from "./client";
import { COMPARE_SYSTEM_PROMPT, buildCompareUserPrompt } from "./prompts";
import { z } from "zod";

const compareSchema = z.object({
  conflicts: z
    .array(
      z.object({
        kind: z.enum(["deadline", "instruction", "fee", "requirement", "other"]),
        title: z.string(),
        description: z.string().catch(""),
        items: z
          .array(
            z.object({
              documentName: z.string(),
              claim: z.string(),
              quote: z.string().catch(""),
            }),
          )
          .catch([]),
        supersededByDocumentName: z.string().nullable().catch(null),
        supersededByQuote: z.string().nullable().catch(null),
      }),
    )
    .catch([]),
});

export async function compareDocuments(
  documents: StoredDocument[],
): Promise<DocumentConflict[]> {
  if (documents.length < 2) return [];

  const summaries = documents
    .filter((d) => d.analysis)
    .map((d) => ({
      name: d.name,
      summary: d.analysis!.document.summary,
      dates: d.analysis!.dates.map((x) => ({
        title: x.title,
        expression: x.originalExpression,
        normalised: x.normalisedDate,
      })),
      fees: d.analysis!.fees.map((f) => ({ label: f.label, amount: f.amount })),
    }));

  if (summaries.length < 2) return [];

  const prompt = buildCompareUserPrompt(summaries);
  const text = await generateJsonText(prompt, COMPARE_SYSTEM_PROMPT, {
    temperature: 0.15,
    maxOutputTokens: 4096,
  });

  const parsed = compareSchema.parse(parseJsonLoose(text));

  const byName = new Map(documents.map((d) => [d.name, d]));

  return parsed.conflicts.map((c) => ({
    id: uid("conflict"),
    kind: c.kind,
    title: c.title,
    description: c.description,
    items: c.items
      .map((item) => {
        const doc = byName.get(item.documentName);
        const source = doc
          ? verifyQuote(item.quote, doc.chunks)
          : null;
        return {
          documentId: doc?.id ?? "",
          documentName: item.documentName,
          claim: item.claim,
          source: {
            page: source?.page ?? null,
            section: source?.section ?? null,
            quote: item.quote,
            verified: (source?.score ?? 0) >= 0.85,
          },
        };
      })
      .filter((item) => item.documentId),
    supersededByDocumentId: c.supersededByDocumentName
      ? (byName.get(c.supersededByDocumentName)?.id ?? null)
      : null,
    supersededByQuote: c.supersededByQuote,
  }));
}
