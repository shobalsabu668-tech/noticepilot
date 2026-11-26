import type {
  AnalysisResult,
  DateType,
  ExtractedDate,
  Priority,
  SuggestedTask,
  TextChunk,
} from "@/types";
import { isIsoDate, normaliseDateExpression } from "@/lib/dates";
import { findDates, type DateContext } from "@/lib/offline/text";
import { verifySourceRef } from "@/lib/extraction/quoteVerify";
import { uid } from "@/lib/utils";
import { generateJsonText, parseJsonLoose } from "./client";
import { ANALYSIS_SYSTEM_PROMPT, buildAnalysisUserPrompt } from "./prompts";
import { analysisSchema } from "@/lib/validation/schemas";

export interface AnalyzeInput {
  chunks: TextChunk[];
  format: "pdf" | "docx" | "txt" | "image";
  metadata?: { author?: string; title?: string } | null;
  /** Read ambiguous numeric dates (03/04/2026) day first (default) or month first. */
  dayFirst?: boolean;
  /**
   * Asked before the repair retry, which is a second paid provider call.
   * Returning false skips the retry (e.g. when the global AI cap is reached).
   */
  allowRetry?: () => boolean;
}

function buildContent(chunks: TextChunk[], isPdf: boolean): string {
  return chunks
    .map((c) => {
      if (isPdf && c.page !== null) return `[Page ${c.page}]\n${c.text}`;
      return c.text;
    })
    .join("\n\n");
}

export async function analyzeDocument(
  input: AnalyzeInput,
): Promise<AnalysisResult> {
  const isPdf = input.format === "pdf";
  const content = buildContent(input.chunks, isPdf);
  const userPrompt = buildAnalysisUserPrompt({ isPdf, content });

  let parsed: unknown;
  let lastError: string | null = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0 && input.allowRetry && !input.allowRetry()) break;
    const prompt =
      attempt === 0
        ? userPrompt
        : `${userPrompt}\n\nYour previous response was invalid: ${lastError}. Return ONLY valid JSON matching the schema exactly.`;

    const text = await generateJsonText(prompt, ANALYSIS_SYSTEM_PROMPT, {
      temperature: attempt === 0 ? 0.1 : 0.25,
      maxOutputTokens: 16384,
    });

    try {
      parsed = parseJsonLoose(text);
    } catch {
      lastError = "Response was not valid JSON.";
      continue;
    }

    const result = analysisSchema.safeParse(parsed);
    if (result.success) {
      return postProcess(result.data, input.chunks, input.format, input.dayFirst ?? true);
    }
    lastError = result.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .slice(0, 6)
      .join("; ");
  }

  throw new Error(
    "The AI produced an invalid analysis. Please retry the analysis for this document.",
  );
}

/**
 * Every date the deterministic reader finds in a piece of text, mapped to
 * whether its year is written (true) or inferred from the rest of the document.
 */
function datesWritten(text: string, ctx: DateContext): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const hit of findDates(text, ctx)) {
    if (!hit.iso) continue;
    const explicit = hit.explicitYear !== null && !hit.yearInferred && !hit.numericAmbiguous;
    out.set(hit.iso, (out.get(hit.iso) ?? false) || explicit);
  }
  return out;
}

/** Most common year written in the document, used for dates that omit it. */
function documentYear(chunks: TextChunk[], dayFirst: boolean): number | null {
  const counts = new Map<number, number>();
  const ctx: DateContext = { docYear: null, issueIso: null, dayFirst };
  for (const c of chunks) {
    for (const hit of findDates(c.text, ctx)) {
      if (hit.explicitYear) counts.set(hit.explicitYear, (counts.get(hit.explicitYear) ?? 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

const UNVERIFIED_DATE_REASON =
  "The quote for this date couldn't be found in the document, so check the date against the original.";

function postProcess(
  raw: import("@/lib/validation/schemas").AnalysisSchemaOutput,
  chunks: TextChunk[],
  format: AnalyzeInput["format"],
  dayFirst: boolean,
): AnalysisResult {
  const pageCount = chunks.filter((c) => c.page !== null).length || null;

  const fixSource = (src: {
    page: number | null;
    section: string | null;
    quote: string;
  }) => {
    let ref = verifySourceRef({ ...src }, chunks, format);
    if (ref.page !== null && pageCount !== null && ref.page > pageCount) {
      ref = { ...ref, page: null, verified: false };
    }
    return ref;
  };

  // Dates the document itself contains, found without the model. A date the
  // model assigns to a task or fee must be one of these to be trusted.
  const dateCtx: DateContext = { docYear: documentYear(chunks, dayFirst), issueIso: null, dayFirst };
  const inDocument = new Map<string, boolean>();
  for (const c of chunks) {
    for (const [iso, explicit] of datesWritten(c.text, dateCtx)) {
      inDocument.set(iso, (inDocument.get(iso) ?? false) || explicit);
    }
  }

  /**
   * Check a model-supplied YYYY-MM-DD against the text. When the verified
   * source quote contains dates, the value must be one of them; otherwise it
   * must be a date written somewhere in the document.
   */
  const corroborate = (iso: string | null, source: { quote: string; verified?: boolean }): {
    iso: string | null;
    confirmed: boolean;
  } => {
    if (!iso) return { iso: null, confirmed: true };
    if (!isIsoDate(iso)) return { iso: null, confirmed: false };
    const quoted = source.verified ? datesWritten(source.quote, dateCtx) : new Map<string, boolean>();
    if (quoted.size > 0) return { iso, confirmed: quoted.get(iso) === true };
    return { iso, confirmed: inDocument.get(iso) === true };
  };

  const dates: ExtractedDate[] = raw.dates.map((d) => {
    // The model's own normalised date is ignored: it is re-derived from the
    // original expression, in the user's day/month order.
    const derived = normaliseDateExpression(d.originalExpression, { dayFirst });
    const source = fixSource(d.source);
    const noDate = derived.iso === null;
    let mismatch = false;
    if (derived.iso && source.verified) {
      const quoted = datesWritten(source.quote, dateCtx);
      mismatch = quoted.size > 0 && !quoted.has(derived.iso);
    }
    const unsure = noDate || derived.needsConfirmation;
    const requiresConfirmation = unsure || mismatch || !source.verified || d.requiresConfirmation;
    return {
      id: uid("date"),
      title: d.title,
      originalExpression: d.originalExpression,
      normalisedDate: derived.iso,
      type: d.type as DateType,
      confidence: unsure || mismatch || !source.verified ? "low" : (d.confidence ?? "medium"),
      requiresConfirmation,
      reason: unsure
        ? derived.reason ?? d.reason
        : mismatch
          ? "This date doesn't match the date written in the quoted text. Check the original."
          : !source.verified
            ? UNVERIFIED_DATE_REASON
            : d.requiresConfirmation
              ? d.reason
              : null,
      source,
    };
  });

  const tasks: SuggestedTask[] = raw.tasks.map((t) => {
    const source = fixSource(t.source);
    const due = corroborate(t.dueDate, source);
    return {
      id: uid("suggest"),
      title: t.title,
      description: t.description,
      priority: (t.priority ?? "medium") as Priority,
      dueDate: due.iso,
      requiresConfirmation: t.requiresConfirmation || !due.confirmed || !source.verified,
      source,
    };
  });

  return {
    document: {
      title: raw.document.title,
      category: raw.document.category,
      organisation: raw.document.organisation,
      issueDate: raw.document.issueDate,
      summary: raw.document.summary,
      audience: raw.document.audience,
    },
    importantInformation: raw.importantInformation.map((x) => ({
      id: uid("info"),
      title: x.title,
      description: x.description,
      category: x.category,
      source: fixSource(x.source),
    })),
    dates,
    tasks,
    requiredDocuments: raw.requiredDocuments.map((x) => ({
      id: uid("req"),
      title: x.title,
      description: x.description,
      source: fixSource(x.source),
    })),
    eligibility: raw.eligibility.map((x) => ({
      id: uid("elig"),
      title: x.title,
      description: x.description,
      source: fixSource(x.source),
    })),
    fees: raw.fees.map((x) => {
      const source = fixSource(x.source);
      // A fee has no "needs confirmation" flag, so an unsupported due date is dropped.
      const due = corroborate(x.dueDate, source);
      return {
        id: uid("fee"),
        label: x.label,
        amount: x.amount,
        currency: x.currency,
        reason: x.reason,
        dueDate: due.confirmed ? due.iso : null,
        lateFee: x.lateFee,
        source,
      };
    }),
    attentionItems: raw.attentionItems.map((x) => ({
      id: uid("attn"),
      title: x.title,
      description: x.description,
      severity: x.severity,
      source: fixSource(x.source),
    })),
    engine: "ai",
    engineNote: null,
  };
}
