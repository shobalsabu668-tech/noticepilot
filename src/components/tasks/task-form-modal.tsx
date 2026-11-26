"use client";

import { useEffect, useState } from "react";
import type { Priority, StoredDocument, Task } from "@/types";
import { putTask, updateTask } from "@/lib/storage/repositories";
import { uid } from "@/lib/utils";
import { PRIORITIES } from "@/constants";
import { Modal } from "@/components/ui/modal";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

export function TaskFormModal({
  open,
  onClose,
  task,
  documents,
}: {
  open: boolean;
  onClose: () => void;
  task?: Task | null;
  documents: StoredDocument[];
}) {
  const { toast } = useToast();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<Priority>("medium");
  const [dueDate, setDueDate] = useState("");
  const [documentId, setDocumentId] = useState("");

  useEffect(() => {
    if (open) {
      setTitle(task?.title ?? "");
      setDescription(task?.description ?? "");
      setPriority(task?.priority ?? "medium");
      setDueDate(task?.dueDate ?? "");
      setDocumentId(task?.documentId ?? "");
    }
  }, [open, task]);

  const save = async () => {
    if (!title.trim()) {
      toast("Task title is required.", "error");
      return;
    }
    const base = {
      title: title.trim(),
      description: description.trim(),
      priority,
      dueDate: dueDate || null,
      documentId: documentId || null,
    };
    if (task) {
      await updateTask(task.id, base);
      toast("Task updated.", "success");
    } else {
      await putTask({
        id: uid("task"),
        ...base,
        status: "open",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        suggestionId: null,
        source: null,
        aiGenerated: false,
        requiresConfirmation: false,
      });
      toast("Task created.", "success");
    }
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={task ? "Edit task" : "New task"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>{task ? "Save changes" : "Create task"}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Title">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Submit registration form"
            autoFocus
          />
        </Field>
        <Field label="Description">
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional details"
          />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
        <Field label="Related document" hint="Optional — link this task to a document.">
          <Select value={documentId} onChange={(e) => setDocumentId(e.target.value)}>
            <option value="">None</option>
            {documents.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </Select>
        </Field>
      </div>
    </Modal>
  );
}
