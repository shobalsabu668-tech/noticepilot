import type { DocumentConflict, ExtractedDate, FeeItem, StoredDocument } from "@/types";
import { truncate, uid } from "@/lib/utils";
import { analysisFor } from "./answer";
import { describeIso, segmentChunks, tokenOverlap } from "./text";

/**
 * Offline cross-document comparison: pairs up dates and fees that describe
 * the same thing (by title similarity) and reports where the documents
 * disagree. A document that says it revises/supersedes another is flagged.
 */

const SUPERSEDE =
  /\b(revised|postponed|rescheduled|preponed|supersed\w*|corrigendum|addendum|amend\w*|in\s+partial\s+modification|instead\s+of|has\s+been\s+(?:changed|extended|shifted)|stands\s+cancelled|extended\s+(?:till|until|to))\b/i;

const DEADLINE_TYPES = new Set(["deadline", "registration", "payment"]);

function sameKind(a: ExtractedDate, b: ExtractedDate): boolean {
  return a.type === b.type || (DEADLINE_TYPES.has(a.type) && DEADLINE_TYPES.has(b.type));
}

function supersedingQuote(doc: StoredDocument): string | null {
  const seg = segmentChunks(doc.chunks).find((s) => s.kind !== "heading" && SUPERSEDE.test(s.text));
  return seg ? truncate(seg.text, 220) : null;
}

function amountValue(f: FeeItem): number | null {
  if (!f.amount) return null;
  const n = Number(f.amount.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

export function compareOffline(documents: StoredDocument[]): DocumentConflict[] {
  const docs = documents.filter((d) => d.chunks.length > 0 || d.analysis);
  const conflicts: DocumentConflict[] = [];
  const revision = new Map(docs.map((d) => [d.id, supersedingQuote(d)]));

  for (let i = 0; i < docs.length; i++) {
    for (let j = i + 1; j < docs.length; j++) {
      const A = docs[i]!;
      const B = docs[j]!;
      const a = analysisFor(A);
      const b = analysisFor(B);

      // Which of the two (if any) declares itself a revision.
      const aRevises = revision.get(A.id);
      const bRevises = revision.get(B.id);
      let newer: StoredDocument | null = aRevises && !bRevises ? A : bRevises && !aRevises ? B : null;
      if (!newer && a.document.issueDate && b.document.issueDate && a.document.issueDate !== b.document.issueDate) {
        newer = a.document.issueDate > b.document.issueDate ? A : B;
      }
      const supersede = newer && revision.get(newer.id)
        ? { supersededByDocumentId: newer.id, supersededByQuote: revision.get(newer.id) ?? null }
        : { supersededByDocumentId: null, supersededByQuote: null };
      const newerNote = newer
        ? revision.get(newer.id)
          ? ` “${newer.name}” says it revises earlier instructions, so its date is likely the current one.`
          : ` “${newer.name}” was issued later, so it is probably the current version. Confirm with the issuer.`
        : " Confirm which document is current with the issuer.";

      for (const da of a.dates) {
        if (!da.normalisedDate) continue;
        let best: { d: ExtractedDate; score: number } | null = null;
        for (const db of b.dates) {
          if (!db.normalisedDate || !sameKind(da, db)) continue;
          const score = tokenOverlap(da.title, db.title);
          if (score >= 0.6 && (!best || score > best.score)) best = { d: db, score };
        }
        if (!best || best.d.normalisedDate === da.normalisedDate) continue;
        const db = best.d;
        if (conflicts.some((c) => c.items.some((it) => it.source.quote === da.source.quote) && c.items.some((it) => it.source.quote === db.source.quote))) continue;
        conflicts.push({
          id: uid("conflict"),
          kind: "deadline",
          title: `Different dates for “${da.title}”`,
          description: `${A.name} gives ${describeIso(da.normalisedDate)}, but ${B.name} gives ${describeIso(db.normalisedDate!)}.${newerNote}`,
          items: [
            { documentId: A.id, documentName: A.name, claim: `${da.title}: ${describeIso(da.normalisedDate)}`, source: da.source },
            { documentId: B.id, documentName: B.name, claim: `${db.title}: ${describeIso(db.normalisedDate!)}`, source: db.source },
          ],
          ...supersede,
        });
      }

      for (const fa of a.fees) {
        const va = amountValue(fa);
        if (va === null) continue;
        const fb = b.fees.find(
          (f) => f.currency === fa.currency && tokenOverlap(f.label, fa.label) >= 0.6 && amountValue(f) !== null && amountValue(f) !== va,
        );
        if (!fb) continue;
        conflicts.push({
          id: uid("conflict"),
          kind: "fee",
          title: `Different amounts for “${fa.label}”`,
          description: `${A.name} says ${fa.currency ?? ""}${fa.amount}, but ${B.name} says ${fb.currency ?? ""}${fb.amount}.${newerNote}`,
          items: [
            { documentId: A.id, documentName: A.name, claim: `${fa.label}: ${fa.currency ?? ""}${fa.amount}`, source: fa.source },
            { documentId: B.id, documentName: B.name, claim: `${fb.label}: ${fb.currency ?? ""}${fb.amount}`, source: fb.source },
          ],
          ...supersede,
        });
      }
    }
  }
  return conflicts.slice(0, 20);
}
