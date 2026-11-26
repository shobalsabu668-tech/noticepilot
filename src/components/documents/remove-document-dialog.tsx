"use client";

import { useMemo, useState } from "react";
import type { StoredDocument } from "@/types";
import { useTasks } from "@/hooks/useStore";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { useUpload } from "./upload-provider";

/**
 * Confirm before removing a document. Removing it also removes the tasks
 * created from it, so the dialog says how many (and how many are done), and
 * offers to keep those tasks as standalone tasks instead.
 */
export function RemoveDocumentDialog({
  doc,
  open,
  onClose,
}: {
  doc: StoredDocument;
  open: boolean;
  onClose: () => void;
}) {
  const { removeDocument } = useUpload();
  const tasks = useTasks();
  const [keepTasks, setKeepTasks] = useState(false);
  const [busy, setBusy] = useState(false);

  const linked = useMemo(() => tasks.filter((t) => t.documentId === doc.id), [tasks, doc.id]);
  const completed = linked.filter((t) => t.status === "completed").length;

  const confirm = async () => {
    setBusy(true);
    try {
      await removeDocument(doc, { keepTasks });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const taskWord = linked.length === 1 ? "task" : "tasks";

  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title="Remove this document?"
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="danger" onClick={confirm} loading={busy}>
            Remove
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-ink-600">
        <p>
          <span className="font-medium text-ink-900">{doc.name}</span> will be deleted from this
          browser. This can&apos;t be undone.
        </p>
        {linked.length > 0 && (
          <>
            <p>
              {linked.length} {taskWord} {linked.length === 1 ? "was" : "were"} created from it
              {completed > 0 ? ` (${completed} completed)` : ""}.{" "}
              {keepTasks
                ? `The ${taskWord} will stay in your task list without a link to the document.`
                : `${linked.length === 1 ? "It" : "They"} will be deleted too.`}
            </p>
            <label className="flex items-center gap-2 text-ink-700">
              <input
                type="checkbox"
                checked={keepTasks}
                onChange={(e) => setKeepTasks(e.target.checked)}
                className="h-4 w-4 rounded border-ink-300"
              />
              Keep the {taskWord}
            </label>
          </>
        )}
      </div>
    </Modal>
  );
}
