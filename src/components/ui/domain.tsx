"use client";

import { FileText, Quote } from "lucide-react";
import type {
  Confidence,
  DocumentCategory,
  Priority,
  ProcessingStatus,
  SourceRef,
} from "@/types";
import {
  CONFIDENCE_LABELS,
  PROCESSING_LABELS,
} from "@/constants";
import { bucketDeadline, formatIsoDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { Badge } from "./badge";

const PRIORITY_TONE: Record<Priority, "danger" | "warning" | "info" | "neutral"> = {
  urgent: "danger",
  high: "warning",
  medium: "info",
  low: "neutral",
};

const PRIORITY_LABEL: Record<Priority, string> = {
  urgent: "Urgent",
  high: "High",
  medium: "Medium",
  low: "Low",
};

export function PriorityBadge({ priority }: { priority: Priority }) {
  return <Badge tone={PRIORITY_TONE[priority]}>{PRIORITY_LABEL[priority]}</Badge>;
}

const CATEGORY_LABEL: Record<DocumentCategory, string> = {
  notice: "Notice",
  syllabus: "Syllabus",
  assignment: "Assignment",
  exam_timetable: "Exam Timetable",
  registration: "Registration",
  other: "Other",
};

export function CategoryBadge({ category }: { category: DocumentCategory | null }) {
  if (!category) return <Badge tone="neutral">Uncategorised</Badge>;
  return <Badge tone="brand">{CATEGORY_LABEL[category]}</Badge>;
}

const STATUS_TONE: Record<ProcessingStatus, "neutral" | "success" | "danger" | "info" | "warning"> = {
  waiting: "neutral",
  extracting: "info",
  ocr: "info",
  analyzing: "info",
  verifying: "warning",
  ready: "success",
  failed: "danger",
  cancelled: "neutral",
};

export function StatusBadge({ status }: { status: ProcessingStatus }) {
  return <Badge tone={STATUS_TONE[status]}>{PROCESSING_LABELS[status]}</Badge>;
}

export function ConfidenceBadge({ confidence }: { confidence: Confidence }) {
  const tone =
    confidence === "high" ? "success" : confidence === "medium" ? "warning" : "danger";
  return <Badge tone={tone}>{CONFIDENCE_LABELS[confidence]}</Badge>;
}

export function DeadlineBadge({
  iso,
  dateFormat = "dd/mm/yyyy",
  timezone = "UTC",
  showNoDateLabel = true,
}: {
  iso: string | null;
  dateFormat?: "dd/mm/yyyy" | "mm/dd/yyyy" | "iso";
  timezone?: string;
  showNoDateLabel?: boolean;
}) {
  const bucket = bucketDeadline(iso, new Date(), timezone);
  if (bucket === "none") {
    if (!showNoDateLabel) return null;
    return <Badge tone="neutral">No date</Badge>;
  }
  const tone =
    bucket === "overdue"
      ? "danger"
      : bucket === "today"
        ? "warning"
        : bucket === "soon"
          ? "info"
          : "neutral";
  const label = `${bucket === "overdue" ? "Overdue · " : bucket === "today" ? "Today · " : bucket === "soon" ? "Soon · " : ""}${formatIsoDate(iso, dateFormat)}`;
  return <Badge tone={tone}>{label}</Badge>;
}

export function SourceCitation({
  source,
  documentName,
  onClick,
}: {
  source: SourceRef;
  documentName?: string;
  onClick?: () => void;
}) {
  const label = documentName ?? (source.page ? `Page ${source.page}` : source.section);
  const Comp = onClick ? "button" : "span";
  const unverified = source.verified === false;
  return (
    <Comp
      onClick={onClick}
      className={cn(
        "group inline-flex max-w-full items-center gap-1.5 rounded-md border bg-white px-2 py-1 font-mono text-[11.5px] text-ink-700 shadow-soft",
        unverified ? "border-dashed border-amber-500/80" : "border-ink-200",
        onClick &&
          "cursor-pointer transition-[border-color,background-color,color] duration-150 hover:border-ink-900 hover:bg-hl/25 hover:text-ink-950",
      )}
      title={source.quote}
    >
      <FileText className="h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden />
      <span className="truncate">{label}</span>
      {unverified ? (
        <span className="shrink-0 text-[10px] font-medium text-amber-700">
          unverified
        </span>
      ) : source.verified === true ? (
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600"
          aria-label="Quote verified against the document"
          role="img"
        />
      ) : null}
      {source.quote && (
        <Quote className="h-3 w-3 shrink-0 text-ink-300 transition-colors group-hover:text-ink-700" aria-hidden />
      )}
    </Comp>
  );
}
