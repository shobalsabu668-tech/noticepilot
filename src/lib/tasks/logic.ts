import type { Task } from "@/types";
import { bucketDeadline } from "@/lib/dates";

export type TaskFilter = "all" | "today" | "upcoming" | "overdue" | "completed";
export type TaskSort = "due" | "priority" | "created";

const PRIORITY_ORDER: Record<Task["priority"], number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export function matchesFilter(
  task: Task,
  filter: TaskFilter,
  opts: { now?: Date; timezone?: string } = {},
): boolean {
  const now = opts.now ?? new Date();
  const timezone = opts.timezone ?? "UTC";
  switch (filter) {
    case "all":
      return true;
    case "today":
      return task.status === "open" && bucketDeadline(task.dueDate, now, timezone) === "today";
    case "upcoming":
      return (
        task.status === "open" &&
        ["soon", "upcoming"].includes(bucketDeadline(task.dueDate, now, timezone))
      );
    case "overdue":
      return task.status === "open" && bucketDeadline(task.dueDate, now, timezone) === "overdue";
    case "completed":
      return task.status === "completed";
  }
}

export function filterTasks(
  tasks: Task[],
  filter: TaskFilter,
  opts: { documentId?: string | null; query?: string; now?: Date; timezone?: string } = {},
): Task[] {
  const q = (opts.query ?? "").trim().toLowerCase();
  return tasks.filter((t) => {
    if (opts.documentId && opts.documentId !== "all" && t.documentId !== opts.documentId) {
      return false;
    }
    if (!matchesFilter(t, filter, opts)) return false;
    if (q && !`${t.title} ${t.description}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

export function sortTasks(tasks: Task[], sort: TaskSort): Task[] {
  const copy = [...tasks];
  copy.sort((a, b) => {
    if (sort === "priority") return PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
    if (sort === "created") return b.createdAt - a.createdAt;
    if (!a.dueDate && !b.dueDate) return b.createdAt - a.createdAt;
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    return a.dueDate < b.dueDate ? -1 : 1;
  });
  return copy;
}
