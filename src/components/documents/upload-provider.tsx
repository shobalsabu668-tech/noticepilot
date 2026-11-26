"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import type { StoredDocument } from "@/types";
import { validateFile, detectDuplicate } from "@/lib/documents/validate";
import {
  analyzeExistingOffline,
  CANCELLED_PATCH,
  runPipeline,
  reanalyzeDocument,
} from "@/lib/documents/pipeline";
import { deleteDocument, deleteTask, updateDocument } from "@/lib/storage/repositories";
import { listTasks } from "@/lib/storage/repositories";
import { uid } from "@/lib/utils";
import { useToast } from "@/components/ui/toast";
import { useDocuments } from "@/hooks/useStore";

interface UploadContextValue {
  /** Validate and process files; returns the ids of documents that started processing. */
  uploadFiles: (files: File[]) => string[];
  /** Process pasted text as a plain-text document. */
  uploadText: (text: string, title?: string) => string | null;
  cancelUpload: (docId: string) => void;
  retryAnalysis: (doc: StoredDocument) => Promise<void>;
  removeDocument: (doc: StoredDocument) => Promise<void>;
}

const UploadContext = createContext<UploadContextValue | null>(null);

export function useUpload(): UploadContextValue {
  const ctx = useContext(UploadContext);
  if (!ctx) throw new Error("useUpload must be used within UploadProvider");
  return ctx;
}

export function UploadProvider({ children }: { children: ReactNode }) {
  const controllers = useRef(new Map<string, AbortController>());
  const documents = useDocuments();
  const { toast } = useToast();

  // Documents saved by earlier versions (or when the AI failed) may have
  // extracted text but no analysis. Give them an offline analysis in place
  // so they don't stay as dead ends.
  const upgraded = useRef(new Set<string>());
  useEffect(() => {
    for (const doc of documents) {
      const stuck =
        !doc.analysis &&
        !doc.isDemo &&
        doc.chunks.length > 0 &&
        (doc.status === "ready" || doc.status === "failed") &&
        !controllers.current.has(doc.id);
      if (!stuck || upgraded.current.has(doc.id)) continue;
      upgraded.current.add(doc.id);
      void analyzeExistingOffline(doc).catch(() => undefined);
    }
  }, [documents]);

  const uploadFiles = useCallback(
    (files: File[]) => {
      const started: string[] = [];
      for (const file of files) {
        const validation = validateFile(file);
        if (!validation.ok) {
          toast(validation.error!, "error");
          continue;
        }
        const duplicate = detectDuplicate(file, documents);
        if (duplicate) {
          toast(`"${file.name}" is already uploaded.`, "info");
          continue;
        }
        const docId = uid("doc");
        const controller = new AbortController();
        controllers.current.set(docId, controller);
        started.push(docId);
        runPipeline(file, controller.signal, docId)
          .catch(() => undefined)
          .finally(() => controllers.current.delete(docId));
      }
      return started;
    },
    [documents, toast],
  );

  const uploadText = useCallback(
    (text: string, title?: string) => {
      const body = text.trim();
      if (body.length < 40) {
        toast("Paste at least a few sentences of the notice so there's something to analyse.", "info");
        return null;
      }
      const base =
        (title ?? "").trim() ||
        body.split("\n").map((l) => l.trim()).find((l) => l.length >= 3)?.slice(0, 60) ||
        "Pasted notice";
      const safe = base.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Pasted notice";
      const file = new File([body], `${safe}.txt`, { type: "text/plain", lastModified: Date.now() });
      return uploadFiles([file])[0] ?? null;
    },
    [toast, uploadFiles],
  );

  const cancelUpload = useCallback(
    (docId: string) => {
      const controller = controllers.current.get(docId);
      if (controller) {
        // The pipeline records the cancelled state once its current step stops.
        controller.abort();
      } else {
        // No pipeline is running for this document (e.g. the page was reloaded
        // mid-processing), so nothing will ever finish it: settle it here.
        void updateDocument(docId, CANCELLED_PATCH);
      }
    },
    [],
  );

  const retryAnalysis = useCallback(
    async (doc: StoredDocument) => {
      try {
        const outcome = await reanalyzeDocument(doc);
        if (outcome.note) toast(outcome.note, "info");
        else toast(outcome.engine === "ai" ? "AI analysis completed." : "Document analysed.", "success");
      } catch (err) {
        toast(err instanceof Error ? err.message : "Analysis failed.", "error");
      }
    },
    [toast],
  );

  const removeDocument = useCallback(
    async (doc: StoredDocument) => {
      controllers.current.get(doc.id)?.abort();
      // Remove tasks that reference this document.
      const tasks = await listTasks();
      const linked = tasks.filter((t) => t.documentId === doc.id);
      await Promise.all(linked.map((t) => deleteTask(t.id)));
      await deleteDocument(doc.id);
      toast(`Removed "${doc.name}".`, "success");
    },
    [toast],
  );

  const value = useMemo(
    () => ({ uploadFiles, uploadText, cancelUpload, retryAnalysis, removeDocument }),
    [uploadFiles, uploadText, cancelUpload, retryAnalysis, removeDocument],
  );

  return <UploadContext.Provider value={value}>{children}</UploadContext.Provider>;
}
