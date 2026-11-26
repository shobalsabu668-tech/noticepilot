import { describe, expect, it } from "vitest";
import { effectivePriority, filterTasks, sortTasks } from "@/lib/tasks/logic";
import type { Task } from "@/types";

// Freeze "now" so the suite never depends on the day it runs.
const NOW = new Date("2026-11-24T12:00:00Z");
const at = { now: NOW, timezone: "UTC" };

function task(overrides: Partial<Task>): Task {
  return {
    id: "t1",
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

describe("task filtering", () => {
  const tasks = [
    task({ id: "a", dueDate: "2026-11-24", status: "open", title: "Today task" }),
    task({ id: "b", dueDate: "2020-01-01", status: "open", title: "Overdue task" }),
    task({ id: "c", dueDate: null, status: "open", title: "No date" }),
    task({ id: "d", status: "completed", title: "Done task" }),
  ];

  it("filters completed tasks", () => {
    const r = filterTasks(tasks, "completed", at);
    expect(r.map((t) => t.id)).toEqual(["d"]);
  });

  it("filters overdue tasks", () => {
    const r = filterTasks(tasks, "overdue", at);
    expect(r.map((t) => t.id)).toEqual(["b"]);
  });

  it("filters today's tasks", () => {
    const r = filterTasks(tasks, "today", at);
    expect(r.map((t) => t.id)).toEqual(["a"]);
  });

  it("filters by search query", () => {
    const r = filterTasks(tasks, "all", { ...at, query: "overdue" });
    expect(r.map((t) => t.id)).toEqual(["b"]);
  });

  it("filters by document id", () => {
    const withDoc = [task({ id: "x", documentId: "doc-9" }), task({ id: "y", documentId: "doc-1" })];
    const r = filterTasks(withDoc, "all", { ...at, documentId: "doc-9" });
    expect(r.map((t) => t.id)).toEqual(["x"]);
  });

  it("uses the selected timezone to decide what is due today", () => {
    // 03:00 UTC on 25 Nov is still the evening of 24 Nov in Los Angeles.
    const lateUtc = new Date("2026-11-25T03:00:00Z");
    const la = filterTasks(tasks, "today", { now: lateUtc, timezone: "America/Los_Angeles" });
    expect(la.map((t) => t.id)).toEqual(["a"]);
    const utc = filterTasks(tasks, "overdue", { now: lateUtc, timezone: "UTC" });
    expect(utc.map((t) => t.id).sort()).toEqual(["a", "b"]);
  });
});

describe("task sorting", () => {
  it("sorts by due date with nulls last", () => {
    const tasks = [
      task({ id: "late", dueDate: "2026-12-01" }),
      task({ id: "early", dueDate: "2026-11-01" }),
      task({ id: "none", dueDate: null }),
    ];
    const r = sortTasks(tasks, "due");
    expect(r.map((t) => t.id)).toEqual(["early", "late", "none"]);
  });

  it("sorts by priority", () => {
    const tasks = [
      task({ id: "low", priority: "low" }),
      task({ id: "urgent", priority: "urgent" }),
      task({ id: "high", priority: "high" }),
    ];
    const r = sortTasks(tasks, "priority");
    expect(r.map((t) => t.id)).toEqual(["urgent", "high", "low"]);
  });
});

describe("effectivePriority", () => {
  const at = new Date("2026-11-20T06:00:00Z");
  const t = (priority: "low" | "medium" | "high" | "urgent", dueDate: string | null, status: "open" | "completed" = "open") => ({
    priority,
    dueDate,
    status,
  });

  it("raises a priority as the deadline gets close", () => {
    expect(effectivePriority(t("low", "2026-12-20"), at, "UTC")).toBe("low");
    expect(effectivePriority(t("low", "2026-11-22"), at, "UTC")).toBe("high");
    expect(effectivePriority(t("medium", "2026-11-20"), at, "UTC")).toBe("urgent");
    expect(effectivePriority(t("low", "2026-11-18"), at, "UTC")).toBe("urgent");
  });

  it("never lowers a priority and leaves finished or undated tasks alone", () => {
    expect(effectivePriority(t("urgent", "2026-12-20"), at, "UTC")).toBe("urgent");
    expect(effectivePriority(t("low", "2026-11-20", "completed"), at, "UTC")).toBe("low");
    expect(effectivePriority(t("low", null), at, "UTC")).toBe("low");
  });
});
