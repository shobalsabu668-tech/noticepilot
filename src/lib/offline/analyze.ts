import type {
  AnalysisResult,
  AttentionItem,
  Confidence,
  DateType,
  DocumentCategory,
  EligibilityItem,
  ExtractedDate,
  FeeItem,
  ImportantInfo,
  Priority,
  RequiredDocumentItem,
  SourceRef,
  SuggestedTask,
  TextChunk,
} from "@/types";
import { datePartsInTimezone, daysBetweenParts, parseIsoParts, type DateParts } from "@/lib/dates";
import { fuzzyNormalise, normaliseWhitespace, truncate, uid } from "@/lib/utils";
import {
  capitalise,
  cleanPhrase,
  findDates,
  findMoney,
  normalisedChunks,
  quoteWindow,
  segmentChunks,
  shortIso,
  stripBullet,
  tokenOverlap,
  type DateContext,
  type DateHit,
  type MoneyHit,
  type Segment,
} from "./text";

/**
 * NoticePilot's offline reader: a deterministic, rule-based analysis used when
 * no AI provider is configured (or the provider fails). It never invents
 * content. Every item is anchored to a sentence of the extracted text and
 * carries that sentence as its source quote, and anything it can't pin down
 * (no year, relative timing, day/month order) is flagged for confirmation.
 */

export interface OfflineAnalyzeInput {
  chunks: TextChunk[];
  format: "pdf" | "docx" | "txt" | "image";
  metadata?: { author?: string; title?: string; producer?: string } | null;
  fileName?: string;
}

export interface OfflineAnalyzeOptions {
  /** Reference "today" for priorities (defaults to now). */
  now?: Date;
  timezone?: string;
  /** Read ambiguous numeric dates as day/month (default) or month/day. */
  dayFirst?: boolean;
}

interface IssueRef {
  segment: number;
  start: number;
  iso: string;
}

interface Ctx {
  segments: Segment[];
  norm: string[];
  format: OfflineAnalyzeInput["format"];
  hits: Map<number, DateHit[]>;
  money: Map<number, MoneyHit[]>;
  today: DateParts;
  title: string;
  organisation: string | null;
  issue: IssueRef | null;
  /** Set when more tasks were found than MAX_OFFLINE_TASKS. */
  tasksTruncated?: boolean;
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function sourceFor(ctx: Ctx, seg: Segment, anchor?: { start: number; end: number }): SourceRef {
  const quote = quoteWindow(seg.text, 240, anchor?.start ?? 0, anchor?.end ?? seg.text.length);
  const verified = ctx.norm[seg.chunkIndex]?.includes(fuzzyNormalise(quote)) ?? false;
  return {
    page: ctx.format === "pdf" ? seg.page : null,
    section: seg.section && seg.section !== seg.text && !isGenericHeading(seg.section) ? seg.section : null,
    quote,
    verified,
  };
}

function cleanHeading(text: string): string {
  return normaliseWhitespace(stripBullet(text)).replace(/[:\s]+$/, "");
}

const GENERIC_HEADING =
  /^(?:notice|circular|announcement|notification|memo(?:randum)?|office\s+memorandum|important|urgent|attention|instructions?|general\s+instructions|general|note|nb|n\.b\.|subject|re|details|information|important\s+information|reminder)$/i;

function isGenericHeading(text: string | null): boolean {
  return !text || GENERIC_HEADING.test(cleanHeading(text));
}

/** A section heading usable as context for a title (not "NOTICE", not the org). */
function usefulSection(ctx: Ctx, section: string | null): string | null {
  if (!section || isGenericHeading(section)) return null;
  const h = cleanHeading(section);
  if (h === ctx.title || h === ctx.organisation || INSTITUTION.test(h)) return null;
  return h;
}

function titleCase(text: string): string {
  if (text !== text.toUpperCase() || !/[A-Z]{3}/.test(text)) return text;
  return text
    .toLowerCase()
    .split(" ")
    .map((w, i) => (i > 0 && /^(of|and|the|for|to|in|on|a|an|at|by|or)$/.test(w) ? w : capitalise(w)))
    .join(" ");
}

/** Lower-case the first letter unless the word is an acronym ("IA", "LMS"). */
function lowerFirst(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function isPlural(phrase: string): boolean {
  const last = phrase.split(/\s+/).pop() ?? "";
  return /[^s]s$/i.test(last);
}

function singularise(word: string): string {
  if (/ies$/i.test(word)) return word.replace(/ies$/i, "y");
  if (/(?:ss|us)$/i.test(word)) return word;
  return word.replace(/s$/i, "");
}

/** The grammatical subject of a clause: drop lead-in clauses and "of …" tails. */
function subjectOf(raw: string, maxWords = 7): string {
  let s = raw.split(/[,;:]\s+|\s(?=(?:The|This|These|All|Your|Our|Each)\s)/).pop() ?? raw;
  s = s.split(/\s+(?:will|shall|must|may|would|can|should)\s+/)[0] ?? s;
  s = s.replace(/\s+(?:of|for)\s+(?:rs\.?|₹|\$|£|€|inr|usd)\s?[\d,]+.*$/i, "");
  s = s.replace(/\s+(?:is|are|was|were)\s+.*$/i, "");
  return cleanPhrase(s, maxWords);
}

const OBLIGATION =
  /\b(must|shall|should|(?:are|is)\s+(?:required|requested|advised|instructed|expected|directed|supposed|asked)\s+to|(?:have|has|need|needs)\s+to|are\s+to|kindly|please|ensure(?:\s+that)?|make\s+sure(?:\s+that)?)\s+/i;
const NEGATIVE =
  /\b(?:must|shall|should|may|can|do|does|will|need)\s+not\b|\bcannot\b|\bmustn't\b|\bnot\s+(?:be\s+)?(?:allowed|permitted)\b|\bprohibited\b|\bforbidden\b|\bbanned\b/i;
const ACTOR =
  /\b(students?|candidates?|applicants?|you|participants?|learners?|parents?|guardians?|everyone|each|teams?|groups?|all|scholars?|trainees?|members?|hostellers?|residents?|examinees?|authors?|delegates?)\b/i;
const IMPERATIVE =
  /^(submit|register|pay|bring|carry|upload|complete|fill|attach|collect|download|apply|contact|send|email|e-mail|enrol|enroll|print|sign|obtain|prepare|read|check|visit|attend|join|book|renew|update|verify|return|deposit|appear|log\s?in|follow|keep|produce|present|take|wear|switch|remember|make|choose|select|confirm)\b|^report\s+(?:to|at|for|in)\b/i;
const STATE_VERB = /^(?:have|be|possess|hold|secure|score|maintain|attain|fulfil+|satisfy|meet)\b/i;
const ELIGIBILITY =
  /\b(eligib\w*|criteria|criterion|qualif\w*|minimum\s+of\s+\d|at\s+least\s+\d+(?:\.\d+)?\s?%|not\s+less\s+than\s+\d+|\d+(?:\.\d+)?\s?%\s+(?:attendance|marks|aggregate)|attendance\s+(?:of|between|below|above)|c?gpa|sgpa|must\s+have\s+(?:passed|completed|cleared|secured|obtained)|only\s+(?:those|students|candidates)\s+who|detained|shortage\s+of\s+attendance)\b/i;
const CONTACT_DETAIL = /@[\w-]+\.[\w.]+|(?:\+\d{1,3}[\s-]?)?\d{3,5}[\s-]\d{3,5}(?:[\s-]\d{2,5})?\b/;
const CONTACT_LINE = new RegExp(
  `${CONTACT_DETAIL.source}|\\broom\\s+(?:no\\.?\\s*)?\\d+|\\bcontact\\s+(?:the|us|your|our|at|on|via|:)`,
  "i",
);
const SUPERSEDE =
  /\b(revised|postponed|rescheduled|preponed|supersed\w*|corrigendum|addendum|amend\w*|in\s+partial\s+modification|instead\s+of|has\s+been\s+(?:changed|extended|shifted)|stands\s+cancelled|is\s+cancelled|are\s+cancelled|extended\s+(?:till|until|to))\b/i;
const PENALTY =
  /\b(penalt\w*|fine(?:d)?\b|late\s+fee|deduct\w*|lose\s+\d+(?:\.\d+)?\s?%|zero\s+marks|disqualif\w*|debar\w*|detained|failing\s+which|treated\s+as\s+absent|marked\s+(?:as\s+)?absent|will\s+not\s+be\s+(?:accepted|entertained|considered|evaluated|allowed|graded)|disciplinary|reported\s+to)\b/i;

function hasObligation(text: string): boolean {
  return OBLIGATION.test(text) || IMPERATIVE.test(text);
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

const INSTITUTION_WORDS =
  "University|Institute|College|School|Academy|Polytechnic|Board|Ministry|Council|Commission|Authority|Corporation|Agency|Vidyalaya|Mahavidyalaya|Vishwavidyalaya|Vidyapeeth|Vidyapith|Sangathan";
const INSTITUTION = new RegExp(`\\b(${INSTITUTION_WORDS})\\b`);
const ORGANISATION = new RegExp(
  `\\b(${INSTITUTION_WORDS}|Department|Faculty|Office|Directorate|Centre|Center|Society|Trust|Cell|Committee|Division)\\b`,
);
const TITLE_HINT =
  /\b(notice|circular|announcement|notification|memo(?:randum)?|syllabus|time\s?-?table|date\s?sheet|schedule|assignment|project|brief|guidelines|instructions|registration|admission|corrigendum|addendum|brochure|prospectus|handbook|policy|invitation|call\s+for|results?|fee\s+structure|course\s+outline|exam(?:ination)?s?|assessment|orientation|workshop|seminar|renewal|meet|fest)\b/i;

/** Organisation name at the very start of a flattened page ("Kendriya Vidyalaya Sangathan Regional Office Bhopal CIRCULAR…"). */
function leadingOrganisation(text: string): string | null {
  const words = text.split(/\s+/).slice(0, 14);
  let end = -1;
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (INSTITUTION.test(w)) end = i;
    if (i > end + 4 && end >= 0) break;
  }
  if (end < 0) return null;
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!.replace(/[,;]$/, "");
    const generic = /^(?:CIRCULAR|NOTICE|NOTIFICATION|MEMO|ANNOUNCEMENT|Ref|No\.?|Date[d:]?)$/i.test(w);
    const capitalised = /^[A-Z(&]/.test(w) || /^(?:of|and|for|the|&)$/i.test(w);
    if (i > end && (generic || !capitalised || /\d/.test(w))) break;
    if (i <= end && !capitalised) return null;
    out.push(w);
  }
  return out.length >= 2 ? out.join(" ") : null;
}

function findOrganisation(segments: Segment[], metadata: OfflineAnalyzeInput["metadata"]): string | null {
  const top = segments
    .slice(0, 14)
    .filter((s) => s.text.length <= 110 && !/\bcontact\b/i.test(s.text) && s.kind !== "field");
  const pick = (re: RegExp) =>
    top.find((s) => s.kind === "heading" && re.test(s.text)) ??
    top.find((s) => s.kind !== "bullet" && s.text.length <= 80 && re.test(s.text) && !hasObligation(s.text));
  const found = pick(INSTITUTION) ?? pick(ORGANISATION);
  if (found) return cleanHeading(found.text).replace(/,$/, "");
  const first = segments[0];
  if (first) {
    const lead = leadingOrganisation(first.text);
    if (lead) return lead;
  }
  const author = metadata?.author?.trim();
  if (author && ORGANISATION.test(author)) return author;
  return null;
}

function prettifyFileName(name: string | undefined): string {
  if (!name) return "Untitled document";
  const base = name.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  return base ? capitalise(base) : "Untitled document";
}

const SUBJECT_FIELD = /^(?:sub(?:ject)?|re|regarding|title|topic)\s*[:.-]\s*/i;
const INLINE_SUBJECT =
  /\b(?:[Ss]ub(?:ject)?|SUB(?:JECT)?|R[Ee])\s*[:.-]\s*(.{4,90}?)(?=\s+(?:The|This|All|Students|Dear|It|Kindly|Please|In)\s|[.;]\s|$)/;

function findTitle(
  segments: Segment[],
  organisation: string | null,
  metadata: OfflineAnalyzeInput["metadata"],
  fileName: string | undefined,
): string {
  const top = segments.slice(0, 16);
  const subject = top.find((s) => SUBJECT_FIELD.test(s.text));
  if (subject) return truncate(titleCase(cleanHeading(subject.text.replace(SUBJECT_FIELD, ""))), 110);
  for (const s of top.slice(0, 4)) {
    const inline = INLINE_SUBJECT.exec(s.text)?.[1];
    if (inline) return truncate(titleCase(cleanHeading(inline)), 110);
  }

  const candidates = top.filter(
    (s) =>
      (s.kind === "heading" || (s.kind === "field" && TITLE_HINT.test(s.text.split(":")[0] ?? ""))) &&
      cleanHeading(s.text) !== organisation &&
      !INSTITUTION.test(s.text) &&
      !isGenericHeading(s.text),
  );
  const hinted = candidates.find((s) => TITLE_HINT.test(s.text) && s.text.split(/\s+/).length >= 2);
  if (hinted) return truncate(titleCase(cleanHeading(hinted.text)), 110);

  const meta = metadata?.title?.trim();
  if (meta && meta.length > 3 && !/^(untitled|microsoft\s+word|document\d*|slide\s*\d*)\b/i.test(meta)) {
    return truncate(meta, 110);
  }
  const firstHeading = candidates.find((s) => s.text.split(/\s+/).length >= 2 && !ORGANISATION.test(s.text));
  if (firstHeading) return truncate(titleCase(cleanHeading(firstHeading.text)), 110);
  return prettifyFileName(fileName);
}

const CATEGORY_SIGNALS: [DocumentCategory, RegExp, number][] = [
  ["exam_timetable", /\b(time\s?-?table|date\s?sheet|exam(?:ination)?\s+schedule|schedule\s+of\s+(?:the\s+)?exam\w*|seating\s+(?:plan|arrangement)|hall\s+allotment)\b/gi, 3],
  ["syllabus", /\b(syllabus|course\s+outline|course\s+objectives?|learning\s+outcomes?|unit\s+(?:[ivx]+|\d+)\b|module\s+\d+|reference\s+books?|text\s?books?|credits?|lecture\s+plan|course\s+code)\b/gi, 2],
  ["assignment", /\b(assignment|project\s+\d|deliverables?|rubric|marking\s+scheme|word\s+(?:limit|count)|plagiarism|submission\s+guidelines|lab\s+record|case\s+study)\b/gi, 2],
  ["registration", /\b(registration|enrol(?:l?ment)?|admission|application\s+form|apply\s+online|counsel+ing)\b/gi, 1.5],
  ["notice", /\b(notice|circular|announcement|notification|memo(?:randum)?|corrigendum|addendum|hereby|informed)\b/gi, 1.5],
];

function classifyCategory(segments: Segment[], title: string, examDates: number): DocumentCategory {
  const body = segments.map((s) => s.text).join("\n");
  const header = segments.slice(0, 4).map((s) => s.text).join(" ");
  let best: DocumentCategory = "other";
  let bestScore = 0;
  for (const [category, re, weight] of CATEGORY_SIGNALS) {
    const inBody = body.match(re)?.length ?? 0;
    const inTitle = title.match(re)?.length ?? 0;
    let score = inBody * weight + inTitle * weight * 4;
    if (category === "exam_timetable" && examDates >= 4) score += 6;
    if (category === "notice" && /\b(circular|notice|notification|memorandum|corrigendum)\b/i.test(header)) score += 4;
    if (score > bestScore) {
      best = category;
      bestScore = score;
    }
  }
  return bestScore >= 2 ? best : "other";
}

function findAudience(segments: Segment[]): string[] {
  const addressed =
    /\b(?:to|for|attention)\s*:?\s+(?:all\s+)?(?:the\s+)?(students|candidates|applicants|faculty(?:\s+members)?|staff|parents|teachers|participants|scholars|hostellers|residents|members|employees|trainees)(?:\s+(?:of|in|from|enrolled\s+in|studying\s+in|pursuing)\s+([^,.;:\n]{2,60}))?/i;
  const informed =
    /^(?:all\s+)?(?:the\s+)?((?:[\w-]+\s+){0,3}?)(students|residents|candidates|applicants|participants|employees|staff|hostellers|parents)\s+(?:of\s+([^,.;:]{2,50}?)\s+)?(?:are|is)\s+(?:hereby\s+)?(?:informed|requested|advised|notified|directed|reminded)/i;
  const out: string[] = [];
  const add = (label: string) => {
    const l = normaliseWhitespace(label);
    if (l && !out.includes(l)) out.push(capitalise(l));
  };
  for (const seg of segments.slice(0, 25)) {
    const m = addressed.exec(seg.text);
    if (m) {
      const who = (m[1] ?? "").toLowerCase();
      const group = m[2] ? cleanPhrase(m[2], 6) : "";
      add(group ? `${group} ${who}` : who);
    } else {
      const n = informed.exec(seg.text);
      if (n) add(`${n[3] ? `${cleanPhrase(n[3], 5)} ` : ""}${(n[1] ?? "").trim()} ${(n[2] ?? "").toLowerCase()}`);
    }
    if (out.length >= 3) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

function classifyDate(text: string, context: string, preposition: string | null = null): DateType {
  const own = text.toLowerCase();
  const t = `${own} ${context.toLowerCase()}`;
  if (/\b(regist\w*|enrol\w*|sign[- ]?up|application|apply|admission|renew\w*)\b/.test(own)) return "registration";
  if (/\b(pay|paid|payment|fees?|dues|remit\w*)\b/.test(own)) return "payment";
  if (/\b(submi\w*|upload\w*|hand\s+in)\b/.test(own)) return "deadline";
  if (/\b(exam\w*|tests?|assessments?|viva|quiz\w*|practicals?|mid[- ]?terms?|end[- ]?sem\w*|papers?)\b/.test(t)) return "examination";
  if (/\b(due|deadline|last\s+date|no\s+later\s+than|on\s+or\s+before|latest\s+by|closes?|closing|cut-?off)\b/.test(own)) return "deadline";
  if (preposition && /^(?:by|before|on or before|no later than|not later than|latest by|until|till)$/.test(preposition)) {
    return "deadline";
  }
  if (/\b(regist\w*|enrol\w*)\b/.test(t)) return "registration";
  if (/\b(held|seminar|workshop|orientation|fest|festival|meet|meeting|ceremony|holiday|vacation|closed|celebrat\w*|session|lecture|webinar|programme|program|event|commence\w*|begins?|starts?|inaugurat\w*|result\w*|declar\w*)\b/.test(t)) return "event";
  return "other";
}

const DATE_VERB =
  /\b(submit|upload|hand\s+in|send|e-?mail|complete|finish|fill(?:\s+(?:in|out|up))?|pay|deposit|remit|register|enrol|enroll|apply|sign\s+up|attend|collect|download|obtain|return|book|renew|confirm|choose|select|opt)\b(?!\w)|\breport(?=\s+(?:to|at|for|in)\b)/gi;

const VERB_TITLE: Record<string, (x: string) => string> = {
  submit: (x) => `${x} submission`,
  upload: (x) => `${x} upload`,
  "hand in": (x) => `${x} submission`,
  send: (x) => `${x} submission`,
  email: (x) => `${x} submission`,
  "e-mail": (x) => `${x} submission`,
  complete: (x) => `${x} deadline`,
  finish: (x) => `${x} deadline`,
  fill: (x) => `${x} deadline`,
  pay: (x) => `${x} payment`,
  deposit: (x) => `${x} payment`,
  remit: (x) => `${x} payment`,
  register: (x) => (/regist|enrol/i.test(x) ? `${x} deadline` : `${x} registration`),
  enrol: (x) => `${x} enrolment`,
  enroll: (x) => `${x} enrolment`,
  apply: (x) => `${x} application`,
  "sign up": (x) => `${x} sign-up`,
  attend: (x) => x,
  report: (x) => `Report ${x}`,
  collect: (x) => `${x} collection`,
  download: (x) => `${x} download`,
  obtain: (x) => `Obtain ${x}`,
  return: (x) => `${x} return`,
  book: (x) => `${x} booking`,
  renew: (x) => `${x} renewal`,
  confirm: (x) => `${x} confirmation`,
  choose: (x) => `${x} selection`,
  select: (x) => `${x} selection`,
  opt: (x) => `${x} selection`,
};
const REGISTER_VERBS = /^(?:register|enrol|enroll|apply|sign up)$/;

const SUBJECT_VERB =
  /^(?:\d+[.)]\s*)?(.+?)\s+(?:will|shall|is|are|must|should|has|have|would|can)\s+(not\s+)?(?:be\s+|been\s+|now\s+)*(held|conducted|scheduled|organi[sz]ed|declared|announced|published|released|opened|open|closed|closing|due|submitted|paid|completed|uploaded|accepted|considered|entertained|commenc\w*|start\w*|begin\w*|end\w*|postponed|rescheduled|extended|revised|shifted|available|issued|distributed)\b/i;

const SUBJECT_SUFFIX: [RegExp, string][] = [
  [/^(held|conducted|scheduled|organi[sz]ed)$/i, ""],
  [/^(declared|announced|published|released|issued)$/i, " announced"],
  [/^(open|opened)$/i, " opens"],
  [/^(closed|closing)$/i, " closes"],
  [/^(due|submitted|uploaded)$/i, " due"],
  [/^paid$/i, " payment due"],
  [/^completed$/i, " deadline"],
  [/^(accepted|considered|entertained)$/i, " accepted"],
  [/^(commenc\w*|start\w*|begin\w*)$/i, " starts"],
  [/^end\w*$/i, " ends"],
  [/^(postponed|rescheduled|shifted|revised)$/i, " (rescheduled)"],
  [/^extended$/i, " (extended)"],
  [/^(available|distributed)$/i, " available"],
];

const TYPE_DEFAULT_TITLE: Record<DateType, string> = {
  deadline: "Deadline",
  examination: "Examination date",
  event: "Event date",
  registration: "Registration deadline",
  payment: "Payment due",
  other: "Important date",
};

const ACTION_CUT =
  /\s(?:through|via|using|at|with|along|countersigned|signed|attested|in\s+the|on\s+the|from|to\s+the|for\s+the|online|offline|physically|in\s+person)\b/i;
const WEEKDAY = /\b(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?\b\.?/gi;
const TIME = /\b\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.|hrs?|noon)\b|\b\d{1,2}[:.]\d{2}\b/gi;

function rangeSuffix(x: string, role: DateHit["role"]): string {
  if (role === "start") return `${x} ${isPlural(x) ? "start" : "starts"}`;
  if (role === "end") return `${x} ${isPlural(x) ? "end" : "ends"}`;
  return x;
}

/** "14/12/2026 | Monday | Data Structures | 10:00 AM - 1:00 PM" → "Data Structures". */
function rowTitle(seg: Segment, hit: DateHit): string | null {
  const text = seg.text;
  const rowLike =
    /\|/.test(text) ||
    (text.length <= 110 && hit.start <= 3 && !/\b(?:will|shall|must|should|is|are|was|were|be)\b/i.test(text));
  if (!rowLike) return null;
  const rest = (text.slice(0, hit.start) + " " + text.slice(hit.end))
    .replace(WEEKDAY, " ")
    .replace(TIME, " ")
    .replace(/\b(?:date|day|time|subject|paper|session|venue)\b/gi, " ");
  const cells = rest
    .split(/\s*\|\s*|\t|\s{2,}|\s+[-–—]\s+/)
    .map((c) => c.replace(/^[\s()[\],;:-]+|[\s()[\],;:-]+$/g, ""))
    .filter((c) => /[A-Za-z]{3}/.test(c));
  const best = cells.sort((a, b) => b.length - a.length)[0];
  return best ? cleanPhrase(best, 8) : null;
}

function dateTitle(ctx: Ctx, seg: Segment, hit: DateHit, type: DateType): string {
  const finish = (t: string) => truncate(capitalise(normaliseWhitespace(t)), 80);

  if (seg.kind === "field") {
    const label = cleanPhrase(seg.text.split(":")[0] ?? "", 6);
    if (/^(?:due(?:\s+date)?|deadline|last\s+date|date|submission(?:\s+date)?|closing\s+date)$/i.test(label)) {
      const base = ctx.title.split(/\s+/).length <= 7 ? ctx.title : TYPE_DEFAULT_TITLE[type];
      return finish(`${base} ${/^date$/i.test(label) ? "" : label.toLowerCase()}`);
    }
    if (label) return finish(rangeSuffix(label, hit.role));
  }

  const row = rowTitle(seg, hit);
  if (row) return finish(rangeSuffix(row, hit.role));

  const prefix = seg.text
    .slice(0, hit.start)
    .replace(/(?:on\s+or\s+before|no\s+later\s+than|not\s+later\s+than|latest\s+by|on\s+or\s+after|before|after|by|until|till|from|on|between)\s*$/i, "")
    .trim();

  // "…must submit their ML assignment on or before 30 Nov" → "ML assignment submission"
  const ob = OBLIGATION.exec(prefix);
  const searchFrom = ob ? ob.index : 0;
  DATE_VERB.lastIndex = searchFrom;
  const verb = DATE_VERB.exec(prefix);
  if (verb) {
    let x = prefix.slice(verb.index + verb[0].length);
    const cut = ACTION_CUT.exec(x);
    if (cut) x = x.slice(0, cut.index);
    x = cleanPhrase(x.replace(/\b(?:their|your|his\s+or\s+her)\s+/gi, ""), 7);
    const key = verb[0].toLowerCase().replace(/\s+/g, " ").replace(/^fill.*/, "fill");
    if (x && x.split(/\s+/).length <= 8) {
      const build = VERB_TITLE[key];
      if (build) return finish(rangeSuffix(build(x), hit.role));
    }
    if (!x && REGISTER_VERBS.test(key)) {
      const base = ctx.title.split(/\s+/).length <= 6 ? `${ctx.title} registration` : "Registration";
      return finish(`${base} deadline`);
    }
  }

  // "The IA examinations will be held from …" → "IA examinations start"
  const sv = SUBJECT_VERB.exec(seg.text);
  if (sv && sv.index <= hit.start) {
    const subject = subjectOf(sv[1] ?? "", 7);
    if (subject && subject.split(/\s+/).length <= 8 && !/^(?:it|this|that|there|they)$/i.test(subject)) {
      if (hit.role !== "single") return finish(rangeSuffix(subject, hit.role));
      const v = sv[3] ?? "";
      if (sv[2] && /accepted|considered|entertained/i.test(v)) return finish(`${subject} cut-off`);
      const suffix = SUBJECT_SUFFIX.find(([re]) => re.test(v))?.[1] ?? "";
      return finish(`${subject}${suffix}`);
    }
  }

  // Section heading as context: "Registration" → "Registration deadline".
  const heading = usefulSection(ctx, seg.section);
  if (heading) {
    const h = cleanPhrase(heading, 7);
    if (hit.role !== "single") return finish(rangeSuffix(h, hit.role));
    const suffix =
      type === "deadline" && !/deadline|due|submission/i.test(h)
        ? " deadline"
        : type === "payment" && !/pay|fee/i.test(h)
          ? " payment due"
          : "";
    return finish(`${h}${suffix}`);
  }

  // Words just before the date.
  const lead = cleanPhrase(
    prefix
      .replace(OBLIGATION, " ")
      .replace(/\b(?:all\s+)?(?:students|candidates|applicants)\b/gi, " ")
      .split(/[,;:]\s+/)
      .pop()!
      .split(/\s+/)
      .slice(-6)
      .join(" "),
    6,
  );
  if (lead.split(/\s+/).length >= 2) return finish(rangeSuffix(lead, hit.role));
  return finish(rangeSuffix(TYPE_DEFAULT_TITLE[type], hit.role));
}

function extractDates(ctx: Ctx): { dates: ExtractedDate[]; bySegment: Map<number, ExtractedDate[]> } {
  const dates: ExtractedDate[] = [];
  const bySegment = new Map<number, ExtractedDate[]>();
  for (const seg of ctx.segments) {
    if (seg.kind === "heading" && !/\d{4}/.test(seg.text)) continue;
    for (const hit of ctx.hits.get(seg.index) ?? []) {
      if (ctx.issue && ctx.issue.segment === seg.index && ctx.issue.start === hit.start) continue;
      const type = classifyDate(seg.text, `${seg.section ?? ""} ${ctx.title}`, hit.preposition);
      const title = dateTitle(ctx, seg, hit, type);
      const uncertain = hit.relative || hit.yearInferred || hit.numericAmbiguous || hit.iso === null;
      const confidence: Confidence = hit.relative || hit.iso === null ? "low" : uncertain ? "medium" : "high";
      const item: ExtractedDate = {
        id: uid("date"),
        title,
        originalExpression: hit.expression,
        normalisedDate: hit.iso,
        type,
        confidence,
        requiresConfirmation: uncertain,
        reason: uncertain ? hit.reason : null,
        source: sourceFor(ctx, seg, hit),
      };
      const dup = dates.find(
        (d) =>
          (d.normalisedDate ?? d.originalExpression) === (item.normalisedDate ?? item.originalExpression) &&
          (d.title === item.title || tokenOverlap(d.title, item.title) >= 0.6),
      );
      if (dup) continue;
      dates.push(item);
      bySegment.set(seg.index, [...(bySegment.get(seg.index) ?? []), item]);
      if (dates.length >= 40) return { dates, bySegment };
    }
  }
  return { dates, bySegment };
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

const PARTICIPLES: Record<string, string> = {
  paid: "pay", submitted: "submit", completed: "complete", uploaded: "upload", filled: "fill",
  attached: "attach", carried: "carry", brought: "bring", signed: "sign", obtained: "obtain",
  made: "make", done: "do", returned: "return", deposited: "deposit", collected: "collect",
  sent: "send", produced: "produce", presented: "present", reported: "report",
  downloaded: "download", registered: "register", followed: "follow", emailed: "email",
  "e-mailed": "email", printed: "print", enclosed: "enclose", verified: "verify",
  updated: "update", renewed: "renew", cleared: "clear", worn: "wear", kept: "keep",
  switched: "switch", taken: "take", given: "give", shown: "show", handed: "hand",
  read: "read", checked: "check", booked: "book", filed: "file", forwarded: "forward",
  attested: "attest", affixed: "affix", mentioned: "mention", written: "write",
  typed: "type", bound: "bind", addressed: "address", dropped: "drop", placed: "place",
  approved: "get approval for", countersigned: "get countersigned", accompanied: "include",
  received: "submit", routed: "route", stated: "state", seated: "be seated",
  present: "be present", available: "be available",
};

function baseVerb(participle: string): string | null {
  const p = participle.toLowerCase();
  if (PARTICIPLES[p]) return PARTICIPLES[p]!;
  if (!/ed$/.test(p) || p.length < 5) return null;
  if (/ied$/.test(p)) return p.replace(/ied$/, "y");
  if (/([bdgklmnprt])\1ed$/.test(p)) return p.slice(0, -3);
  const base = p.slice(0, -2);
  if (/[aeiou]{2}[a-z]$/.test(base)) return base;
  if (/(?:at|iz|is|ur|iv|lud|vid|ov|ag|ir|nc|rg|dg|pl|bl|ct|tl)$/.test(base)) return `${base}e`;
  return base;
}

function leadComplement(rest: string): string {
  const particle = /^(off|on|in|out|up|online|offline|in\s+person|physically|personally)\b/i.exec(rest);
  if (particle) return particle[1]!.toLowerCase();
  const prep =
    /^(as|to|at|via|through|in)\s+((?:\S+\s+){0,4}?\S+?)(?=\s+(?:along|with|and|before|by|on\s+or|no\s+later|latest|within|failing|so|which|after)\b|[,.;]|$)/i.exec(
      rest,
    );
  if (prep) return `${prep[1]!.toLowerCase()} ${prep[2]}`.replace(/[,.;:]$/, "");
  return "";
}

const ACTION_STOP =
  /\s(?:within|failing|otherwise|so\s+that|in\s+order\s+to|as\s+per|at\s+least|latest\s+by|no\s+later\s+than|not\s+later\s+than|on\s+or\s+before|during|while|which|who|where|unless|if|except|positively|without\s+fail|well\s+in\s+advance)\b|[,;]|:(?!\d)|\.(?:\s|$)/i;

function trimAction(rest: string, restOffset: number, hits: DateHit[]): string {
  let end = rest.length;
  for (const hit of hits) {
    const prepLen = hit.expression.length - (hit.end - hit.start);
    const at = hit.start - restOffset - Math.max(0, prepLen);
    if (at > 0 && at < end) end = at;
  }
  const stop = ACTION_STOP.exec(rest.slice(0, end));
  if (stop && stop.index > 0) end = Math.min(end, stop.index);
  let action = rest.slice(0, end);
  action = action.replace(/\b(?:their|your|his\s+or\s+her|his\/her)\s+/gi, "");
  return cleanPhrase(action, 10);
}

const CONDITIONAL_SUFFIX = " (if it applies to you)";

interface TaskDraft {
  seg: Segment;
  title: string;
  description: string;
  conditional: boolean;
  dueIso: string | null;
  dueUncertain: boolean;
  priorityHint: number;
}

function listItems(ctx: Ctx, intro: Segment): Segment[] {
  return ctx.segments.filter((s) => s.listIntro === intro.index);
}

function itemTitle(text: string): string {
  let t = text.replace(/\s*\([^)]*\)\s*/g, " ").replace(/[.;,]+$/, "");
  t = t.replace(
    /^(?:one|two|three|four|five|six|a|an|\d+)\s+(?:(?:self-?)?attested\s+|recent\s+|original\s+|printed\s+)?(?:cop(?:y|ies)|sets?|nos\.?)?\s*(?:of\s+)?/i,
    "",
  );
  return capitalise(cleanPhrase(t, 8));
}

function draftTask(ctx: Ctx, seg: Segment): TaskDraft | null {
  if (seg.kind === "heading") return null;
  const text = seg.text;
  if (NEGATIVE.test(text)) return null;
  const hits = ctx.hits.get(seg.index) ?? [];
  let action = "";
  let conditional = false;

  const ob = OBLIGATION.exec(text);
  if (ob) {
    const subject = text.slice(0, ob.index).trim();
    const marker = (ob[1] ?? "").toLowerCase();
    const restOffset = ob.index + ob[0].length;
    const adverb = /^(?:also|compulsorily|mandatorily|strictly|positively|necessarily|personally|duly|immediately|promptly|carefully|properly|only)\s+/i.exec(
      text.slice(restOffset),
    );
    const offset = restOffset + (adverb?.[0].length ?? 0);
    const rest = text.slice(offset);
    conditional =
      /\b(?:with|who|whose|having|whoever|those|if|in\s+case|interested)\b/i.test(subject) ||
      /^(?:if|in\s+case|where|those)\b/i.test(text);

    const passive = /^be\s+([\w-]+)\s*(.*)$/i.exec(rest);
    if (passive) {
      const verb = baseVerb(passive[1] ?? "");
      if (!verb) return null;
      if (ACTOR.test(subject) && !/\b(?:fee|form|report|document|certificate|assignment|application)s?\b/i.test(subject)) {
        // "Candidates must be seated 15 minutes before…" → "Be seated 15 minutes before…"
        if (!/^be\s/.test(verb)) return null;
        action = `${verb} ${trimAction(passive[2] ?? "", offset + rest.length - (passive[2] ?? "").length, hits)}`.trim();
      } else {
        const subj = subjectOf(subject.replace(/\s+(?:and|but|which|that|so)$/i, ""), 6);
        if (!subj || /^(?:it|this|that|these|those|they)$/i.test(subj)) return null;
        const money = (ctx.money.get(seg.index) ?? [])[0];
        const moneyNote = money && /pay|deposit|remit/.test(verb) ? ` (${money.symbol}${money.amount})` : "";
        const complement = leadComplement(passive[2] ?? "");
        action = `${verb} ${lowerFirst(subj)}${complement ? ` ${complement}` : ""}${moneyNote}`;
      }
    } else {
      const soft = /^(?:please|kindly|ensure|make\s+sure)/.test(marker);
      if (!soft && subject && !ACTOR.test(subject)) return null;
      if (STATE_VERB.test(rest)) return null;
      action = trimAction(rest, offset, hits);
    }
  } else if (IMPERATIVE.test(text)) {
    action = trimAction(text, 0, hits);
  } else {
    return null;
  }

  // "…students must carry:" followed by a list.
  if (/:\s*$/.test(text)) {
    const items = listItems(ctx, seg).map((s) => itemTitle(s.text)).filter(Boolean);
    if (items.length > 0) {
      const verb = action.split(/\s+/)[0] ?? "Bring";
      const named =
        items.length <= 3
          ? joinList(items.map(lowerFirst))
          : `${items.slice(0, 2).map(lowerFirst).join(", ")} and ${items.length - 2} more`;
      action = `${verb} ${named}`;
    }
  }

  if (!action || action.split(/\s+/).length < 2) return null;

  // Due date: a deadline-style date in the sentence, else inherited from context.
  const withIso = hits.filter((h) => h.iso && h.role !== "end");
  let due =
    withIso.find((h) => h.preposition && /before|by|than|until|till|on/.test(h.preposition)) ?? withIso[0] ?? null;
  let dueIso = due?.iso ?? null;
  let dueUncertain = due ? due.yearInferred || due.numericAmbiguous : hits.some((h) => h.relative);

  if (!dueIso && /\b(?:day|date)\s+of\s+(?:the\s+)?(?:exam\w*|tests?|assessments?)|\bexam(?:ination)?\s+day\b/i.test(text)) {
    const examStart = [...ctx.hits.entries()]
      .flatMap(([i, hs]) => hs.map((h) => ({ i, h })))
      .filter(({ i, h }) => h.iso && /exam|test|assessment/i.test(ctx.segments[i]?.text ?? ""))
      .map(({ h }) => h.iso!)
      .sort()[0];
    if (examStart) dueIso = examStart;
  }
  if (!dueIso && !due) {
    const prev = ctx.segments[seg.index - 1];
    if (prev && prev.block === seg.block) {
      const prevHits = (ctx.hits.get(prev.index) ?? []).filter((h) => h.iso);
      const object = action.replace(/^\S+\s+/, "").replace(/\([^)]*\)/g, "");
      if (prevHits.length === 1 && tokenOverlap(object, prev.text) >= 0.3) {
        due = prevHits[0]!;
        dueIso = due.iso;
        dueUncertain = due.yearInferred || due.numericAmbiguous;
      }
    }
  }

  let priorityHint = 0;
  if (/\b(strictly|mandatory|compulsor\w*|failing\s+which|without\s+fail|positively)\b/i.test(text)) priorityHint += 1;
  if (PENALTY.test(text)) priorityHint += 1;
  if (/\b(may|optional|if\s+you\s+wish|advised|encouraged|recommended)\b/i.test(text) && !/\bmust\b/i.test(text)) priorityHint -= 1;

  let description = quoteWindow(text, 220);
  if (/:\s*$/.test(text)) {
    const items = listItems(ctx, seg).map((s) => s.text.replace(/[.;]+$/, ""));
    if (items.length) description = truncate(`${text.replace(/:\s*$/, "")}: ${items.join("; ")}.`, 260);
  }

  return {
    seg,
    title: truncate(capitalise(action), 90) + (conditional ? CONDITIONAL_SUFFIX : ""),
    description,
    conditional,
    dueIso,
    dueUncertain,
    priorityHint,
  };
}

function priorityFor(today: DateParts, dueIso: string | null, hint: number): Priority {
  const order: Priority[] = ["low", "medium", "high", "urgent"];
  let level = 1;
  const due = parseIsoParts(dueIso);
  if (due) {
    const days = daysBetweenParts(today, due);
    level = days < 0 ? 2 : days <= 3 ? 3 : days <= 10 ? 2 : 1;
  }
  level = Math.max(0, Math.min(3, level + (hint > 0 && level < 3 ? 1 : hint < 0 ? -1 : 0)));
  if (!due && level > 2) level = 2;
  return order[level]!;
}

/** Most tasks the offline reader suggests; past this, the user is told some were left out. */
export const MAX_OFFLINE_TASKS = 40;

function extractTasks(ctx: Ctx): SuggestedTask[] {
  const drafts: TaskDraft[] = [];
  for (const seg of ctx.segments) {
    if (seg.listIntro !== null && !hasObligation(seg.text)) continue;
    const draft = draftTask(ctx, seg);
    if (!draft) continue;
    const firstWord = (t: string) => (t.split(" ")[0] ?? "").toLowerCase();
    const dup = drafts.find(
      (d) =>
        tokenOverlap(d.title, draft.title) >= 0.75 ||
        (d.seg.block === draft.seg.block &&
          firstWord(d.title) === firstWord(draft.title) &&
          tokenOverlap(d.title, draft.title) >= 0.4),
    );
    if (dup) {
      if (!dup.dueIso && draft.dueIso) dup.dueIso = draft.dueIso;
      if (!dup.description.includes(draft.seg.text)) {
        dup.description = truncate(`${dup.description} ${draft.seg.text}`, 300);
      }
      continue;
    }
    drafts.push(draft);
    if (drafts.length >= MAX_OFFLINE_TASKS) {
      ctx.tasksTruncated = true;
      break;
    }
  }
  return drafts.map((d) => ({
    id: uid("suggest"),
    title: d.title,
    description: d.description,
    priority: priorityFor(ctx.today, d.dueIso, d.priorityHint),
    dueDate: d.dueIso,
    requiresConfirmation: d.conditional || d.dueUncertain,
    source: sourceFor(ctx, d.seg),
  }));
}

// ---------------------------------------------------------------------------
// Fees
// ---------------------------------------------------------------------------

const FEE_NOUN = /\b(fee|fees|fine|penalty|charges?|deposit|cost|dues|amount|fare|price|refund|scholarship|stipend)\b/gi;
const LABEL_STOP = /^(?:the|a|an|of|is|are|will|shall|must|and|or|to|for|be|by|with|this|that|any|all|per|which|in|on|at|as)$/i;

function feeLabel(text: string, hit: MoneyHit, section: string | null): string {
  let best: { index: number; noun: string } | null = null;
  FEE_NOUN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = FEE_NOUN.exec(text))) {
    const dist = Math.abs(m.index - hit.start);
    if (!best || dist < Math.abs(best.index - hit.start)) best = { index: m.index, noun: m[1]!.toLowerCase() };
  }
  if (best) {
    const before = text.slice(0, best.index).trim().split(/\s+/);
    const words: string[] = [];
    for (let i = before.length - 1; i >= 0 && words.length < 3; i--) {
      const w = (before[i] ?? "").replace(/[^\p{L}\p{N}-]/gu, "");
      if (!w || LABEL_STOP.test(w) || /^\d/.test(w) || /[₹$£€]/.test(before[i] ?? "")) break;
      words.unshift(w);
    }
    if (words.length) return capitalise(`${words.join(" ")} ${best.noun}`);
    // Bare "penalty" → use the sentence subject: "Late submissions will incur a penalty" → "Late submission penalty".
    const subject = /^(.+?)\s+(?:will|shall|is|are|must|may|would|can|incur|attract)\b/i.exec(text)?.[1];
    if (subject) {
      const s = cleanPhrase(subject, 3).split(/\s+/);
      if (s.length && s.length <= 3 && !/^(?:it|this|there)$/i.test(s[0] ?? "")) {
        s[s.length - 1] = singularise(s[s.length - 1] ?? "");
        return capitalise(`${s.join(" ")} ${best.noun}`);
      }
    }
    return capitalise(best.noun);
  }
  if (section && !isGenericHeading(section)) return `${cleanPhrase(cleanHeading(section), 5)} amount`;
  return "Amount";
}

function extractFees(ctx: Ctx): FeeItem[] {
  const fees: FeeItem[] = [];
  for (const seg of ctx.segments) {
    for (const hit of ctx.money.get(seg.index) ?? []) {
      const text = seg.text;
      const label = feeLabel(text, hit, seg.section);
      const late = /\b(late|penalt\w*|fine(?:d)?\b|delay\w*|after\s+the\s+(?:due|last)\s+date)\b/i.test(text);
      const after = text.slice(hit.end);
      const unit = /^\s*(?:\/-)?\s*(?:per|\/|a|each)\s+(day|week|month|semester|subject|paper|course|attempt|copy|page|hour|year|annum|credit|student|candidate)\b/i.exec(after)?.[1];
      const hits = (ctx.hits.get(seg.index) ?? []).filter((h) => h.iso && h.role !== "end");
      let dueIso = late ? null : (hits[0]?.iso ?? null);
      if (!dueIso && !late) {
        const prev = ctx.segments[seg.index - 1];
        const prevHits = prev && prev.block === seg.block ? (ctx.hits.get(prev.index) ?? []).filter((h) => h.iso) : [];
        if (prev && prevHits.length === 1 && tokenOverlap(label, prev.text) >= 0.3) dueIso = prevHits[0]!.iso;
      }
      const section = usefulSection(ctx, seg.section);
      const item: FeeItem = {
        id: uid("fee"),
        label,
        amount: hit.amount,
        currency: hit.symbol,
        reason: late
          ? unit
            ? `Charged per ${unit} of delay`
            : "Charged for late action"
          : unit
            ? `Per ${unit}${section ? ` · ${section}` : ""}`
            : section,
        dueDate: dueIso,
        lateFee: late ? `${hit.symbol}${hit.amount}${unit ? ` per ${unit}` : ""}` : null,
        source: sourceFor(ctx, seg, hit),
      };
      if (fees.some((f) => f.amount === item.amount && f.currency === item.currency && tokenOverlap(f.label, item.label) >= 0.5)) continue;
      fees.push(item);
      if (fees.length >= 15) return fees;
    }
  }
  return fees;
}

// ---------------------------------------------------------------------------
// Required documents, eligibility
// ---------------------------------------------------------------------------

const DOC_INTRO =
  /\b(carry|bring|attach|enclose|submit|produce|upload|present|keep|following\s+documents|documents?\s+(?:required|needed|to\s+be)|required\s+documents|checklist|enclosures?)\b/i;
const DOC_SECTION = /document|requirement|what\s+to\s+bring|checklist|enclosure|annexure/i;
const DOC_NOUNS =
  "cards?|tickets?|certificates?|marksheets?|mark\\s?sheets?|transcripts?|photographs?|photos?|receipts?|forms?|letters?|proofs?|passports?|aadhaar|undertakings?|statements?|documents?|id";
const DOC_ITEM = `(?:(?:self-?)?attested\\s+|scanned\\s+|original\\s+|printed\\s+|written\\s+|signed\\s+)?(?:cop(?:y|ies)\\s+of\\s+(?:the\\s+|your\\s+|their\\s+)?)?(?:[\\w'-]+\\s+){0,4}?(?:${DOC_NOUNS})\\b`;
const DOC_NOUN = new RegExp(
  `\\b(?:attach|enclose|carry|bring|upload|submit|produce|present)\\s+(?:a\\s+|an\\s+|the\\s+|your\\s+|their\\s+|one\\s+|two\\s+)?(${DOC_ITEM}(?:\\s*(?:,|and|&)\\s*(?:a\\s+|an\\s+|the\\s+|your\\s+|their\\s+)?${DOC_ITEM})*)`,
  "gi",
);

function extractRequiredDocuments(ctx: Ctx): RequiredDocumentItem[] {
  const out: RequiredDocumentItem[] = [];
  const add = (title: string, description: string, seg: Segment) => {
    if (!title || title.length < 3) return;
    if (out.some((o) => tokenOverlap(o.title, title) >= 0.8)) return;
    out.push({ id: uid("req"), title, description, source: sourceFor(ctx, seg) });
  };

  for (const seg of ctx.segments) {
    if (seg.listIntro === null) continue;
    const intro = ctx.segments[seg.listIntro];
    if (!intro) continue;
    if (!DOC_INTRO.test(intro.text) && !DOC_SECTION.test(intro.text) && !DOC_SECTION.test(seg.section ?? "")) continue;
    if (hasObligation(seg.text) && seg.text.split(/\s+/).length > 8) continue;
    const paren = /\(([^)]+)\)/.exec(seg.text)?.[1];
    const title = itemTitle(seg.text);
    const description = paren
      ? `${capitalise(paren.trim())}.`
      : title.toLowerCase() !== seg.text.replace(/[.;]+$/, "").toLowerCase()
        ? seg.text
        : intro.kind === "heading"
          ? ""
          : `Listed under: “${truncate(intro.text.replace(/:\s*$/, "").trim(), 120)}”`;
    add(title, description, seg);
    if (out.length >= 14) return out;
  }

  for (const seg of ctx.segments) {
    if (/:\s*$/.test(seg.text)) continue;
    DOC_NOUN.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = DOC_NOUN.exec(seg.text))) {
      const phrase = (m[1] ?? "").split(/\s*(?:,|\band\b|&)\s*/);
      for (const part of phrase) add(itemTitle(part), quoteWindow(seg.text, 180), seg);
    }
    if (out.length >= 14) break;
  }
  return out;
}

function eligibilityTitle(text: string): string {
  const noun = /\b(attendance|marks|aggregate|cgpa|sgpa|gpa|score|percentage|credits?)\b/i.exec(text)?.[1]?.toLowerCase();
  const range = /\bbetween\s+(\d+(?:\.\d+)?\s?%)\s+and\s+(\d+(?:\.\d+)?\s?%)/i.exec(text);
  if (range) return `${range[1]}–${range[2]} ${noun ?? "range"} rule`;
  const min = /\b(?:minimum|at\s+least|not\s+less\s+than)\s+(?:of\s+)?(\d+(?:\.\d+)?\s?%)/i.exec(text);
  if (min) return `Minimum ${min[1]} ${noun ?? "required"}`;
  const gpa = /\b(c?gpa|sgpa)\s+(?:of\s+)?(?:at\s+least\s+|minimum\s+(?:of\s+)?)?(\d+(?:\.\d+)?)/i.exec(text);
  if (gpa) return `Minimum ${gpa[1]!.toUpperCase()} ${gpa[2]}`;
  const passed = /\bmust\s+have\s+(passed|completed|cleared|secured|obtained)\s+(.+?)(?:[,.;]|$)/i.exec(text);
  if (passed) return capitalise(`must have ${passed[1]} ${cleanPhrase(passed[2] ?? "", 5)}`);
  const notEligible = /^(.+?)\s+(?:will|shall|are|is)\s+not\s+(?:be\s+)?eligible\b/i.exec(text);
  if (notEligible) return truncate(`Not eligible: ${lowerFirst(cleanPhrase(notEligible[1] ?? "", 6))}`, 70);
  if (/\bdetained\b|\bshortage\b/i.test(text)) return "When you are not eligible";
  return "Eligibility requirement";
}

function extractEligibility(ctx: Ctx): EligibilityItem[] {
  const out: EligibilityItem[] = [];
  for (const seg of ctx.segments) {
    if (seg.kind === "heading" || !ELIGIBILITY.test(seg.text)) continue;
    const title = eligibilityTitle(seg.text);
    if (out.some((o) => o.title === title && tokenOverlap(o.description, seg.text) >= 0.6)) continue;
    out.push({ id: uid("elig"), title, description: quoteWindow(seg.text, 220), source: sourceFor(ctx, seg) });
    if (out.length >= 8) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Attention items
// ---------------------------------------------------------------------------

function ruleTitle(text: string, fees: FeeItem[], quote: string): { title: string; severity: Confidence } | null {
  const prohibited = /^(?:\d+[.)]\s*)?(.+?)\s+(?:is|are)\s+(?:strictly\s+)?(prohibited|not\s+allowed|not\s+permitted|banned|forbidden)\b/i.exec(text);
  if (prohibited) {
    const what = subjectOf(prohibited[1] ?? "", 6);
    const word = /prohibited|banned|forbidden/i.test(prohibited[2] ?? "") ? "prohibited" : "not allowed";
    return { title: `${capitalise(what)} ${word}`, severity: PENALTY.test(text) ? "high" : "medium" };
  }
  const rejected = /^(?:\d+[.)]\s*)?(.+?)\s+(?:will|shall)\s+not\s+be\s+(accepted|entertained|considered|allowed|evaluated|graded)\b/i.exec(text);
  if (rejected) {
    const subject = (rejected[1] ?? "").split(/\s+(?:will|shall|must|may|would|can|is|are)\s+/)[0] ?? "";
    return { title: `${capitalise(subjectOf(subject, 6))} won't be ${rejected[2]?.toLowerCase()}`, severity: "high" };
  }
  const mustNot = /^(?:.+?)\s+(?:must|should|shall)\s+not\s+(.+?)(?:[,.;]|$)/i.exec(text);
  if (mustNot) {
    return {
      title: `Do not ${cleanPhrase((mustNot[1] ?? "").replace(/\b(?:their|your)\s+/gi, ""), 7)}`,
      severity: PENALTY.test(text) ? "high" : "medium",
    };
  }
  if (!PENALTY.test(text)) return null;
  const kind = PENALTY.exec(text)?.[1]?.toLowerCase() ?? "";
  const fee = fees.find((f) => f.lateFee && f.source.quote === quote);
  const title = fee
    ? `${fee.label}: ${fee.lateFee}`
    : /lose/.test(kind)
      ? `Marks lost: ${kind.replace(/^lose\s+/, "")}`
      : /disqualif|debar/.test(kind)
        ? "Risk of disqualification"
        : /absent/.test(kind)
          ? "You could be marked absent"
          : /deduct|zero/.test(kind)
            ? "Marks can be deducted"
            : /penalt|fine|late/.test(kind)
              ? "Penalty for missing this"
              : /reported|disciplinary/.test(kind)
                ? "Disciplinary action possible"
                : "Consequence if you miss this";
  return { title, severity: /disqualif|debar|absent|zero/.test(kind) ? "high" : "medium" };
}

function extractAttention(
  ctx: Ctx,
  dates: ExtractedDate[],
  tasks: SuggestedTask[],
  fees: FeeItem[],
): AttentionItem[] {
  const out: AttentionItem[] = [];
  const seen = new Set<string>();
  const add = (item: Omit<AttentionItem, "id">, key: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ id: uid("attn"), ...item, title: truncate(item.title, 90) });
  };

  for (const seg of ctx.segments) {
    if (seg.kind === "heading") continue;
    const text = seg.text;
    const source = sourceFor(ctx, seg);

    const change = SUPERSEDE.exec(text);
    if (change) {
      add(
        {
          title: "This document changes earlier instructions",
          description: `It mentions a change (“${change[1]?.toLowerCase()}”). Follow this version over any older notice on the same topic.`,
          severity: "high",
          source,
        },
        "change",
      );
    }

    const rule = ruleTitle(text, fees, source.quote);
    if (rule) add({ ...rule, description: quoteWindow(text, 200), source }, `rule:${seg.index}`);
  }

  for (const d of dates) {
    if (!d.requiresConfirmation) continue;
    const relative = d.normalisedDate === null;
    add(
      {
        title: relative ? `No exact date: ${d.title}` : `Check the date: ${d.title}`,
        description: d.reason ?? "This date could not be confirmed from the text.",
        severity: relative ? "low" : "medium",
        source: d.source,
      },
      `date:${d.source.quote}:${d.originalExpression}`,
    );
  }

  for (const t of tasks) {
    if (!t.title.endsWith(CONDITIONAL_SUFFIX)) continue;
    const ob = OBLIGATION.exec(t.source.quote);
    const who = ob ? cleanPhrase(t.source.quote.slice(0, ob.index), 12) : "";
    const action = t.title.slice(0, -CONDITIONAL_SUFFIX.length).trim();
    add(
      {
        title: who ? `Only for ${lowerFirst(who)}` : "Applies only to some students",
        description: `“${action}” is addressed to a specific group. Check whether it applies to you before acting on it.`,
        severity: "medium",
        source: t.source,
      },
      `cond:${t.source.quote}`,
    );
  }

  const rank: Record<Confidence, number> = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]).slice(0, 12);
}

// ---------------------------------------------------------------------------
// Important information + summary
// ---------------------------------------------------------------------------

const INFO_CATEGORIES: [string, RegExp][] = [
  ["Eligibility", /\b(eligib\w*|attendance|criteria|qualif\w*)\b/i],
  ["Registration", /\b(regist\w*|enrol\w*|portal|apply|application|admission|renewal)\b/i],
  ["Fees", /\b(fees?|payment|pay|₹|rs\.?|refund|fine)\b/i],
  ["Examination", /\b(exam\w*|assessment|tests?|hall\s+ticket|papers?|viva|quiz)\b/i],
  ["Submission", /\b(submi\w*|assignment|upload|deadline|deliverables?)\b/i],
  ["Results", /\b(results|result\s+(?:declaration|will)|marks|grades?|grading|re-?evaluation|scores?)\b/i],
  ["Rules", /\b(prohibited|not\s+allowed|must\s+not|strictly|penalt\w*|discipline|disciplinary|plagiarism|integrity)\b/i],
  ["Schedule", /\b(schedule|time\s?table|timings?|held)\b/i],
];

function infoCategory(text: string, section: string | null): string {
  const t = `${section && !isGenericHeading(section) ? section : ""} ${text}`;
  return INFO_CATEGORIES.find(([, re]) => re.test(t))?.[0] ?? "General";
}

function simplify(text: string): string {
  return capitalise(
    text
      // Flattened PDF headers: "…CIRCULAR No. X Date: … Sub: Sports Meet The meet will…" → "The meet will…"
      .replace(/^.{0,200}?\b(?:[Ss]ub(?:ject)?|SUB(?:JECT)?)\s*[:.-]\s*.{4,90}?\s+(?=(?:The|This|All|Students)\s)/, "")
      .replace(
        /^(?:this\s+is\s+to\s+(?:inform|notify)\s+(?:all\s+)?(?:the\s+)?(?:students|candidates)?\s*(?:that\s+)?|it\s+is\s+(?:hereby\s+)?(?:notified|informed)\s+(?:to\s+all\s+(?:the\s+)?students\s+)?that\s+|(?:all\s+)?(?:the\s+)?(?:[\w-]+\s+){0,2}(?:students|residents|candidates)\s+are\s+(?:hereby\s+)?informed\s+that\s+|please\s+note\s+that\s+)/i,
        "",
      )
      .trim(),
  );
}

/** A short headline for a sentence, reusing the specialised extractors. */
function headline(ctx: Ctx, seg: Segment, fees: FeeItem[], dateTitles: string[]): string {
  const money = ctx.money.get(seg.index)?.[0];
  if (money) return feeLabel(seg.text, money, seg.section);
  if (ELIGIBILITY.test(seg.text)) {
    const t = eligibilityTitle(seg.text);
    if (t !== "Eligibility requirement") return t;
  }
  const rule = ruleTitle(seg.text, fees, sourceFor(ctx, seg).quote);
  if (rule) return rule.title;
  if (dateTitles[0]) return dateTitles[0];
  const task = draftTask(ctx, seg);
  if (task) return task.title.replace(CONDITIONAL_SUFFIX, "");
  const words = simplify(seg.text).replace(/[.;:]+$/, "").split(/\s+/);
  return capitalise(cleanPhrase(words.slice(0, 8).join(" "), 8)) + (words.length > 8 ? "…" : "");
}

function extractImportantInfo(
  ctx: Ctx,
  datesBySegment: Map<number, ExtractedDate[]>,
  fees: FeeItem[],
): ImportantInfo[] {
  const scored = ctx.segments
    .filter((s) => s.kind === "sentence" || s.kind === "bullet" || s.kind === "field")
    .filter((s) => !(ctx.issue?.segment === s.index && s.text.length < 60))
    .filter((s) => s.text.length >= 25 && s.listIntro === null && !CONTACT_DETAIL.test(s.text) && !/\|/.test(s.text))
    .map((s) => {
      let score = 0;
      if ((ctx.hits.get(s.index) ?? []).length) score += 2;
      if ((ctx.money.get(s.index) ?? []).length) score += 2;
      if (hasObligation(s.text)) score += 1.5;
      if (ELIGIBILITY.test(s.text)) score += 1.5;
      if (NEGATIVE.test(s.text) || PENALTY.test(s.text)) score += 1;
      if (s.text.length >= 40 && s.text.length <= 320) score += 0.5;
      if (/^(?:to\s+all|dear|sir|madam|regards|sincerely|yours|ref\b|circular\s+no)/i.test(s.text)) score -= 3;
      return { s, score };
    })
    .filter((x) => x.score >= 1.5);

  // Best sentence per section first, then the strongest of the rest.
  const picked = new Map<number, Segment>();
  const bestPerSection = new Map<string, { s: Segment; score: number }>();
  for (const x of scored) {
    const key = usefulSection(ctx, x.s.section) ?? `__${x.s.block}`;
    const cur = bestPerSection.get(key);
    if (!cur || x.score > cur.score) bestPerSection.set(key, x);
  }
  for (const x of [...bestPerSection.values()].sort((a, b) => b.score - a.score).slice(0, 8)) picked.set(x.s.index, x.s);
  for (const x of [...scored].sort((a, b) => b.score - a.score)) {
    if (picked.size >= 8) break;
    picked.set(x.s.index, x.s);
  }

  const usedTitles = new Set<string>();
  const items: ImportantInfo[] = [];
  for (const seg of [...picked.values()].sort((a, b) => a.index - b.index)) {
    const heading = usefulSection(ctx, seg.section);
    let title = heading && !usedTitles.has(heading) ? titleCase(heading) : "";
    if (!title) {
      title = headline(ctx, seg, fees, (datesBySegment.get(seg.index) ?? []).map((d) => d.title));
      if (usedTitles.has(title)) title = `${title} (${items.length + 1})`;
    }
    usedTitles.add(heading ?? title);
    usedTitles.add(title);
    const listed = /:\s*$/.test(seg.text) ? listItems(ctx, seg).map((s) => s.text.replace(/[.;]+$/, "")) : [];
    items.push({
      id: uid("info"),
      title: truncate(title, 80),
      description: truncate(listed.length ? `${simplify(seg.text)} ${listed.join("; ")}.` : simplify(seg.text), 230),
      category: infoCategory(seg.text, seg.section),
      source: sourceFor(ctx, seg),
    });
  }

  // Timetable rows collapse into one schedule item instead of one card per row.
  const rows = ctx.segments.filter((s) => /\|/.test(s.text) && datesBySegment.get(s.index)?.some((d) => d.normalisedDate));
  if (rows.length >= 2) {
    const entries = rows
      .flatMap((s) => datesBySegment.get(s.index) ?? [])
      .filter((d) => d.normalisedDate)
      .map((d) => `${d.title} (${shortIso(d.normalisedDate!)})`);
    items.unshift({
      id: uid("info"),
      title: "Timetable",
      description: truncate(`${entries.length} entries: ${entries.join("; ")}.`, 260),
      category: "Schedule",
      source: sourceFor(ctx, rows[0]!),
    });
  }

  const contacts = ctx.segments.filter((s) => s.kind !== "heading" && CONTACT_LINE.test(s.text));
  if (contacts.length) {
    items.push({
      id: uid("info"),
      title: "Contact details",
      description: truncate(contacts.slice(0, 4).map((s) => s.text.replace(/\.$/, "")).join(" · "), 260),
      category: "Contact",
      source: sourceFor(ctx, contacts[0]!),
    });
  }
  return items.slice(0, 9);
}

const CATEGORY_NOUN: Record<DocumentCategory, string> = {
  notice: "notice",
  syllabus: "syllabus",
  assignment: "assignment brief",
  exam_timetable: "exam timetable",
  registration: "registration notice",
  other: "document",
};

function buildSummary(
  ctx: Ctx,
  category: DocumentCategory,
  dates: ExtractedDate[],
  tasks: SuggestedTask[],
  fees: FeeItem[],
  attention: AttentionItem[],
  required: RequiredDocumentItem[],
  eligibility: EligibilityItem[],
): string {
  const parts: string[] = [];
  const lead = ctx.segments.find(
    (s) =>
      s.kind === "sentence" &&
      s.index < 30 &&
      s.text.length >= 40 &&
      s.text.length <= 320 &&
      (/\b(this\s+(?:notice|circular|document|announcement|memo|letter|syllabus|notification|brief|assignment|timetable|project|course)|is\s+hereby|are\s+hereby|are\s+(?:hereby\s+)?informed|is\s+to\s+inform|hereby\s+notified|in\s+this\s+(?:project|assignment|course)|provides|outlines|describes)\b/i.test(s.text) ||
        SUPERSEDE.test(s.text)),
  );

  const dated = dates
    .filter((d) => d.normalisedDate)
    .sort((a, b) => (a.normalisedDate! < b.normalisedDate! ? -1 : 1));
  const exams = dated.filter((d) => d.type === "examination");

  if (lead) {
    parts.push(simplify(lead.text).replace(/([^.!?])$/, "$1."));
  } else {
    const aspects = [
      exams.length >= 3
        ? `${exams.length} exam dates from ${shortIso(exams[0]!.normalisedDate!)} to ${shortIso(exams[exams.length - 1]!.normalisedDate!)}`
        : dates.length
          ? "key dates"
          : "",
      tasks.length ? "what you need to do" : "",
      fees.length ? "fees and payments" : "",
      required.length ? "documents to bring" : "",
      eligibility.length ? "eligibility rules" : "",
      attention.some((a) => /prohibited|not allowed|do not/i.test(a.title)) ? "rules to follow" : "",
    ].filter(Boolean);
    const noun = CATEGORY_NOUN[category];
    const article = /^[aeiou]/i.test(noun) ? "an" : "a";
    const subject = ctx.title && !/^untitled/i.test(ctx.title) ? `“${ctx.title}” is ${article} ${noun}` : `This ${noun}`;
    parts.push(
      `${subject}${ctx.organisation ? ` from ${ctx.organisation}` : ""}${aspects.length ? `. It covers ${joinList(aspects)}` : ""}.`,
    );
  }

  const upcoming = dated.slice(0, 3);
  if (upcoming.length) {
    parts.push(`Key dates: ${upcoming.map((d) => `${d.title} (${shortIso(d.normalisedDate!)})`).join("; ")}.`);
  }
  const counts = [
    tasks.length && `${tasks.length} action${tasks.length === 1 ? "" : "s"} to take`,
    fees.length && `${fees.length} fee${fees.length === 1 ? "" : "s"}`,
    required.length && `${required.length} document${required.length === 1 ? "" : "s"} to bring`,
    attention.length && `${attention.length} point${attention.length === 1 ? "" : "s"} to double-check`,
  ].filter((x): x is string => Boolean(x));
  if (counts.length) parts.push(`NoticePilot found ${joinList(counts)}.`);
  return parts.join(" ");
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

const ISSUE_LABEL = /(?:^|\b)(?:date(?:d)?(?:\s+of\s+(?:issue|notice))?|issue\s+date|issued\s+on|released)\s*[:.-]?\s*$/i;

/**
 * True when most letters in the text are not Latin script (e.g. a notice in
 * Hindi or Tamil). Short texts are not judged.
 */
export function mostlyNotEnglish(chunks: TextChunk[]): boolean {
  let letters = 0;
  let latin = 0;
  for (const c of chunks) {
    for (const ch of c.text) {
      if (/\p{L}/u.test(ch)) {
        letters++;
        if (/[A-Za-z]/.test(ch)) latin++;
      }
    }
  }
  return letters >= 200 && latin / letters < 0.6;
}

export function analyzeOffline(
  input: OfflineAnalyzeInput,
  options: OfflineAnalyzeOptions = {},
): AnalysisResult {
  const chunks = [...input.chunks].sort((a, b) => a.order - b.order);
  const segments = segmentChunks(chunks);
  const dayFirst = options.dayFirst ?? true;

  // Pass 1: explicit dates only, to learn the document's year and issue date.
  const firstPass: DateContext = { docYear: null, issueIso: null, dayFirst };
  const years = new Map<number, number>();
  let issue: IssueRef | null = null;
  for (const seg of segments) {
    const hits = findDates(seg.text, firstPass);
    for (const h of hits) if (h.explicitYear) years.set(h.explicitYear, (years.get(h.explicitYear) ?? 0) + 1);
    if (issue === null && seg.index < 20) {
      for (const h of hits) {
        if (!h.iso || !h.explicitYear || h.role !== "single") continue;
        const labelled = ISSUE_LABEL.test(seg.text.slice(Math.max(0, h.start - 30), h.start));
        const bare = seg.text.length <= 40 && hits.length === 1 && seg.index < 8 && !/\b(?:due|deadline|last)\b/i.test(seg.text);
        if (labelled || bare) {
          issue = { segment: seg.index, start: h.start, iso: h.iso };
          break;
        }
      }
    }
  }
  const docYear = [...years.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const dateCtx: DateContext = { docYear, issueIso: issue?.iso ?? null, dayFirst };

  const hits = new Map<number, DateHit[]>();
  const money = new Map<number, MoneyHit[]>();
  for (const seg of segments) {
    const h = findDates(seg.text, dateCtx);
    if (h.length) hits.set(seg.index, h);
    const mo = findMoney(seg.text);
    if (mo.length) money.set(seg.index, mo);
  }

  const organisation = findOrganisation(segments, input.metadata);
  const title = findTitle(segments, organisation, input.metadata, input.fileName);
  const today = datePartsInTimezone(options.now ?? new Date(), options.timezone ?? "UTC");

  const ctx: Ctx = {
    segments,
    norm: normalisedChunks(chunks),
    format: input.format,
    hits,
    money,
    today,
    title,
    organisation,
    issue,
  };

  const { dates, bySegment } = extractDates(ctx);
  const tasks = extractTasks(ctx);
  const fees = extractFees(ctx);
  const requiredDocuments = extractRequiredDocuments(ctx);
  const eligibility = extractEligibility(ctx);
  const attentionItems = extractAttention(ctx, dates, tasks, fees);
  const first = segments[0];
  if (first && ctx.tasksTruncated) {
    attentionItems.unshift({
      id: uid("attn"),
      title: "More tasks than shown",
      description: `This document has more instructions than the offline reader lists (it stops at ${MAX_OFFLINE_TASKS}). Check the Source Document tab for the rest, or analyse it with AI.`,
      severity: "medium",
      source: sourceFor(ctx, first),
    });
  }
  const firstChunk = chunks.find((c) => c.text.trim());
  if (firstChunk && mostlyNotEnglish(chunks)) {
    // Non-Latin text yields few or no segments, so quote the start of the text directly.
    const opening = normaliseWhitespace(firstChunk.text).slice(0, 120);
    attentionItems.unshift({
      id: uid("attn"),
      title: "Document isn't mainly in English",
      description:
        "The offline reader understands English notices only, so it may have missed dates, fees and tasks written in another language. Analyse this document with AI (Gemini) for a full reading, and check the original.",
      severity: "high",
      source: {
        page: input.format === "pdf" ? firstChunk.page : null,
        section: null,
        quote: opening,
        verified: true,
      },
    });
  }
  const importantInformation = extractImportantInfo(ctx, bySegment, fees);
  const examDates = dates.filter((d) => d.type === "examination").length;
  const category = classifyCategory(segments, title, examDates);

  return {
    document: {
      title,
      category,
      organisation,
      issueDate: issue?.iso ?? null,
      summary: buildSummary(ctx, category, dates, tasks, fees, attentionItems, requiredDocuments, eligibility),
      audience: findAudience(segments),
    },
    importantInformation,
    dates,
    tasks,
    requiredDocuments,
    eligibility,
    fees,
    attentionItems,
    engine: "offline",
    engineNote: null,
  };
}
