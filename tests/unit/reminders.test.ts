import { describe, expect, it } from "vitest";
import {
  findDueReminders,
  hoursUntilDueDay,
  reminderKey,
  reminderSummary,
} from "@/lib/tasks/reminders";
import type { Task } from "@/types";

function task(overrides: Partial<Task>): Task {
  return {
    id: "t",
    title: "Task",
    description: "",
    priority: "medium",
    dueDate: null,
    status: "open",
    createdAt: 1,
    updatedAt: 1,
    documentId: null,
    suggestionId: null,
    source: null,
    aiGenerated: false,
    requiresConfirmation: false,
    ...overrides,
  };
}

// 18:00 on 24 Nov in Kolkata (12:30 UTC).
const NOW = new Date("2026-11-24T12:30:00Z");
const base = { now: NOW, timezone: "Asia/Kolkata", leadHours: 24, delivered: new Set<string>() };

describe("hoursUntilDueDay", () => {
  it("measures to the start of the deadline day in the selected timezone", () => {
    expect(hoursUntilDueDay("2026-11-25", NOW, "Asia/Kolkata")).toBe(6);
    expect(hoursUntilDueDay("2026-11-25", NOW, "UTC")).toBe(11.5);
  });
  it("returns null for an invalid date", () => {
    expect(hoursUntilDueDay("2026-13-01", NOW, "UTC")).toBeNull();
  });
});

describe("findDueReminders", () => {
  const tasks = [
    task({ id: "today", title: "Pay fee", dueDate: "2026-11-24" }),
    task({ id: "tomorrow", title: "Register", dueDate: "2026-11-25" }),
    task({ id: "later", dueDate: "2026-11-30" }),
    task({ id: "past", dueDate: "2026-11-23" }),
    task({ id: "done", dueDate: "2026-11-25", status: "completed" }),
    task({ id: "nodate" }),
  ];

  it("returns open tasks inside the lead window, soonest first", () => {
    const r = findDueReminders(tasks, base);
    expect(r.map((x) => x.task.id)).toEqual(["today", "tomorrow"]);
    expect(r.map((x) => x.daysUntil)).toEqual([0, 1]);
  });

  it("respects a longer lead time", () => {
    const r = findDueReminders(tasks, { ...base, leadHours: 168 });
    expect(r.map((x) => x.task.id)).toEqual(["today", "tomorrow", "later"]);
  });

  it("skips reminders already delivered", () => {
    const delivered = new Set([reminderKey(tasks[0]!)]);
    const r = findDueReminders(tasks, { ...base, delivered });
    expect(r.map((x) => x.task.id)).toEqual(["tomorrow"]);
  });

  it("reminds again after the due date is edited", () => {
    const delivered = new Set([reminderKey(tasks[1]!)]);
    const edited = [{ ...tasks[1]!, dueDate: "2026-11-24" }];
    expect(findDueReminders(edited, { ...base, delivered })).toHaveLength(1);
  });
});

describe("reminderSummary", () => {
  it("summarises one or many reminders", () => {
    const r = findDueReminders(
      [task({ id: "a", title: "Pay fee", dueDate: "2026-11-24" }), task({ id: "b", dueDate: "2026-11-25" })],
      base,
    );
    expect(reminderSummary(r.slice(0, 1), "dd/mm/yyyy")).toBe('Reminder: "Pay fee" is due today.');
    expect(reminderSummary(r, "dd/mm/yyyy")).toBe(
      'Reminder: "Pay fee" is due today, and 1 more task is due soon.',
    );
  });
});
