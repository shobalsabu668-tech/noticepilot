import type { Task } from "@/types";
import { isIsoDate } from "@/lib/dates";

/**
 * iCalendar (RFC 5545) export. Each dated task becomes an all-day event with
 * alarms, so a phone or desktop calendar reminds the student even when
 * NoticePilot isn't open. Tasks without a due date can't be calendar events
 * (DTSTART is required) and are left out; callers say how many were skipped.
 */

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/**
 * Fold a content line to at most 75 octets per line (RFC 5545 §3.1),
 * continuing with CRLF + space, without splitting a UTF-8 character.
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    const limit = parts.length === 0 ? 75 : 74; // continuation lines start with a space
    if (bytes + size > limit) {
      parts.push(current);
      current = "";
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

function utcStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

function isoToCompact(iso: string): string {
  return iso.replace(/-/g, "");
}

function nextDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return `${next.getUTCFullYear()}${String(next.getUTCMonth() + 1).padStart(2, "0")}${String(next.getUTCDate()).padStart(2, "0")}`;
}

export interface IcsOptions {
  /** Hours before the deadline day for the first alarm (Settings → reminder lead time). */
  leadHours?: number;
}

/**
 * Alarms for an all-day event (relative to its start, midnight local time):
 * one at 9:00 on the day the lead time starts, one at 9:00 on the day itself.
 */
function alarms(title: string, leadHours: number): string[] {
  const daysBefore = Math.max(1, Math.round(leadHours / 24));
  const leadTrigger = `-PT${daysBefore * 24 - 9}H`;
  const alarm = (trigger: string, when: string) => [
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcsText(`${title} — ${when}`)}`,
    `TRIGGER:${trigger}`,
    "END:VALARM",
  ];
  return [
    ...alarm(leadTrigger, daysBefore === 1 ? "due tomorrow" : `due in ${daysBefore} days`),
    ...alarm("PT9H", "due today"),
  ];
}

/** One VEVENT, or null when the task has no valid due date. */
export function taskToIcsEvent(task: Task, documentName?: string, options: IcsOptions = {}): string | null {
  if (!task.dueDate || !isIsoDate(task.dueDate)) return null;
  const lines: string[] = [];
  lines.push("BEGIN:VEVENT");
  lines.push(`UID:${task.id}@noticepilot`);
  lines.push(`DTSTAMP:${utcStamp(new Date())}`);
  lines.push(`DTSTART;VALUE=DATE:${isoToCompact(task.dueDate)}`);
  lines.push(`DTEND;VALUE=DATE:${nextDay(task.dueDate)}`);
  // VEVENT has no "completed" status (that is VTODO-only), so mark it in the title.
  lines.push(`SUMMARY:${escapeIcsText(task.status === "completed" ? `Done: ${task.title}` : task.title)}`);

  const descriptionParts: string[] = [];
  if (task.description) descriptionParts.push(task.description);
  if (documentName) descriptionParts.push(`Source: ${documentName}`);
  if (task.source?.quote) descriptionParts.push(`Quote: "${task.source.quote}"`);
  if (task.requiresConfirmation) descriptionParts.push("Check this date against the original notice.");
  if (descriptionParts.length) {
    lines.push(`DESCRIPTION:${escapeIcsText(descriptionParts.join("\n"))}`);
  }

  const priorityMap: Record<Task["priority"], number> = {
    urgent: 1,
    high: 2,
    medium: 5,
    low: 9,
  };
  lines.push(`PRIORITY:${priorityMap[task.priority]}`);
  lines.push("TRANSP:TRANSPARENT");
  lines.push("STATUS:CONFIRMED");
  if (task.status !== "completed") lines.push(...alarms(task.title, options.leadHours ?? 24));
  lines.push("END:VEVENT");
  return lines.map(foldIcsLine).join("\r\n");
}

/** Tasks that can go into a calendar (they have a real due date). */
export function datedTasks(tasks: Task[]): Task[] {
  return tasks.filter((t) => t.dueDate && isIsoDate(t.dueDate));
}

export function buildIcsCalendar(
  tasks: Task[],
  options: { title?: string; documentNames?: Map<string, string> } & IcsOptions = {},
): string {
  const header = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//NoticePilot//NoticePilot Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];
  if (options.title) header.push(foldIcsLine(`X-WR-CALNAME:${escapeIcsText(options.title)}`));
  const body = tasks
    .map((t) => taskToIcsEvent(t, options.documentNames?.get(t.documentId ?? ""), options))
    .filter((e): e is string => e !== null);
  const footer = ["END:VCALENDAR"];
  return [...header, ...body, ...footer].join("\r\n") + "\r\n";
}

/** Trigger a browser download of an .ics file. */
export function downloadIcsFile(content: string, filename: string): void {
  const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".ics") ? filename : `${filename}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
