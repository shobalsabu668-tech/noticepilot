import type { AnalysisResult, ChatResult, ChatSource, SourceRef, StoredDocument } from "@/types";
import { fileExtension, truncate } from "@/lib/utils";
import { analyzeOffline, type OfflineAnalyzeInput } from "./analyze";
import { describeIso, segmentChunks, shortIso, significantTokens } from "./text";

/**
 * Offline question answering: answers from the document's own extracted
 * items (dates, fees, required documents…) or, failing that, quotes the
 * sentences that best match the question. Nothing is generated beyond
 * stitching quoted facts together, so every answer is traceable.
 */

type Intent = "late" | "documents" | "eligibility" | "fees" | "dates" | "contact" | "tasks" | "summary";

const INTENTS: [Intent, RegExp][] = [
  ["late", /\b(late|miss(?:ed|es)?|penalt\w*|fine[ds]?|after\s+the\s+(?:deadline|due\s+date)|what\s+happens\s+if|extension|not\s+accepted)\b/i],
  [
    "documents",
    /\b(?:what|which|any|required|needed|necessary)\s+(?:documents?|papers|items)\b|\bdocuments?\s+(?:do|should|must|are|to|required|needed)\b|\b(?:bring|carry|id\s+card|hall\s+ticket|attach\w*)\b/i,
  ],
  ["eligibility", /\b(eligib\w*|qualif\w*|criteria|attendance|allowed\s+to\s+(?:sit|appear|write)|can\s+i\s+(?:sit|appear|take|write))\b/i],
  ["fees", /\b(fees?|cost\w*|pay|payment|how\s+much|amount|price|charges?|₹|rs\.?|\$|money)\b/i],
  // "What do I need to do, and by when?" is about tasks (which carry their due dates).
  ["tasks", /\b(what\s+(?:should|do|must|have)\s+i\s+(?:to\s+)?do|to-?do|tasks?|steps|actions?|checklist|need\s+to\s+do|instructions?)\b/i],
  ["dates", /\b(when|dates?|deadlines?|due|last\s+day|schedule|time\s?-?table|by\s+when|final\s+submission|starts?|begins?|ends?|how\s+long)\b/i],
  ["contact", /\b(contact|e-?mail|phone|call|office|who\s+(?:do|should|can)\s+i|reach|help\s*desk|where\s+(?:do|can|should)\s+i)\b/i],
  ["summary", /\b(summar\w*|explain|overview|what\s+is\s+(?:this|it)\s+about|what'?s\s+this|simple\s+(?:english|words|terms)|tl;?dr|gist|main\s+points|key\s+points|important)\b/i],
];

/** Words that only signal the intent, so they shouldn't steer item matching. */
const INTENT_WORDS = new Set(
  significantTokens(
    "date dates deadline deadlines due when final last day schedule document documents need bring carry fee fees cost pay payment much amount eligible eligibility criteria contact email phone office task tasks steps action actions instructions summary summarise explain overview important simple english happens late submit",
  ),
);

interface Fact {
  line: string;
  source: SourceRef;
  doc: StoredDocument;
  uncertain?: boolean;
}

const cache = new WeakMap<StoredDocument, AnalysisResult>();

function formatOf(doc: StoredDocument): OfflineAnalyzeInput["format"] {
  const ext = fileExtension(doc.name);
  if (ext === "pdf" || ext === "docx" || ext === "txt") return ext;
  return doc.chunks.some((c) => c.page !== null) ? "pdf" : "image";
}

/** The stored analysis, or an offline one computed on the fly (cached per object). */
export function analysisFor(doc: StoredDocument): AnalysisResult {
  if (doc.analysis) return doc.analysis;
  const cached = cache.get(doc);
  if (cached) return cached;
  const result = analyzeOffline({
    chunks: doc.chunks,
    format: formatOf(doc),
    metadata: doc.metadata,
    fileName: doc.name,
  });
  cache.set(doc, result);
  return result;
}

function detectIntents(question: string): Intent[] {
  return INTENTS.filter(([, re]) => re.test(question)).map(([id]) => id);
}

const FOLLOW_UP =
  /^(?:and|also|what about|how about|then|so|but)|(?:it|its|that|this|those|these|they|them|there|same|one)/i;

/**
 * A question that only makes sense after the previous one: "and the fee for
 * that?", "when is it due?". Short questions with few content words count too.
 */
export function looksLikeFollowUp(question: string): boolean {
  const words = significantTokens(question).filter((t) => !INTENT_WORDS.has(t));
  return FOLLOW_UP.test(question.trim()) || words.length <= 1;
}

function focusTokens(question: string): string[] {
  return significantTokens(question).filter((t) => !INTENT_WORDS.has(t));
}

function relevance(focus: string[], text: string): number {
  if (focus.length === 0) return 0;
  const hay = new Set(significantTokens(text));
  return focus.filter((t) => hay.has(t)).length / focus.length;
}

/** Keep the items matching the question's topic words; all items when none match. */
function pick<T>(items: T[], focus: string[], text: (item: T) => string, limit: number): T[] {
  if (focus.length === 0) return items.slice(0, limit);
  const scored = items.map((item) => ({ item, score: relevance(focus, text(item)) }));
  const matching = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score);
  return (matching.length ? matching.map((s) => s.item) : items).slice(0, limit);
}

function dateFacts(doc: StoredDocument, a: AnalysisResult, focus: string[], question: string): Fact[] {
  const ordered = [...a.dates].sort((x, y) => {
    if (x.normalisedDate && y.normalisedDate) return x.normalisedDate < y.normalisedDate ? -1 : 1;
    return x.normalisedDate ? -1 : y.normalisedDate ? 1 : 0;
  });
  let chosen = pick(ordered, focus, (d) => `${d.title} ${d.source.quote}`, 6);
  if (/\b(final|last)\b/i.test(question) && chosen.length > 1) {
    const deadlines = chosen.filter((d) => d.type === "deadline" || d.type === "registration" || d.type === "payment");
    if (deadlines.length) chosen = deadlines;
  }
  return chosen.map((d) => ({
    line: `${d.title}: ${d.normalisedDate ? describeIso(d.normalisedDate) : "no exact date given"}${
      d.originalExpression && !/^\d/.test(d.originalExpression) ? ` (“${d.originalExpression}”)` : ""
    }${d.requiresConfirmation ? " — needs confirmation" : ""}`,
    source: d.source,
    doc,
    uncertain: d.requiresConfirmation,
  }));
}

function factsFor(intent: Intent, doc: StoredDocument, question: string): Fact[] {
  const a = analysisFor(doc);
  const focus = focusTokens(question);
  switch (intent) {
    case "dates":
      return dateFacts(doc, a, focus, question);
    case "documents":
      return pick(a.requiredDocuments, focus, (x) => `${x.title} ${x.description}`, 10).map((x) => ({
        line: x.description && !x.description.startsWith("Listed under") && x.description !== x.title ? `${x.title} — ${x.description}` : x.title,
        source: x.source,
        doc,
      }));
    case "eligibility":
      return a.eligibility.slice(0, 6).map((x) => ({ line: `${x.title}: ${x.description}`, source: x.source, doc }));
    case "fees":
      return pick(a.fees, focus, (f) => `${f.label} ${f.source.quote}`, 8).map((f) => ({
        line: `${f.label}: ${f.currency ?? ""}${f.amount ?? "amount not stated"}${f.dueDate ? ` (due ${shortIso(f.dueDate)})` : ""}${
          f.lateFee && f.lateFee !== `${f.currency}${f.amount}` ? ` — late: ${f.lateFee}` : ""
        }${f.reason && !f.lateFee ? ` · ${f.reason}` : ""}`,
        source: f.source,
        doc,
      }));
    case "late": {
      const penalties = a.fees
        .filter((f) => f.lateFee)
        .map((f) => ({ line: `${f.label}: ${f.lateFee}`, source: f.source, doc }));
      const rules = a.attentionItems
        .filter((x) => /penalt|late|won't be|not be accepted|marks|disqualif|absent|deduct|cut-off|consequence|disciplinary/i.test(`${x.title} ${x.description}`))
        .map((x) => ({ line: `${x.title}: ${x.description}`, source: x.source, doc }));
      const extra = sentenceFacts(doc, `${question} late penalty fine not accepted deducted`, 2);
      return dedupe([...penalties, ...rules, ...extra]).slice(0, 6);
    }
    case "contact": {
      const info = a.importantInformation.filter((x) => x.category === "Contact");
      if (info.length) return info.map((x) => ({ line: x.description, source: x.source, doc }));
      return sentenceFacts(doc, `${question} contact email phone office room`, 3);
    }
    case "tasks":
      return pick(a.tasks, focus, (t) => `${t.title} ${t.description}`, 8).map((t) => ({
        line: `${t.title}${t.dueDate ? ` — by ${shortIso(t.dueDate)}` : ""}`,
        source: t.source,
        doc,
        uncertain: t.requiresConfirmation,
      }));
    case "summary": {
      const top = [
        ...a.tasks.slice(0, 4).map((t) => ({
          line: `${t.title}${t.dueDate ? ` — by ${shortIso(t.dueDate)}` : ""}`,
          source: t.source,
          doc,
        })),
        ...a.attentionItems
          .filter((x) => x.severity !== "low")
          .slice(0, 2)
          .map((x) => ({ line: `Watch out: ${x.title}`, source: x.source, doc })),
      ];
      return top;
    }
  }
}

function dedupe(facts: Fact[]): Fact[] {
  const seen = new Set<string>();
  return facts.filter((f) => {
    const key = f.source.quote;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Best-matching sentences for a free-form question (BM25 over sentence tokens). */
function sentenceFacts(doc: StoredDocument, query: string, limit: number): Fact[] {
  const q = [...new Set(significantTokens(query))];
  if (q.length === 0) return [];
  const segments = segmentChunks(doc.chunks).filter((s) => s.kind !== "heading" && s.text.length >= 20);
  const tokenised = segments.map((s) => ({ s, tokens: significantTokens(s.text) }));
  const N = tokenised.length || 1;
  const df = new Map<string, number>();
  for (const { tokens } of tokenised) for (const t of new Set(tokens)) df.set(t, (df.get(t) ?? 0) + 1);
  const avg = tokenised.reduce((n, x) => n + x.tokens.length, 0) / N || 1;
  const scored = tokenised
    .map(({ s, tokens }) => {
      let score = 0;
      let matched = 0;
      for (const t of q) {
        const f = tokens.filter((x) => x === t).length;
        if (!f) continue;
        matched++;
        const idf = Math.log(1 + (N - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5));
        score += idf * ((f * 2.5) / (f + 1.5 * (0.25 + (0.75 * tokens.length) / avg)));
      }
      return { s, score, matched };
    })
    .filter((x) => x.matched > 0)
    .sort((a, b) => b.score - a.score);
  const best = scored[0]?.score ?? 0;
  return scored
    .filter((x) => x.score >= best * 0.45)
    .slice(0, limit)
    .map(({ s }) => ({
      line: `“${truncate(s.text, 260)}”`,
      source: {
        page: s.page,
        section: s.section,
        quote: truncate(s.text, 240).replace(/…$/, ""),
        verified: true,
      },
      doc,
    }));
}

function toChatSource(f: Fact): ChatSource {
  return {
    documentId: f.doc.id,
    documentName: f.doc.name,
    page: f.source.page,
    section: f.source.section,
    quote: f.source.quote,
  };
}

const LEAD: Record<Intent, string> = {
  late: "Here's what the document says about missing a deadline:",
  documents: "You'll need:",
  eligibility: "The eligibility rules are:",
  fees: "Fees and payments:",
  dates: "The relevant dates are:",
  contact: "Contact details:",
  tasks: "What you need to do:",
  summary: "Most important:",
};

export function answerOffline(
  question: string,
  documents: StoredDocument[],
  opts: { previousQuestion?: string | null } = {},
): ChatResult {
  // A follow-up borrows the subject of the previous question: "When is the
  // assignment due?" then "and what happens if it's late?".
  const previous = opts.previousQuestion?.trim() || null;
  const followUp = previous !== null && looksLikeFollowUp(question);
  const context = followUp ? `${previous} ${question}` : question;
  const docs = documents.filter((d) => d.chunks.length > 0);
  if (docs.length === 0) {
    return {
      answer: "There's no extracted text to answer from yet. Upload a document first.",
      generalOnly: false,
      uncertainty: null,
      sources: [],
      grounded: false,
      engine: "offline",
    };
  }

  let intents = detectIntents(question);
  if (intents.length === 0 && followUp) intents = detectIntents(previous!);
  const primary = intents.find((i) => i !== "summary") ?? intents[0] ?? null;
  const multi = docs.length > 1;
  const blocks: string[] = [];
  const used: Fact[] = [];

  for (const doc of docs) {
    const a = analysisFor(doc);
    const lines: string[] = [];
    if (intents.includes("summary") && (!primary || primary === "summary" || primary === "tasks")) {
      lines.push(a.document.summary);
    }
    let facts = primary ? factsFor(primary, doc, context) : [];
    if (primary === "summary" || (intents.includes("summary") && primary === "tasks")) {
      facts = dedupe([...facts, ...factsFor("summary", doc, context)]).slice(0, 6);
    }
    if (facts.length === 0) facts = sentenceFacts(doc, context, 3);
    if (facts.length) {
      const lead = primary && facts[0]?.line.startsWith("“") === false ? LEAD[primary] : "The document says:";
      lines.push([lead, ...facts.map((f) => `• ${f.line}`)].join("\n"));
      used.push(...facts);
    }
    if (lines.length) blocks.push(multi ? `${doc.name}\n${lines.join("\n\n")}` : lines.join("\n\n"));
  }

  if (used.length === 0 && blocks.length === 0) {
    return {
      answer: `I couldn't find anything about that in ${multi ? "the selected documents" : "this document"}. Try different words, or check the Source Document tab.`,
      generalOnly: false,
      uncertainty: "No matching passage was found.",
      sources: [],
      grounded: false,
      engine: "offline",
    };
  }

  const sources: ChatSource[] = [];
  for (const f of used) {
    if (sources.length >= 6) break;
    if (sources.some((s) => s.quote === f.source.quote && s.documentId === f.doc.id)) continue;
    sources.push(toChatSource(f));
  }

  return {
    answer: blocks.join("\n\n"),
    generalOnly: false,
    uncertainty: used.some((f) => f.uncertain)
      ? "Some of these items need confirmation. Check the quoted source before relying on them."
      : null,
    sources,
    grounded: sources.length > 0,
    engine: "offline",
  };
}
