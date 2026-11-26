import { describe, expect, it } from "vitest";
import { buildIcsCalendar, datedTasks, foldIcsLine, taskToIcsEvent } from "@/lib/export/ics";
import type { Task } from "@/types";

const baseTask: Task = {
  id: "task-1",
  title: "Submit Assignment 3",
  description: "Print report + upload soft copy",
  priority: "high",
  dueDate: "2026-11-30",
  status: "open",
  createdAt: 1,
  updatedAt: 1,
  documentId: "doc-1",
  suggestionId: null,
  source: { page: 1, section: null, quote: "on or before 30 November 2026" },
  aiGenerated: true,
  requiresConfirmation: false,
};

describe("ics export", () => {
  it("produces a valid VCALENDAR with an all-day event", () => {
    const ics = buildIcsCalendar([baseTask]);
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("VERSION:2.0");
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261130");
    expect(ics).toContain("DTEND;VALUE=DATE:20261201");
    expect(ics).toContain("SUMMARY:Submit Assignment 3");
    expect(ics).toContain("STATUS:CONFIRMED");
    expect(ics).toContain("END:VEVENT");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });

  it("adds alarms at the lead time and on the day", () => {
    const one = taskToIcsEvent(baseTask, undefined, { leadHours: 24 })!;
    expect(one.match(/BEGIN:VALARM/g)).toHaveLength(2);
    expect(one).toContain("TRIGGER:-PT15H"); // 9:00 the day before
    expect(one).toContain("TRIGGER:PT9H"); // 9:00 on the day
    expect(taskToIcsEvent(baseTask, undefined, { leadHours: 72 })).toContain("TRIGGER:-PT63H");
  });

  it("escapes commas and semicolons in text", () => {
    const task: Task = { ...baseTask, title: "Submit report, final; version" };
    expect(taskToIcsEvent(task)).toContain("SUMMARY:Submit report\\, final\\; version");
  });

  it("leaves out tasks without a due date", () => {
    expect(taskToIcsEvent({ ...baseTask, dueDate: null })).toBeNull();
    const ics = buildIcsCalendar([{ ...baseTask, id: "a", dueDate: null }, baseTask]);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(datedTasks([{ ...baseTask, dueDate: null }, baseTask])).toHaveLength(1);
  });

  it("marks completed tasks in the title and drops their alarms", () => {
    const ics = taskToIcsEvent({ ...baseTask, status: "completed" })!;
    expect(ics).toContain("SUMMARY:Done: Submit Assignment 3");
    expect(ics).not.toContain("VALARM");
    expect(ics).not.toMatch(/STATUS:(COMPLETED|NEEDS-ACTION)/);
  });

  it("folds long lines at 75 octets without splitting characters", () => {
    const long = `DESCRIPTION:${"Pay the ₹500 registration fee online through the portal. ".repeat(4)}`;
    const folded = foldIcsLine(long);
    const lines = folded.split("\r\n");
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(lines.slice(1).every((l) => l.startsWith(" "))).toBe(true);
    expect(lines.map((l, i) => (i === 0 ? l : l.slice(1))).join("")).toBe(long);
  });
});
