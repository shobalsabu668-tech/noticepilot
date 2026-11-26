import { describe, expect, it } from "vitest";
import { buildIcsCalendar, taskToIcsEvent } from "@/lib/export/ics";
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
  it("produces a valid VCALENDAR with a DATE event", () => {
    const ics = buildIcsCalendar([baseTask]);
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("VERSION:2.0");
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261130");
    expect(ics).toContain("SUMMARY:Submit Assignment 3");
    expect(ics).toContain("END:VEVENT");
    expect(ics).toContain("END:VCALENDAR");
  });

  it("escapes commas and semicolons in text", () => {
    const task: Task = { ...baseTask, title: "Submit report, final; version" };
    const ics = taskToIcsEvent(task);
    expect(ics).toContain("SUMMARY:Submit report\\, final\\; version");
  });

  it("omits DTSTART when there is no due date", () => {
    const task: Task = { ...baseTask, dueDate: null };
    const ics = taskToIcsEvent(task);
    expect(ics).not.toContain("DTSTART");
  });

  it("marks completed tasks as COMPLETED", () => {
    const task: Task = { ...baseTask, status: "completed" };
    expect(taskToIcsEvent(task)).toContain("STATUS:COMPLETED");
  });
});
