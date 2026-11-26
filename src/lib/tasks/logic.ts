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

/**
 * The priority to show and sort by today. A priority is set once, when the
 * task is suggested or created, so a "low" task 20 days out would still say
 * "low" the day before it's due. This raises it as the deadline approaches:
 * at least "high" within 3 days, "urgent" on the day or once overdue. It never
 * lowers a priority the user chose.
 */
export function effectivePriority(
  task: Pick<Task, "priority" | "dueDate" | "status">,
  now: Date = new Date(),
  timezone = "UTC",
): Task["priority"] {
  if (task.status !== "open" || !task.dueDate) return task.priority;
  const bucket = bucketDeadline(task.dueDate, now, timezone);
  const floor: Task["priority"] | null =
    bucket === "overdue" || bucket === "today" ? "urgent" : bucket === "soon" ? "high" : null;
  return floor && PRIORITY_ORDER[floor] < PRIORITY_ORDER[task.priority] ? floor : task.priority;
}

export function sortTasks(
  tasks: Task[],
  sort: TaskSort,
  opts: { now?: Date; timezone?: string } = {},
): Task[] {
  const copy = [...tasks];
  const now = opts.now ?? new Date();
  const tz = opts.timezone ?? "UTC";
  copy.sort((a, b) => {
    if (sort === "priority") {
      return (
        PRIORITY_ORDER[effectivePriority(a, now, tz)] - PRIORITY_ORDER[effectivePriority(b, now, tz)] ||
        (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999")
      );
    }
    if (sort === "created") return b.createdAt - a.createdAt;
    if (!a.dueDate && !b.dueDate) return b.createdAt - a.createdAt;
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    return a.dueDate < b.dueDate ? -1 : 1;
  });
  return copy;
}
