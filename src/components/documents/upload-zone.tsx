"use client";

import { useRef, useState, type DragEvent } from "react";
import { ClipboardPaste, CloudUpload, FileUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { ACCEPTED_EXTENSIONS, MAX_FILE_SIZE_BYTES } from "@/constants";
import { formatBytes } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useUpload } from "./upload-provider";

export function UploadZone({
  compact = false,
  onStarted,
}: {
  compact?: boolean;
  /** Called with the ids of documents that started processing. */
  onStarted?: (ids: string[]) => void;
}) {
  const { uploadFiles } = useUpload();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [pasting, setPasting] = useState(false);

  const handleFiles = (files: FileList | File[]) => {
    const ids = uploadFiles(Array.from(files));
    if (inputRef.current) inputRef.current.value = "";
    if (ids.length) onStarted?.(ids);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) handleFiles(e.dataTransfer.files);
  };

  return (
    <div className="space-y-2">
      <div
        role="button"
        tabIndex={0}
        aria-label="Upload documents"
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "group flex cursor-pointer flex-col items-center justify-center rounded-2xl border-[1.5px] border-dashed text-center transition-[background-color,border-color] duration-200 ease-ink",
          compact ? "px-6 py-8" : "px-6 py-12",
          dragging
            ? "border-ink-900 bg-hl/20"
            : "border-ink-300 bg-white/70 hover:border-ink-900 hover:bg-white",
        )}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPTED_EXTENSIONS.map((e) => `.${e}`).join(",")}
          className="hidden"
          onChange={(e) => e.target.files && handleFiles(e.target.files)}
        />
        <span
          className={cn(
            "mb-3 flex items-center justify-center rounded-full bg-ink-950 text-hl transition-transform duration-300 ease-ink group-hover:-translate-y-0.5",
            compact ? "h-10 w-10" : "h-14 w-14",
          )}
        >
          {dragging ? (
            <CloudUpload className={compact ? "h-5 w-5" : "h-7 w-7"} aria-hidden />
          ) : (
            <FileUp className={compact ? "h-5 w-5" : "h-7 w-7"} aria-hidden />
          )}
        </span>
        <p className="font-display text-[22px] leading-tight text-ink-950">
          {dragging ? "Drop to upload" : "Drag & drop documents here"}
        </p>
        <p className="mt-1 text-xs text-ink-500">
          or <span className="hl-underline font-medium text-ink-900" data-active={dragging}>browse files</span> · PDF,
          DOCX, PNG, JPG, WEBP, TXT
        </p>
        <p className="mt-1.5 font-mono text-[10.5px] text-ink-500">
          Up to {formatBytes(MAX_FILE_SIZE_BYTES)} per file
        </p>
      </div>

      {pasting ? (
        <PasteTextForm
          onCancel={() => setPasting(false)}
          onStarted={(id) => {
            setPasting(false);
            onStarted?.([id]);
          }}
        />
      ) : (
        <button
          type="button"
          onClick={() => setPasting(true)}
          className="inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-xs font-medium text-ink-600 hover:text-ink-950"
        >
          <ClipboardPaste className="h-3.5 w-3.5" aria-hidden />
          No file? Paste the text of a notice instead
        </button>
      )}
    </div>
  );
}

export function PasteTextForm({
  onStarted,
  onCancel,
}: {
  onStarted?: (id: string) => void;
  onCancel?: () => void;
}) {
  const { uploadText } = useUpload();
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const id = uploadText(text, title);
    if (id) {
      setText("");
      setTitle("");
      onStarted?.(id);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-2 rounded-2xl border border-ink-200 bg-white p-4 shadow-soft">
      <label className="block">
        <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-ink-500">Title (optional)</span>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Hostel renewal notice"
          className="mt-1 h-9 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm focus:border-ink-900 focus:outline-none focus:ring-[3px] focus:ring-hl/50"
        />
      </label>
      <label className="block">
        <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-ink-500">Notice text</span>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={7}
          placeholder="Paste the full text of a notice, circular, syllabus or assignment brief…"
          aria-label="Notice text"
          className="mt-1 w-full resize-y rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm leading-relaxed focus:border-ink-900 focus:outline-none focus:ring-[3px] focus:ring-hl/50"
        />
      </label>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10.5px] text-ink-400">{text.trim().length.toLocaleString()} characters</span>
        <div className="flex gap-2">
          {onCancel && (
            <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
              Cancel
            </Button>
          )}
          <Button type="submit" size="sm" disabled={text.trim().length < 40}>
            <ClipboardPaste className="h-3.5 w-3.5" /> Analyse text
          </Button>
        </div>
      </div>
    </form>
  );
}
