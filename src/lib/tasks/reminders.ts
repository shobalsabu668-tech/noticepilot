import type { Settings, Task } from "@/types";
import {
  datePartsInTimezone,
  daysBetweenParts,
  formatIsoDate,
  parseIsoParts,
} from "@/lib/dates";

/**
 * Deadline reminders. Deadlines are calendar dates, so a reminder is due once
 * the start of the deadline day (in the user's timezone) is within the
 * configured lead time, and stays due until that day has passed.
 */

export interface DueReminder {
  task: Task;
  /** Changes when the due date changes, so an edited deadline is reminded again. */
  key: string;
  /** Whole days from today to the deadline day: 0 = today, 1 = tomorrow. */
  daysUntil: number;
}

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

export function reminderKey(task: Task): string {
  return `${task.id}:${task.dueDate ?? ""}`;
}

export function findDueReminders(
  tasks: Task[],
  opts: { now: Date; timezone: string; leadHours: number; delivered: ReadonlySet<string> },
): DueReminder[] {
  const today = datePartsInTimezone(opts.now, opts.timezone);
  const out: DueReminder[] = [];
  for (const task of tasks) {
    if (task.status !== "open" || !task.dueDate) continue;
    const key = reminderKey(task);
    if (opts.delivered.has(key)) continue;
    const hours = hoursUntilDueDay(task.dueDate, opts.now, opts.timezone);
    // Due once inside the lead window; no longer due once the deadline day is over.
    if (hours === null || hours > opts.leadHours || hours <= -24) continue;
    const target = parseIsoParts(task.dueDate)!;
    out.push({ task, key, daysUntil: daysBetweenParts(today, target) });
  }
  return out.sort((a, b) => a.daysUntil - b.daysUntil);
}

export function describeDue(r: DueReminder, dateFormat: Settings["dateFormat"]): string {
  if (r.daysUntil <= 0) return "due today";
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
  return `Reminder: "${first.task.title}" is ${describeDue(first, dateFormat)}, and ${rest} more task${rest === 1 ? "" : "s"} ${rest === 1 ? "is" : "are"} due soon.`;
}
