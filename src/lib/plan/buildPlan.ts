import type { Priority, StoredDocument, Task } from "@/types";
import { datePartsInTimezone, parseIsoParts, type DateParts } from "@/lib/dates";
import { effectivePriority } from "@/lib/tasks/logic";

/**
 * Turns approved tasks and the exam/event days found in documents into a
 * dated plan: what to work on today, this week, next week and later.
 *
 * A task is placed on the day you should *start* it, not only on its
 * deadline: a submission gets a few days of lead time, a payment or
 * registration a couple of days, and "bring your ID card" goes on the day
 * itself. Exams are placed when revision should begin. Everything is
 * computed from calendar dates in the user's timezone, so it is stable and
 * testable.
 */

export type PlanItemKind = "task" | "exam" | "event";

export interface PlanItem {
  id: string;
  kind: PlanItemKind;
  title: string;
  /** Extra context, e.g. "Bring: hall ticket, college ID card". */
  detail: string | null;
  documentId: string | null;
  documentName: string | null;
  /** The deadline, or the day of the exam/event (YYYY-MM-DD). */
  dueDate: string | null;
  /** The day to act on this item or start preparing for it (YYYY-MM-DD). */
  actionDate: string | null;
  /** Suggested days of lead time before the due date (0 = on the day). */
  leadDays: number;
  priority: Priority;
  overdue: boolean;
  needsConfirmation: boolean;
  taskId: string | null;
  fromSample: boolean;
}

export interface PlanGroup {
  id: string;
  label: string;
  /** Human-readable span, e.g. "Thu 26 Nov – Sun 29 Nov". */
  range: string | null;
  items: PlanItem[];
}

export interface Plan {
  today: string;
  items: PlanItem[];
  groups: PlanGroup[];
  nextUp: PlanItem | null;
  summary: string;
  stats: {
    tasks: number;
    exams: number;
    events: number;
    overdue: number;
    dueThisWeek: number;
    documents: number;
    completed: number;
  };
  busiestWeek: { label: string; count: number } | null;
}

export interface BuildPlanOptions {
  now?: Date;
  timezone?: string;
  /** Only plan for these documents. */
  documentIds?: string[];
  /** Include tasks that were created by hand (no document). Default true. */
  includeManualTasks?: boolean;
}

// ---------------------------------------------------------------------------
// Calendar helpers (pure YYYY-MM-DD arithmetic, never shifted by timezone)
// ---------------------------------------------------------------------------

function toIso(p: DateParts): string {
  return `${String(p.year).padStart(4, "0")}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

function utc(iso: string): Date {
  const p = parseIsoParts(iso)!;
  return new Date(Date.UTC(p.year, p.month - 1, p.day));
}

export function addDays(iso: string, days: number): string {
  const d = utc(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Days from `a` to `b` (positive when b is later). */
export function diffDays(a: string, b: string): number {
  return Math.round((utc(b).getTime() - utc(a).getTime()) / 86_400_000);
}

/** Sunday that ends the (Monday-first) week containing `iso`. */
function endOfWeek(iso: string): string {
  const weekday = utc(iso).getUTCDay(); // 0 = Sunday
  return addDays(iso, weekday === 0 ? 0 : 7 - weekday);
}

function startOfWeek(iso: string): string {
  const weekday = utc(iso).getUTCDay();
  return addDays(iso, weekday === 0 ? -6 : 1 - weekday);
}

const DAY_FORMAT = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const SHORT_FORMAT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const MONTH_FORMAT = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** "Wed 25 Nov" */
export function formatPlanDay(iso: string): string {
  return DAY_FORMAT.format(utc(iso)).replace(",", "");
}

function formatShort(iso: string): string {
  return SHORT_FORMAT.format(utc(iso));
}

function formatSpan(a: string, b: string): string {
  if (a === b) return formatPlanDay(a);
  const sameMonth = a.slice(0, 7) === b.slice(0, 7);
  return sameMonth ? `${utc(a).getUTCDate()}–${formatShort(b)}` : `${formatShort(a)} – ${formatShort(b)}`;
}

// ---------------------------------------------------------------------------
// Lead time
// ---------------------------------------------------------------------------

const ON_THE_DAY = /^(?:carry|bring|report|attend|wear|appear|be\s|keep|collect|take|show)\b/i;
const QUICK = /\b(?:pay|regist|renew|fill|apply|applic|confirm|book|enrol|download|print|update|verify|send|e-?mail|contact|sign\s+up|log\s?in|choose|select)/i;
const WORK =
  /\b(?:submit|upload|prepare|write|project|assignment|report|presentation|record|thesis|essay|revise|study|code|design|video|undertaking|certificate|research|practical|lab)/i;

/** How many days ahead of the due date to start an item. */
export function leadDaysFor(title: string, kind: PlanItemKind): number {
  if (kind === "exam") return 5;
  if (kind === "event") return 0;
  if (ON_THE_DAY.test(title)) return 0;
  if (QUICK.test(title)) return 2;
  if (WORK.test(title)) return 5;
  return 3;
}

const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

// ---------------------------------------------------------------------------
// Exam and event days from document analyses
// ---------------------------------------------------------------------------

const RANGE_END = /\b(?:end|ends|conclude|concludes|close|closes|closing)$/i;
const RANGE_START = /\s+(?:start|starts|begin|begins|commence|commences)$/i;
const EXAM_WORD = /\b(?:exam|examination|test|assessment|viva|quiz|practical|paper)s?\b/i;

function dayItems(doc: StoredDocument, today: string): PlanItem[] {
  const a = doc.analysis;
  if (!a) return [];
  const bring = a.requiredDocuments.map((r) => r.title);
  // Lower-case following items for a natural list, but leave acronyms ("IA hall ticket") alone.
  const lowerFirst = (t: string) => (/^[A-Z][a-z]/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t);
  const named = bring.slice(0, 3).map((b, i) => (i === 0 ? b : lowerFirst(b)));
  if (bring.length > 3) named.push(`${bring.length - 3} more`);
  const bringNote = named.length
    ? `Bring: ${named.length > 1 ? `${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}` : named[0]}`
    : null;

  const seen = new Set<string>();
  const out: PlanItem[] = [];
  for (const d of a.dates) {
    if (!d.normalisedDate || d.normalisedDate < today) continue;
    if (d.type !== "examination" && d.type !== "event") continue;
    if (RANGE_END.test(d.title.trim())) continue;
    const base = d.title.trim().replace(RANGE_START, "");
    const kind: PlanItemKind = d.type === "examination" ? "exam" : "event";
    const title = kind === "exam" && !EXAM_WORD.test(base) ? `${base} exam` : base;
    const key = `${d.normalisedDate}|${title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const leadDays = leadDaysFor(title, kind);
    out.push({
      id: `${kind}:${doc.id}:${d.id}`,
      kind,
      title,
      detail: kind === "exam" ? bringNote : null,
      documentId: doc.id,
      documentName: doc.name,
      dueDate: d.normalisedDate,
      actionDate: maxIso(today, addDays(d.normalisedDate, -leadDays)),
      leadDays,
      priority: kind === "exam" ? "high" : "medium",
      overdue: false,
      needsConfirmation: d.requiresConfirmation,
      taskId: null,
      fromSample: doc.isDemo,
    });
    if (out.length >= 16) break;
  }
  return out;
}

function maxIso(a: string, b: string): string {
  return a > b ? a : b;
}

// ---------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------

function sortItems(items: PlanItem[]): PlanItem[] {
  return [...items].sort(
    (a, b) =>
      (a.actionDate ?? "9999").localeCompare(b.actionDate ?? "9999") ||
      (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") ||
      PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
      a.title.localeCompare(b.title),
  );
}

export function buildPlan(
  data: { tasks: Task[]; documents: StoredDocument[] },
  options: BuildPlanOptions = {},
): Plan {
  const timezone = options.timezone ?? "UTC";
  const today = toIso(datePartsInTimezone(options.now ?? new Date(), timezone));
  const scope = options.documentIds ? new Set(options.documentIds) : null;
  const includeManual = options.includeManualTasks ?? true;
  const docsById = new Map(data.documents.map((d) => [d.id, d]));

  const inScope = (documentId: string | null) =>
    documentId === null ? includeManual : !scope || scope.has(documentId);

  const scopedTasks = data.tasks.filter((t) => inScope(t.documentId));
  const completed = scopedTasks.filter((t) => t.status === "completed").length;

  const taskItems: PlanItem[] = scopedTasks
    .filter((t) => t.status === "open")
    .map((t) => {
      const due = parseIsoParts(t.dueDate) ? t.dueDate : null;
      const leadDays = leadDaysFor(t.title, "task");
      const overdue = due !== null && due < today;
      const doc = t.documentId ? docsById.get(t.documentId) : undefined;
      return {
        id: `task:${t.id}`,
        kind: "task" as const,
        title: t.title,
        detail: null,
        documentId: t.documentId,
        documentName: doc?.name ?? null,
        dueDate: due,
        actionDate: due ? (overdue ? today : maxIso(today, addDays(due, -leadDays))) : null,
        leadDays,
        priority: effectivePriority(t, options.now ?? new Date(), timezone),
        overdue,
        needsConfirmation: t.requiresConfirmation,
        taskId: t.id,
        fromSample: doc?.isDemo ?? false,
      };
    });

  const scopedDocs = data.documents.filter((d) => !scope || scope.has(d.id));
  const days = scopedDocs.flatMap((d) => dayItems(d, today));

  const items = [...taskItems, ...days];

  // Group by the day to act.
  const thisWeekEnd = endOfWeek(today);
  const nextWeekStart = addDays(thisWeekEnd, 1);
  const nextWeekEnd = addDays(nextWeekStart, 6);
  const tomorrow = addDays(today, 1);

  const buckets = new Map<string, PlanGroup>();
  const bucket = (id: string, label: string, range: string | null) => {
    let g = buckets.get(id);
    if (!g) {
      g = { id, label, range, items: [] };
      buckets.set(id, g);
    }
    return g;
  };

  for (const item of items) {
    if (item.overdue) bucket("overdue", "Overdue", null).items.push(item);
    else if (!item.actionDate) bucket("undated", "No fixed date", null).items.push(item);
    else if (item.actionDate === today) bucket("today", "Today", formatPlanDay(today)).items.push(item);
    else if (item.actionDate <= thisWeekEnd)
      bucket("this-week", "This week", formatSpan(tomorrow, thisWeekEnd)).items.push(item);
    else if (item.actionDate <= nextWeekEnd)
      bucket("next-week", "Next week", formatSpan(nextWeekStart, nextWeekEnd)).items.push(item);
    else {
      const month = item.actionDate.slice(0, 7);
      bucket(`month-${month}`, MONTH_FORMAT.format(utc(`${month}-01`)), null).items.push(item);
    }
  }

  const order = (id: string) =>
    id === "overdue" ? 0 : id === "today" ? 1 : id === "this-week" ? 2 : id === "next-week" ? 3 : id === "undated" ? 9 : 4;
  const groups = [...buckets.values()]
    .sort((a, b) => order(a.id) - order(b.id) || a.id.localeCompare(b.id))
    .map((g) => ({
      ...g,
      items:
        g.id === "undated"
          ? [...g.items].sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.title.localeCompare(b.title))
          : sortItems(g.items),
    }));

  const ordered = groups.flatMap((g) => g.items);
  const nextUp = ordered[0] ?? null;

  // Busiest week by deadlines.
  const perWeek = new Map<string, number>();
  for (const item of items) {
    if (!item.dueDate || item.dueDate < today) continue;
    const week = startOfWeek(item.dueDate);
    perWeek.set(week, (perWeek.get(week) ?? 0) + 1);
  }
  const busiest = [...perWeek.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const busiestWeek =
    busiest && busiest[1] >= 2
      ? { label: formatSpan(maxIso(busiest[0], today), addDays(busiest[0], 6)), count: busiest[1] }
      : null;

  const documents = new Set(items.map((i) => i.documentId).filter((x): x is string => Boolean(x))).size;
  const stats = {
    tasks: taskItems.length,
    exams: days.filter((d) => d.kind === "exam").length,
    events: days.filter((d) => d.kind === "event").length,
    overdue: items.filter((i) => i.overdue).length,
    dueThisWeek: items.filter((i) => i.dueDate && i.dueDate >= today && i.dueDate <= thisWeekEnd).length,
    documents,
    completed,
  };

  return {
    today,
    items: ordered,
    groups,
    nextUp,
    summary: summarise(stats, nextUp, busiestWeek, today),
    stats,
    busiestWeek,
  };
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function summarise(
  stats: Plan["stats"],
  nextUp: PlanItem | null,
  busiestWeek: Plan["busiestWeek"],
  today: string,
): string {
  if (stats.tasks + stats.exams + stats.events === 0) {
    return stats.completed > 0
      ? `Everything is done: ${plural(stats.completed, "task")} completed.`
      : "Nothing to plan yet. Add a document and approve its tasks to build your plan.";
  }
  const parts: string[] = [];
  const what = [
    stats.tasks ? plural(stats.tasks, "task") : "",
    stats.exams ? plural(stats.exams, "exam") : "",
    stats.events ? plural(stats.events, "event") : "",
  ].filter(Boolean);
  const joined = what.length > 1 ? `${what.slice(0, -1).join(", ")} and ${what[what.length - 1]}` : what[0];
  parts.push(`${joined}${stats.documents ? ` from ${plural(stats.documents, "document")}` : ""}.`);
  if (stats.overdue) parts.push(`${stats.overdue} ${stats.overdue === 1 ? "is" : "are"} already overdue.`);
  if (nextUp) {
    if (nextUp.kind === "exam" && nextUp.dueDate) {
      const on = nextUp.dueDate === today ? "today" : formatPlanDay(nextUp.dueDate);
      const title = /^(?:the|your)\s/i.test(nextUp.title) ? nextUp.title : `the ${nextUp.title}`;
      parts.push(`First up: ${nextUp.dueDate === today ? title : `start revising for ${title}`} (${on}).`);
    } else if (nextUp.kind === "event" && nextUp.dueDate) {
      parts.push(`Next up: ${nextUp.title} (${nextUp.dueDate === today ? "today" : formatPlanDay(nextUp.dueDate)}).`);
    } else {
      const when = nextUp.overdue
        ? `was due ${formatPlanDay(nextUp.dueDate!)}`
        : nextUp.dueDate
          ? nextUp.dueDate === today
            ? "due today"
            : `due ${formatPlanDay(nextUp.dueDate)}`
          : "no fixed date";
      parts.push(`First up: ${nextUp.title} (${when}).`);
    }
  }
  if (busiestWeek) parts.push(`Busiest stretch: ${busiestWeek.label}, with ${busiestWeek.count} things due.`);
  return parts.join(" ");
}

/** "Start today", "Start Thu 26 Nov", or "On the day" for a plan item's action line. */
export function actionLabel(item: PlanItem, today: string): string {
  if (!item.dueDate || !item.actionDate) return "When it applies";
  if (item.overdue) return `Overdue since ${formatPlanDay(item.dueDate)}`;
  const start = item.actionDate === today ? "today" : formatPlanDay(item.actionDate);
  if (item.kind === "exam") {
    return item.actionDate === item.dueDate ? "Exam today" : `Start revising ${start}`;
  }
  if (item.kind === "event") return item.dueDate === today ? "Today" : formatPlanDay(item.dueDate);
  if (item.actionDate === item.dueDate) return item.dueDate === today ? "Due today" : `On ${formatPlanDay(item.dueDate)}`;
  return `Start ${start}`;
}

/** Days left until an item's due date, or null when undated. */
export function daysLeft(item: PlanItem, today: string): number | null {
  return item.dueDate ? diffDays(today, item.dueDate) : null;
}
