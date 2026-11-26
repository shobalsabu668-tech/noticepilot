import type { Task } from "@/types";
import { isIsoDate } from "@/lib/dates";

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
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

export function taskToIcsEvent(task: Task, documentName?: string): string {
  const lines: string[] = [];
  lines.push("BEGIN:VEVENT");
  lines.push(`UID:${task.id}@noticepilot`);
  lines.push(`DTSTAMP:${utcStamp(new Date())}`);
  if (task.dueDate && isIsoDate(task.dueDate)) {
    lines.push(`DTSTART;VALUE=DATE:${isoToCompact(task.dueDate)}`);
  }
  lines.push(`SUMMARY:${escapeIcsText(task.title)}`);

  const descriptionParts: string[] = [];
  if (task.description) descriptionParts.push(task.description);
  if (documentName) descriptionParts.push(`Source: ${documentName}`);
  if (task.source?.quote) descriptionParts.push(`Quote: "${task.source.quote}"`);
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
  lines.push(`STATUS:${task.status === "completed" ? "COMPLETED" : "NEEDS-ACTION"}`);
  lines.push("END:VEVENT");
  return lines.join("\r\n");
}

export function buildIcsCalendar(
  tasks: Task[],
  options: { title?: string; documentNames?: Map<string, string> } = {},
): string {
  const header = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//NoticePilot//NoticePilot Calendar//EN",
    "CALSCALE:GREGORIAN",
  ];
  const body = tasks.map((t) =>
    taskToIcsEvent(t, options.documentNames?.get(t.documentId ?? "")),
  );
  const footer = ["END:VCALENDAR"];
  return [...header, ...body, ...footer].join("\r\n");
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
