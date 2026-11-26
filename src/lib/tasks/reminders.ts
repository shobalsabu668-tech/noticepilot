import type { Settings, Task } from "@/types";
import {
  datePartsInTimezone,
  daysBetweenParts,
  formatIsoDate,
  parseIsoParts,
} from "@/lib/dates";

/**
 * Deadline reminders. Deadlines are calendar dates, so the reminder schedule
 * is measured to the start of the deadline day in the user's timezone. Each
 * open task gets up to three reminders, each delivered once:
 *
 *  - "lead":    when the deadline day comes within the lead time,
 *  - "day":     on the deadline day itself,
 *  - "overdue": once, after the day has passed with the task still open
 *               (for up to two weeks, so old tasks don't keep nagging).
 *
 * If a stage was missed (the app wasn't open), only the most recent one is
 * shown, so opening the app on the day doesn't produce two reminders.
 */

export type ReminderStage = "lead" | "day" | "overdue";

export interface DueReminder {
  task: Task;
  /** Changes when the due date changes, so an edited deadline is reminded again. */
  key: string;
  stage: ReminderStage;
  /** Whole days from today to the deadline day: 0 = today, 1 = tomorrow, -1 = yesterday. */
  daysUntil: number;
}

/** Overdue tasks are reminded once, if the app is opened within this many days. */
const OVERDUE_WINDOW_DAYS = 14;
const STAGES: ReminderStage[] = ["lead", "day", "overdue"];

function wallClockMs(now: Date, timezone: string): number {
  const opts: Intl.DateTimeFormatOptions = {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  };
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat("en-US", { ...opts, timeZone: timezone });
  } catch {
    fmt = new Intl.DateTimeFormat("en-US", { ...opts, timeZone: "UTC" });
  }
  const parts = fmt.formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"));
}

/** Hours from now until the start of `iso` in `timezone` (negative once the day has begun). */
export function hoursUntilDueDay(iso: string, now: Date, timezone: string): number | null {
  const p = parseIsoParts(iso);
  if (!p) return null;
  const dueStart = Date.UTC(p.year, p.month - 1, p.day);
  return (dueStart - wallClockMs(now, timezone)) / 3_600_000;
}

export function reminderKey(task: Task, stage: ReminderStage = "lead"): string {
  return `${task.id}:${task.dueDate ?? ""}:${stage}`;
}

/** Key used by earlier versions (one reminder per task and date); counts as "lead" delivered. */
function legacyKey(task: Task): string {
  return `${task.id}:${task.dueDate ?? ""}`;
}

/** The stage a task is in right now, or null when no reminder applies. */
export function reminderStage(hoursUntil: number, leadHours: number): ReminderStage | null {
  if (hoursUntil > leadHours) return null;
  if (hoursUntil > 0) return "lead";
  if (hoursUntil > -24) return "day";
  if (hoursUntil > -24 * (OVERDUE_WINDOW_DAYS + 1)) return "overdue";
  return null;
}

export function findDueReminders(
  tasks: Task[],
  opts: { now: Date; timezone: string; leadHours: number; delivered: ReadonlySet<string> },
): DueReminder[] {
  const today = datePartsInTimezone(opts.now, opts.timezone);
  const out: DueReminder[] = [];
  for (const task of tasks) {
    if (task.status !== "open" || !task.dueDate) continue;
    const hours = hoursUntilDueDay(task.dueDate, opts.now, opts.timezone);
    if (hours === null) continue;
    const stage = reminderStage(hours, opts.leadHours);
    if (!stage) continue;
    const delivered =
      opts.delivered.has(reminderKey(task, stage)) ||
      (stage === "lead" && opts.delivered.has(legacyKey(task)));
    if (delivered) continue;
    const target = parseIsoParts(task.dueDate)!;
    out.push({ task, key: reminderKey(task, stage), stage, daysUntil: daysBetweenParts(today, target) });
  }
  return out.sort((a, b) => a.daysUntil - b.daysUntil);
}

/**
 * Keys to record once a reminder is shown: its own, plus earlier stages that
 * were skipped, so they don't pop up later for the same deadline.
 */
export function keysToRecord(reminder: DueReminder): string[] {
  const upTo = STAGES.indexOf(reminder.stage);
  return STAGES.slice(0, upTo + 1).map((s) => reminderKey(reminder.task, s));
}

export function describeDue(r: DueReminder, dateFormat: Settings["dateFormat"]): string {
  if (r.daysUntil < -1) return `overdue since ${formatIsoDate(r.task.dueDate, dateFormat)}`;
  if (r.daysUntil === -1) return "overdue (it was due yesterday)";
  if (r.daysUntil === 0) return "due today";
  if (r.daysUntil === 1) return "due tomorrow";
  return `due ${formatIsoDate(r.task.dueDate, dateFormat)}`;
}

/** One summary line for an in-app reminder covering one or more tasks. */
export function reminderSummary(reminders: DueReminder[], dateFormat: Settings["dateFormat"]): string {
  const first = reminders[0];
  if (!first) return "";
  if (reminders.length === 1) {
    return `Reminder: "${first.task.title}" is ${describeDue(first, dateFormat)}.`;
  }
  const rest = reminders.length - 1;
  const restOverdue = reminders.slice(1).every((r) => r.stage === "overdue");
  return `Reminder: "${first.task.title}" is ${describeDue(first, dateFormat)}, and ${rest} more task${rest === 1 ? "" : "s"} ${rest === 1 ? "is" : "are"} ${restOverdue ? "overdue" : "due soon"}.`;
}
