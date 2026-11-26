import type {
  AnalysisResult,
  DateType,
  ExtractedDate,
  Priority,
  SuggestedTask,
  TextChunk,
} from "@/types";
import { normaliseDateExpression } from "@/lib/dates";
import { verifySourceRef } from "@/lib/extraction/quoteVerify";
import { uid } from "@/lib/utils";
import { generateJsonText, parseJsonLoose } from "./client";
import { ANALYSIS_SYSTEM_PROMPT, buildAnalysisUserPrompt } from "./prompts";
import { analysisSchema } from "@/lib/validation/schemas";

export interface AnalyzeInput {
  chunks: TextChunk[];
  format: "pdf" | "docx" | "txt" | "image";
  metadata?: { author?: string; title?: string } | null;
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
      return postProcess(result.data, input.chunks, input.format);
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

function postProcess(
  raw: import("@/lib/validation/schemas").AnalysisSchemaOutput,
  chunks: TextChunk[],
  format: AnalyzeInput["format"],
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

  const dates: ExtractedDate[] = raw.dates.map((d) => {
    const derived = normaliseDateExpression(d.originalExpression);
    const source = fixSource(d.source);
    const ambiguous = derived.iso === null;
    return {
      id: uid("date"),
      title: d.title,
      originalExpression: d.originalExpression,
      normalisedDate: derived.iso,
      type: d.type as DateType,
      confidence: ambiguous ? "low" : (d.confidence ?? "medium"),
      requiresConfirmation: ambiguous ? true : d.requiresConfirmation,
      reason: ambiguous
        ? derived.reason ?? d.reason
        : d.requiresConfirmation
          ? d.reason
          : null,
      source,
    };
  });

  const tasks: SuggestedTask[] = raw.tasks.map((t) => ({
    id: uid("suggest"),
    title: t.title,
    description: t.description,
    priority: (t.priority ?? "medium") as Priority,
    dueDate: t.dueDate,
    requiresConfirmation: t.requiresConfirmation,
    source: fixSource(t.source),
  }));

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
    fees: raw.fees.map((x) => ({
      id: uid("fee"),
      label: x.label,
      amount: x.amount,
      currency: x.currency,
      reason: x.reason,
      dueDate: x.dueDate,
      lateFee: x.lateFee,
      source: fixSource(x.source),
    })),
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
