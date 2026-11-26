"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Bell,
  CalendarPlus,
  CheckCircle2,
  Circle,
  ListChecks,
  Pencil,
  Plus,
  Search,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import type { Task } from "@/types";
import { useDocuments, useSettings, useTasks } from "@/hooks/useStore";
import { deleteTask, updateTask } from "@/lib/storage/repositories";
import { bucketDeadline } from "@/lib/dates";
import { effectivePriority, filterTasks, sortTasks } from "@/lib/tasks/logic";
import { buildIcsCalendar, datedTasks, downloadIcsFile } from "@/lib/export/ics";
import { celebrate } from "@/lib/fx/celebrate";
import {
  PERMISSION_FAILURE_MESSAGES,
  requestBrowserNotifications,
} from "@/lib/tasks/browserNotifications";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { Input, Select } from "@/components/ui/input";
import { PriorityBadge, DeadlineBadge, SourceCitation } from "@/components/ui/domain";
import { TaskFormModal } from "@/components/tasks/task-form-modal";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

type Filter = "all" | "today" | "upcoming" | "overdue" | "completed";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "today", label: "Today" },
  { id: "upcoming", label: "Upcoming" },
  { id: "overdue", label: "Overdue" },
  { id: "completed", label: "Completed" },
];

export default function TasksPage() {
  const tasks = useTasks();
  const documents = useDocuments();
  const { settings, updateSettings } = useSettings();
  const { toast } = useToast();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"due" | "priority" | "created">("due");
  const [documentFilter, setDocumentFilter] = useState<string>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);

  const docName = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of documents) m.set(d.id, d.name);
    return m;
  }, [documents]);

  const filtered = useMemo(
    () =>
      sortTasks(
        filterTasks(tasks, filter, {
          documentId: documentFilter,
          query,
          timezone: settings.timezone,
        }),
        sort,
        { timezone: settings.timezone },
      ),
    [tasks, filter, query, sort, documentFilter, settings.timezone],
  );

  const overdue = tasks.filter(
    (t) =>
      t.status === "open" &&
      bucketDeadline(t.dueDate, new Date(), settings.timezone) === "overdue",
  );

  const toggleComplete = async (t: Task, origin?: Element) => {
    if (t.status !== "completed") celebrate(origin);
    await updateTask(t.id, { status: t.status === "completed" ? "open" : "completed" });
  };

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const exportSelected = () => {
    const chosen = tasks.filter((t) => selected.has(t.id));
    if (chosen.length === 0) {
      toast("Select at least one task to export.", "info");
      return;
    }
    const list = datedTasks(chosen);
    const skipped = chosen.length - list.length;
    if (list.length === 0) {
      toast("None of the selected tasks has a due date, so there's nothing to put in a calendar.", "info");
      return;
    }
    downloadIcsFile(
      buildIcsCalendar(list, { documentNames: docName, leadHours: settings.notifications.reminderLeadHours }),
      "noticepilot-tasks",
    );
    toast(
      `Exported ${list.length} event${list.length === 1 ? "" : "s"} with reminders to your calendar.` +
        (skipped ? ` ${skipped} task${skipped === 1 ? " has" : "s have"} no due date and ${skipped === 1 ? "was" : "were"} left out.` : ""),
      "success",
    );
  };

  const exportOne = (t: Task) => {
    if (datedTasks([t]).length === 0) {
      toast("Add a due date to this task to put it in your calendar.", "info");
      return;
    }
    downloadIcsFile(
      buildIcsCalendar([t], { documentNames: docName, leadHours: settings.notifications.reminderLeadHours }),
      t.title,
    );
    toast("Calendar event with reminders downloaded.", "success");
  };

  const requestNotifications = async () => {
    const outcome = await requestBrowserNotifications();
    if (outcome !== "granted") {
      toast(PERMISSION_FAILURE_MESSAGES[outcome], "info");
      return;
    }
    updateSettings({ notifications: { ...settings.notifications, browser: true } });
    toast(
      `Browser reminders are on. You'll be notified ${settings.notifications.reminderLeadHours} hours before a deadline while NoticePilot is open.`,
      "success",
    );
  };

  const remove = async (t: Task) => {
    await deleteTask(t.id);
    setSelected((prev) => {
      const next = new Set(prev);
      next.delete(t.id);
      return next;
    });
    toast("Task deleted.", "success");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-[40px] font-normal leading-[1.02] tracking-tight text-ink-950 sm:text-[44px]">Tasks &amp; Deadlines</h1>
          <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.14em] text-ink-500">
            {tasks.filter((t) => t.status === "open").length} open ·{" "}
            {overdue.length} overdue
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={requestNotifications}>
            <Bell className="h-4 w-4" /> Notifications
          </Button>
          <Button variant="outline" onClick={exportSelected}>
            <CalendarPlus className="h-4 w-4" /> Export selected
          </Button>
          <Button onClick={() => { setEditing(null); setFormOpen(true); }}>
            <Plus className="h-4 w-4" /> New task
          </Button>
        </div>
      </div>

      {overdue.length > 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-[#A82A1A]">
          <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />
          You have {overdue.length} overdue task{overdue.length === 1 ? "" : "s"}.
        </div>
      )}

      <div className="flex gap-1 overflow-x-auto rounded-xl border border-ink-200 bg-white p-1 shadow-soft scrollbar-thin">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={cn(
              "shrink-0 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors duration-150",
              filter === f.id
                ? "bg-ink-950 text-white"
                : "text-ink-600 hover:bg-ink-100 hover:text-ink-900",
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" aria-hidden />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tasks"
            className="pl-9"
          />
        </div>
        <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="sm:w-44">
          <option value="due">Sort by due date</option>
          <option value="priority">Sort by priority</option>
          <option value="created">Sort by created</option>
        </Select>
        <Select value={documentFilter} onChange={(e) => setDocumentFilter(e.target.value)} className="sm:w-52">
          <option value="all">All documents</option>
          {documents.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </Select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<ListChecks className="h-10 w-10" />}
          title="No tasks here"
          description={
            tasks.length === 0
              ? "Create a task manually or upload a document to generate tasks automatically."
              : "No tasks match the current filters."
          }
          action={
            tasks.length === 0 ? (
              <Button onClick={() => { setEditing(null); setFormOpen(true); }}>
                <Plus className="h-4 w-4" /> Create task
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-2">
          {filtered.map((t) => (
            <TaskRow
              key={t.id}
              task={t}
              documentName={docName.get(t.documentId ?? "")}
              selected={selected.has(t.id)}
              onSelect={() => toggleSelect(t.id)}
              onToggle={(origin) => toggleComplete(t, origin)}
              onEdit={() => { setEditing(t); setFormOpen(true); }}
              onDelete={() => remove(t)}
              onExport={() => exportOne(t)}
              dateFormat={settings.dateFormat}
              timezone={settings.timezone}
            />
          ))}
        </div>
      )}

      <TaskFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        task={editing}
        documents={documents}
      />
    </div>
  );
}

function TaskRow({
  task,
  documentName,
  selected,
  onSelect,
  onToggle,
  onEdit,
  onDelete,
  onExport,
  dateFormat,
  timezone,
}: {
  task: Task;
  documentName?: string;
  selected: boolean;
  onSelect: () => void;
  onToggle: (origin: HTMLElement) => void;
  onEdit: () => void;
  onDelete: () => void;
  onExport: () => void;
  dateFormat: "dd/mm/yyyy" | "mm/dd/yyyy" | "iso";
  timezone: string;
}) {
  const done = task.status === "completed";
  const bucket = bucketDeadline(task.dueDate, new Date(), timezone);
  return (
    <Card className={cn("flex items-start gap-3 p-4 transition-[box-shadow,border-color] duration-200 hover:border-ink-300", done && "opacity-70", selected && "border-ink-900 ring-1 ring-ink-900")}>
      <input
        type="checkbox"
        checked={selected}
        onChange={onSelect}
        aria-label={`Select ${task.title}`}
        className="mt-1 h-4 w-4 shrink-0 rounded border-ink-300 text-brand-600 focus:ring-brand-500"
      />
      <button
        type="button"
        onClick={(e) => onToggle(e.currentTarget)}
        className="mt-0.5 shrink-0 text-ink-400 transition-colors hover:text-brand-600"
        aria-label={done ? "Mark incomplete" : "Mark complete"}
      >
        {done ? <CheckCircle2 className="h-5 w-5 animate-check-pop text-emerald-600" /> : <Circle className="h-5 w-5" />}
      </button>
      <div className="min-w-0 flex-1">
        <p className={cn("text-[15px] font-semibold text-ink-900", done && "text-ink-500 line-through decoration-ink-400")}>
          {task.title}
        </p>
        {task.description && <p className="mt-0.5 text-sm text-ink-500">{task.description}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <PriorityBadge priority={effectivePriority(task, new Date(), timezone)} />
          <DeadlineBadge iso={task.dueDate} dateFormat={dateFormat} timezone={timezone} />
          {task.requiresConfirmation && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-600">
              <TriangleAlert className="h-3.5 w-3.5" /> confirm
            </span>
          )}
        </div>
        {documentName && (
          <Link
            href={`/app/documents/${task.documentId}`}
            className="mt-1.5 inline-block text-xs text-ink-400 hover:text-brand-600"
          >
            {documentName}
          </Link>
        )}
        {task.source?.quote && (
          <div className="mt-2">
            <SourceCitation source={task.source} />
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <button type="button" onClick={onEdit} className="rounded-md p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700" aria-label="Edit task">
          <Pencil className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onExport}
          disabled={!task.dueDate}
          title={task.dueDate ? "Export to calendar" : "Add a due date to export this task"}
          className="rounded-md p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700 disabled:cursor-not-allowed disabled:opacity-40"
          aria-label="Export to calendar"
        >
          <CalendarPlus className="h-4 w-4" />
        </button>
        <button type="button" onClick={onDelete} className="rounded-md p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600" aria-label="Delete task">
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </Card>
  );
}
