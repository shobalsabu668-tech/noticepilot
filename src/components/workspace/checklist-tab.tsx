"use client";

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  Circle,
  Pencil,
  Plus,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import type { Priority, StoredDocument, SuggestedTask, Task } from "@/types";
import { useSettings, useTasks } from "@/hooks/useStore";
import { effectivePriority } from "@/lib/tasks/logic";
import {
  deleteTask,
  getDocument,
  putDocument,
  putTask,
  updateTask,
} from "@/lib/storage/repositories";
import { uid } from "@/lib/utils";
import { hasTaskFor } from "@/lib/tasks/suggestions";
import { celebrate } from "@/lib/fx/celebrate";
import { PRIORITIES } from "@/constants";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { PriorityBadge, SourceCitation } from "@/components/ui/domain";
import { EmptyState } from "@/components/ui/empty";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

export function ChecklistTab({ doc }: { doc: StoredDocument }) {
  const tasks = useTasks();
  const { settings } = useSettings();
  const { toast } = useToast();
  const [editing, setEditing] = useState<Task | null>(null);
  const [approving, setApproving] = useState<string | null>(null);

  const suggestions = doc.analysis?.tasks ?? [];

  const linkedBySuggestion = useMemo(() => {
    const map = new Map<string, Task>();
    for (const t of tasks) {
      if (t.suggestionId) map.set(t.suggestionId, t);
    }
    return map;
  }, [tasks]);

  const toTask = (suggestion: SuggestedTask): Task => ({
    id: uid("task"),
    title: suggestion.title,
    description: suggestion.description,
    priority: suggestion.priority,
    dueDate: suggestion.dueDate,
    status: "open",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    documentId: doc.id,
    suggestionId: suggestion.id,
    source: suggestion.source,
    aiGenerated: true,
    requiresConfirmation: suggestion.requiresConfirmation,
  });

  const documentTasks = useMemo(() => tasks.filter((t) => t.documentId === doc.id), [tasks, doc.id]);

  const approve = async (suggestion: SuggestedTask) => {
    setApproving(suggestion.id);
    try {
      if (hasTaskFor(suggestion, documentTasks)) {
        toast("This task is already on your dashboard.", "info");
      } else {
        await putTask(toTask(suggestion));
        toast("Task added to your dashboard.", "success");
      }
    } finally {
      setApproving(null);
    }
  };

  const pending = suggestions.filter((s) => !linkedBySuggestion.has(s.id));
  // Items flagged "needs confirmation" are never approved in bulk: each one
  // has to be checked against its source and approved on its own.
  const bulkApprovable = pending.filter((s) => !s.requiresConfirmation && !hasTaskFor(s, documentTasks));
  const flaggedPending = pending.length - pending.filter((s) => !s.requiresConfirmation).length;

  const approveAll = async () => {
    setApproving("__all__");
    try {
      for (const s of bulkApprovable) await putTask(toTask(s));
      const added = `Added ${bulkApprovable.length} task${bulkApprovable.length === 1 ? "" : "s"} to your dashboard.`;
      toast(
        flaggedPending > 0
          ? `${added} ${flaggedPending} flagged item${flaggedPending === 1 ? " needs" : "s need"} checking before you approve ${flaggedPending === 1 ? "it" : "them"}.`
          : added,
        "success",
      );
    } finally {
      setApproving(null);
    }
  };

  const toggle = async (task: Task, origin?: Element) => {
    if (task.status !== "completed") celebrate(origin);
    await updateTask(task.id, {
      status: task.status === "completed" ? "open" : "completed",
    });
  };

  const remove = async (suggestion: SuggestedTask) => {
    const linked = linkedBySuggestion.get(suggestion.id);
    if (linked) await deleteTask(linked.id);
    const current = await getDocument(doc.id);
    if (current?.analysis) {
      await putDocument({
        ...current,
        analysis: {
          ...current.analysis,
          tasks: current.analysis.tasks.filter((t) => t.id !== suggestion.id),
        },
      });
    }
    toast("Removed checklist item.", "success");
  };

  if (suggestions.length === 0) {
    return (
      <EmptyState
        icon={<Circle className="h-10 w-10" />}
        title="No tasks extracted"
        description="This document did not produce any suggested tasks. You can still create tasks manually in the Tasks page."
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-ink-500">
          Review the suggested tasks. Approve an item to add it to your dashboard and reminders.
        </p>
        {bulkApprovable.length > 1 && (
          <Button
            size="sm"
            variant="outline"
            onClick={approveAll}
            loading={approving === "__all__"}
            className="shrink-0"
            title={flaggedPending > 0 ? "Items that need confirmation are left for you to check one by one." : undefined}
          >
            <Plus className="h-3.5 w-3.5" />
            {flaggedPending > 0 ? `Approve ${bulkApprovable.length} confirmed` : `Approve all (${bulkApprovable.length})`}
          </Button>
        )}
      </div>
      {suggestions.map((s) => {
        const linked = linkedBySuggestion.get(s.id);
        const done = linked?.status === "completed";
        return (
          <div
            key={s.id}
            className={cn(
              "rounded-xl border border-ink-200/80 bg-white p-4 shadow-card transition-[border-color,box-shadow] duration-200",
              linked && !done && "border-l-[3px] border-l-hl",
              done && "opacity-70",
            )}
          >
            <div className="flex items-start gap-3">
              <button
                type="button"
                onClick={(e) => linked && toggle(linked, e.currentTarget)}
                disabled={!linked}
                className="mt-0.5 text-ink-400 transition-colors hover:text-brand-600 disabled:cursor-not-allowed"
                aria-label={done ? "Mark incomplete" : "Mark complete"}
              >
                {done ? (
                  <CheckCircle2 className="h-5 w-5 animate-check-pop text-emerald-600" />
                ) : (
                  <Circle className="h-5 w-5" />
                )}
              </button>
              <div className="min-w-0 flex-1">
                <p className={cn("text-[15px] font-semibold text-ink-900", done && "text-ink-500 line-through decoration-ink-400")}>
                  {s.title}
                </p>
                {s.description && (
                  <p className="mt-0.5 text-sm text-ink-500">{s.description}</p>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <PriorityBadge priority={linked ? effectivePriority(linked, new Date(), settings.timezone) : s.priority} />
                  {s.requiresConfirmation && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-600">
                      <TriangleAlert className="h-3.5 w-3.5" /> needs confirmation
                    </span>
                  )}
                </div>
                {s.source?.quote && (
                  <div className="mt-2">
                    <SourceCitation source={s.source} />
                  </div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {linked ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setEditing(linked)}
                      className="rounded-md p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700"
                      title="Edit task"
                      aria-label="Edit task"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(s)}
                      className="rounded-md p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Remove"
                      aria-label="Remove"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                ) : (
                  <Button size="sm" onClick={() => approve(s)} loading={approving === s.id}>
                    <Plus className="h-3.5 w-3.5" /> Approve
                  </Button>
                )}
              </div>
            </div>
          </div>
        );
      })}

      {editing && (
        <EditTaskModal
          task={editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function EditTaskModal({
  task,
  onClose,
}: {
  task: Task;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [priority, setPriority] = useState<Priority>(task.priority);
  const [dueDate, setDueDate] = useState(task.dueDate ?? "");

  const save = async () => {
    if (!title.trim()) {
      toast("Title is required.", "error");
      return;
    }
    await updateTask(task.id, {
      title: title.trim(),
      description,
      priority,
      dueDate: dueDate || null,
    });
    toast("Task updated.", "success");
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Edit task"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Description">
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Priority">
            <Select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              {PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>{p.label}</option>
              ))}
            </Select>
          </Field>
          <Field label="Due date">
            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}
