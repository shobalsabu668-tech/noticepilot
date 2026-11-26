"use client";

import Link from "next/link";
import { useState } from "react";
import {
  FileText,
  FileImage,
  FileType,
  File as FileIcon,
  MoreHorizontal,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import type { StoredDocument } from "@/types";
import { isProcessingStatus } from "@/constants";
import { cn, fileExtension, formatBytes } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { CategoryBadge, StatusBadge } from "@/components/ui/domain";
import { Badge } from "@/components/ui/badge";
import { useUpload } from "./upload-provider";
import { RemoveDocumentDialog } from "./remove-document-dialog";

function FileGlyph({ name }: { name: string }) {
  const ext = fileExtension(name);
  const cls = "h-5 w-5";
  if (ext === "pdf") return <FileText className={cn(cls, "text-rose-500")} />;
  if (ext === "docx") return <FileType className={cn(cls, "text-sky-500")} />;
  if (["png", "jpg", "jpeg", "webp"].includes(ext))
    return <FileImage className={cn(cls, "text-emerald-500")} />;
  return <FileIcon className={cn(cls, "text-ink-400")} />;
}

/** A small sheet with a scan line passing over it, shown only while the real pipeline runs. */
function ScanningPage() {
  return (
    <span
      aria-hidden
      className="relative mt-0.5 h-11 w-9 shrink-0 [perspective:240px]"
    >
      <span className="absolute inset-0 flex flex-col gap-[3px] overflow-hidden rounded-[5px] border border-ink-200 bg-white px-1.5 pt-2 shadow-soft [transform:rotateX(14deg)_rotateY(-14deg)]">
        <span className="h-[2px] w-4 rounded-full bg-ink-300" />
        <span className="h-[2px] w-5 rounded-full bg-ink-200" />
        <span className="h-[2px] w-3 rounded-full bg-ink-200" />
        <span className="h-[2px] w-5 rounded-full bg-ink-200" />
        <span className="h-[2px] w-4 rounded-full bg-ink-200" />
        <span className="absolute inset-x-0 top-1 h-[6px] animate-scan bg-gradient-to-b from-transparent via-hl/90 to-transparent" />
      </span>
    </span>
  );
}

/** "Next: IA registration deadline · 24 Nov 2026" for the earliest upcoming dated item. */
function nextDeadline(doc: StoredDocument): string | null {
  const today = new Date().toISOString().slice(0, 10);
  const next = (doc.analysis?.dates ?? [])
    .filter((d) => d.normalisedDate && d.normalisedDate >= today)
    .sort((a, b) => (a.normalisedDate! < b.normalisedDate! ? -1 : 1))[0];
  if (!next?.normalisedDate) return null;
  const label = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${next.normalisedDate}T00:00:00Z`),
  );
  return `Next: ${next.title} · ${label}`;
}

function formatTs(ts: number): string {
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(ts);
}

export function DocumentCard({ doc }: { doc: StoredDocument }) {
  const { retryAnalysis, cancelUpload } = useUpload();
  const [confirmRemove, setConfirmRemove] = useState(false);
  const processing = isProcessingStatus(doc.status);
  const stopped = doc.status === "failed" || doc.status === "cancelled";
  const taskCount = doc.analysis?.tasks.length ?? 0;
  // Re-analysis needs extracted text; without it the file must be uploaded again.
  const canRetry =
    doc.chunks.length > 0 &&
    (stopped || (doc.status === "ready" && !doc.analysis && !doc.isDemo));

  return (
    <Card className="group/card relative p-4 transition-[transform,box-shadow,border-color] duration-200 ease-ink hover:-translate-y-0.5 hover:border-ink-300 hover:shadow-pop">
      <div className="flex items-start gap-3">
        {processing ? (
          <ScanningPage />
        ) : (
          <span className="mt-0.5 flex h-11 w-9 shrink-0 items-center justify-center rounded-[5px] border border-ink-200 bg-paper-50 shadow-soft transition-transform duration-300 ease-ink group-hover/card:-rotate-3">
            <FileGlyph name={doc.name} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Link
              href={`/app/documents/${doc.id}`}
              className="truncate text-[15px] font-semibold text-ink-900 underline-offset-4 hover:underline hover:decoration-hl hover:decoration-[3px]"
            >
              {doc.name}
            </Link>
            {doc.isDemo && <Badge tone="info">Demo</Badge>}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {doc.analysis?.engine === "offline" && !doc.isDemo && doc.status === "ready" && (
              <Badge tone="neutral" title="Analysed on this device by NoticePilot's rule-based reader">Offline</Badge>
            )}
            <CategoryBadge category={doc.category} />
            <StatusBadge status={doc.status} />
            <span className="font-mono text-[11px] text-ink-500">
              {formatTs(doc.createdAt)} · {formatBytes(doc.size)}
            </span>
            {doc.status === "ready" && doc.analysis && (
              <span className="font-mono text-[11px] text-ink-500">
                · {taskCount} task{taskCount === 1 ? "" : "s"}
              </span>
            )}
          </div>

          {processing && (
            <div className="mt-3">
              <div className="flex items-center justify-between text-xs text-ink-600">
                <span>{doc.stageLabel ?? "Processing…"}</span>
                <span className="font-mono tabular-nums">{Math.round(doc.progress * 100)}%</span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-ink-100">
                <div
                  className="h-full rounded-full bg-hl-deep transition-all duration-300 ease-ink"
                  style={{ width: `${Math.round(doc.progress * 100)}%` }}
                />
              </div>
            </div>
          )}

          {stopped && doc.error && (
            <p
              className={cn(
                "mt-2 text-xs",
                doc.status === "cancelled" ? "text-ink-500" : "text-rose-600",
              )}
            >
              {doc.error}
              {doc.chunks.length === 0 && " Upload the file again to process it."}
            </p>
          )}
          {doc.status === "ready" && !doc.analysis && !doc.isDemo && (
            <p className="mt-2 text-xs text-amber-600">Text extracted — analysing…</p>
          )}
          {doc.status === "ready" && doc.analysis && doc.analysis.dates.length + doc.analysis.tasks.length > 0 && (
            <p className="mt-2 line-clamp-1 text-xs text-ink-500">
              {nextDeadline(doc) ?? `${doc.analysis.dates.length} date${doc.analysis.dates.length === 1 ? "" : "s"} found`}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {processing && (
            <button
              type="button"
              onClick={() => cancelUpload(doc.id)}
              className="rounded-md p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700"
              title="Cancel processing"
              aria-label="Cancel processing"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          {canRetry && (
            <button
              type="button"
              onClick={() => retryAnalysis(doc)}
              className="rounded-md p-1.5 text-ink-400 hover:bg-ink-100 hover:text-brand-600"
              title="Retry analysis"
              aria-label="Retry analysis"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          )}
          <Link
            href={`/app/documents/${doc.id}`}
            className="rounded-md p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700"
            title="Open document"
            aria-label="Open document"
          >
            <MoreHorizontal className="h-4 w-4" />
          </Link>
          <button
            type="button"
            onClick={() => setConfirmRemove(true)}
            className="rounded-md p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
            title="Remove document"
            aria-label="Remove document"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
      <RemoveDocumentDialog doc={doc} open={confirmRemove} onClose={() => setConfirmRemove(false)} />
    </Card>
  );
}
