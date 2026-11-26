import type { DocumentConflict, StoredDocument } from "@/types";
import { verifyQuote } from "@/lib/extraction/quoteVerify";
import { uid } from "@/lib/utils";
import { generateJsonText, parseJsonLoose } from "./client";
import { COMPARE_SYSTEM_PROMPT, buildCompareUserPrompt } from "./prompts";
import { z } from "zod";

/** Most document text put into one comparison prompt, shared across the documents. */
export const MAX_COMPARE_PROMPT_TEXT_CHARS = 100_000;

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
              documentRef: z.string().nullable().optional(),
              documentName: z.string().nullable().optional(),
              claim: z.string(),
              quote: z.string().catch(""),
            }),
          )
          .catch([]),
        supersededByDocumentRef: z.string().nullable().optional().catch(null),
        supersededByDocumentName: z.string().nullable().optional().catch(null),
        supersededByQuote: z.string().nullable().catch(null),
      }),
    )
    .catch([]),
});

/** The text of a document, trimmed to `budget` characters on a paragraph boundary. */
function documentText(doc: StoredDocument, budget: number): string {
  const full = [...doc.chunks]
    .sort((a, b) => a.order - b.order)
    .map((c) => (c.page !== null ? `[Page ${c.page}]\n${c.text}` : c.text))
    .join("\n\n");
  if (full.length <= budget) return full;
  const cut = full.lastIndexOf("\n", budget);
  return `${full.slice(0, cut > budget * 0.7 ? cut : budget)}\n[… text shortened …]`;
}

export async function compareDocuments(
  documents: StoredDocument[],
): Promise<DocumentConflict[]> {
  const analysed = documents.filter((d) => d.analysis);
  if (analysed.length < 2) return [];

  // Documents are referred to as D1, D2… so two files with the same name
  // can't be confused, and the model sees each document's actual text, not
  // just a summary, so changed instructions can be found and quoted.
  const refs = new Map(analysed.map((d, i) => [`D${i + 1}`, d]));
  const perDocument = Math.floor(MAX_COMPARE_PROMPT_TEXT_CHARS / analysed.length);
  const prompt = buildCompareUserPrompt(
    [...refs.entries()].map(([ref, d]) => ({
      ref,
      name: d.name,
      summary: d.analysis!.document.summary,
      dates: d.analysis!.dates.map((x) => ({
        title: x.title,
        expression: x.originalExpression,
        normalised: x.normalisedDate,
      })),
      fees: d.analysis!.fees.map((f) => ({ label: f.label, amount: f.amount })),
      text: documentText(d, perDocument),
    })),
  );

  const text = await generateJsonText(prompt, COMPARE_SYSTEM_PROMPT, {
    temperature: 0.15,
    maxOutputTokens: 4096,
  });

  const parsed = compareSchema.parse(parseJsonLoose(text));

  const byName = new Map<string, StoredDocument | null>();
  for (const d of analysed) byName.set(d.name, byName.has(d.name) ? null : d); // null = ambiguous name
  const resolve = (ref?: string | null, name?: string | null): StoredDocument | null => {
    const r = ref?.trim().toUpperCase();
    if (r && refs.has(r)) return refs.get(r)!;
    if (name) return byName.get(name) ?? null;
    return null;
  };

  return parsed.conflicts
    .map((c) => ({
      id: uid("conflict"),
      kind: c.kind,
      title: c.title,
      description: c.description,
      items: c.items
        .map((item) => {
          const doc = resolve(item.documentRef, item.documentName);
          if (!doc) return null;
          const check = verifyQuote(item.quote, doc.chunks);
          return {
            documentId: doc.id,
            documentName: doc.name,
            claim: item.claim,
            source: {
              page: check.page,
              section: check.section,
              quote: item.quote,
              verified: check.verified,
            },
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null),
      supersededByDocumentId: resolve(c.supersededByDocumentRef, c.supersededByDocumentName)?.id ?? null,
      supersededByQuote: c.supersededByQuote,
    }))
    // A conflict needs claims from at least two documents to be a conflict.
    .filter((c) => new Set(c.items.map((i) => i.documentId)).size >= 2 || c.supersededByDocumentId);
}
