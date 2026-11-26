"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CalendarClock,
  CheckSquare,
  ClipboardCheck,
  FileText,
  Info,
  ListChecks,
  MessageSquareText,
  RefreshCw,
  ScanText,
  Sparkles,
  TriangleAlert,
  UserCheck,
  Wallet,
} from "lucide-react";
import { useAiStatus } from "@/hooks/useAiStatus";
import type { StoredDocument } from "@/types";
import { useTasks } from "@/hooks/useStore";
import { useUpload } from "@/components/documents/upload-provider";
import { Tabs, type TabItem } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  CategoryBadge,
  ConfidenceBadge,
  PriorityBadge,
  SourceCitation,
  StatusBadge,
} from "@/components/ui/domain";
import { formatIsoDate } from "@/lib/dates";
import { isProcessingStatus } from "@/constants";
import { useSettings } from "@/hooks/useStore";
import { ChecklistTab } from "./checklist-tab";
import { ChatPanel } from "@/components/assistant/chat-panel";
import { OriginalViewer } from "@/components/documents/original-viewer";
import { cn } from "@/lib/utils";

function readInitialTab(): string {
  if (typeof window === "undefined") return "overview";
  return new URLSearchParams(window.location.search).get("tab") ?? "overview";
}

function readInitialPage(): number | null {
  if (typeof window === "undefined") return null;
  const p = new URLSearchParams(window.location.search).get("page");
  const n = p ? Number(p) : NaN;
  return Number.isFinite(n) ? n : null;
}

export function DocumentWorkspace({ doc }: { doc: StoredDocument }) {
  const [tab, setTab] = useState(readInitialTab);
  const [targetPage] = useState<number | null>(readInitialPage);
  const { settings } = useSettings();
  const { retryAnalysis } = useUpload();
  const tasks = useTasks();
  const aiAvailable = useAiStatus()?.available ?? false;

  useEffect(() => {
    if (targetPage !== null && tab === "source") {
      requestAnimationFrame(() => {
        document
          .getElementById(`page-${targetPage}`)
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }, [targetPage, tab]);

  const analysis = doc.analysis;
  const linkedTasks = tasks.filter((t) => t.documentId === doc.id);

  const tabs: TabItem[] = useMemo(
    () => [
      { id: "overview", label: "Overview", icon: <Info className="h-4 w-4" /> },
      {
        id: "info",
        label: "Important Information",
        icon: <FileText className="h-4 w-4" />,
        badge: analysis
          ? analysis.importantInformation.length +
            analysis.fees.length +
            analysis.requiredDocuments.length +
            analysis.eligibility.length
          : undefined,
      },
      { id: "deadlines", label: "Deadlines", icon: <CalendarClock className="h-4 w-4" />, badge: analysis?.dates.length },
      { id: "checklist", label: "Action Checklist", icon: <ListChecks className="h-4 w-4" />, badge: analysis?.tasks.length },
      { id: "source", label: "Source Document", icon: <FileText className="h-4 w-4" /> },
      { id: "ask", label: "Ask AI", icon: <MessageSquareText className="h-4 w-4" /> },
    ],
    [analysis],
  );

  if (!analysis) {
    const processing = isProcessingStatus(doc.status);
    const hasText = doc.chunks.length > 0;
    const heading = processing
      ? "This document is still being processed"
      : doc.status === "cancelled"
        ? "Processing was cancelled"
        : doc.status === "failed"
          ? "This document could not be analysed"
          : "No AI analysis available";
    const body = processing
      ? `${doc.stageLabel ?? "Processing"} — ${Math.round(doc.progress * 100)}%.`
      : doc.status === "cancelled" || doc.status === "failed"
        ? `${doc.error ?? "Processing failed."}${hasText ? "" : " Remove it and upload the file again."}`
        : "The text was extracted but hasn't been analysed yet.";
    return (
      <div className="space-y-4">
        <BackLink />
        <DocumentHeader doc={doc} aiAvailable={aiAvailable} />
        <Card className="p-6">
          <div className="flex flex-col items-center gap-3 text-center">
            {processing ? (
              <span aria-hidden className="relative h-10 w-10">
                <span className="absolute inset-0 animate-ping rounded-full bg-hl/40" />
                <span className="absolute inset-2 rounded-full bg-hl-deep" />
              </span>
            ) : (
              <FileText className="h-10 w-10 text-ink-300" aria-hidden />
            )}
            <h2 className="font-display text-2xl font-normal text-ink-950">{heading}</h2>
            <p className="max-w-md text-sm text-ink-500">{body}</p>
            {processing && (
              <div className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-ink-100">
                <div
                  className="h-full rounded-full bg-hl-deep transition-all duration-300 ease-ink"
                  style={{ width: `${Math.round(doc.progress * 100)}%` }}
                />
              </div>
            )}
            {!processing && hasText && (
              <Button onClick={() => retryAnalysis(doc)}>
                <RefreshCw className="h-4 w-4" /> Analyse now
              </Button>
            )}
          </div>
        </Card>
        {doc.chunks.length > 0 && <SourceTab doc={doc} page={targetPage} />}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <BackLink />
      {doc.isDemo && <SampleNotice />}
      <DocumentHeader doc={doc} aiAvailable={aiAvailable} />
      <EngineNotice doc={doc} aiAvailable={aiAvailable} onReanalyse={() => retryAnalysis(doc)} />
      <Tabs tabs={tabs} active={tab} onChange={setTab} className="rounded-t-xl bg-white" />

      <div className="rounded-b-xl">
        {tab === "overview" && (
          <OverviewTab doc={doc} linkedTaskCount={linkedTasks.length} dateFormat={settings.dateFormat} />
        )}
        {tab === "info" && <InfoTab doc={doc} />}
        {tab === "deadlines" && (
          <DeadlinesTab doc={doc} dateFormat={settings.dateFormat} timezone={settings.timezone} />
        )}
        {tab === "checklist" && <ChecklistTab doc={doc} />}
        {tab === "source" && <SourceTab doc={doc} page={targetPage} />}
        {tab === "ask" && <ChatPanel documents={[doc]} />}
      </div>
    </div>
  );
}

function BackLink() {
  return (
    <Link
      href="/app/documents"
      className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-500 hover:text-ink-800"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden /> All documents
    </Link>
  );
}

/** Shown on the sample notice ("Explore Demo"): what you're looking at, and the way into setup. */
function SampleNotice() {
  return (
    <div className="on-ink flex flex-col gap-3 rounded-xl bg-ink-950 px-4 py-3.5 text-paper shadow-sheet sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm leading-relaxed text-paper/75">
        <span className="font-semibold text-paper">This is a sample notice.</span> Everything below was read from it:
        deadlines, a checklist, fees, rules and the source text. Try the Ask AI tab, then build a plan from your own
        documents.
      </p>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Link
          href="/app/plan"
          className="inline-flex h-9 items-center rounded-lg border border-white/20 px-3 text-sm font-medium text-paper hover:border-white/50"
        >
          See its plan
        </Link>
        <Link
          href="/app/start"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-hl px-3 text-sm font-semibold text-ink-950 hover:bg-hl-soft"
        >
          Get started with my documents
        </Link>
      </div>
    </div>
  );
}

function EngineNotice({
  doc,
  aiAvailable,
  onReanalyse,
}: {
  doc: StoredDocument;
  aiAvailable: boolean;
  onReanalyse: () => void;
}) {
  if (doc.isDemo || doc.analysis?.engine !== "offline") return null;
  const note = doc.analysis.engineNote;
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-ink-200 bg-white px-4 py-3 shadow-soft sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-2.5">
        <ScanText className="mt-0.5 h-4 w-4 shrink-0 text-ink-600" aria-hidden />
        <p className="text-sm text-ink-700">
          <span className="font-semibold text-ink-900">Read offline by NoticePilot.</span>{" "}
          {note ??
            "Every item below is quoted from your document and can be checked against the source. Dates that are vague or relative are marked for confirmation."}
          {!aiAvailable && !note && (
            <span className="text-ink-500"> Add a Gemini API key for deeper AI analysis.</span>
          )}
        </p>
      </div>
      {aiAvailable && (
        <Button size="sm" variant="outline" onClick={onReanalyse} className="shrink-0">
          <Sparkles className="h-3.5 w-3.5" /> Analyse with AI
        </Button>
      )}
    </div>
  );
}

function DocumentHeader({ doc, aiAvailable }: { doc: StoredDocument; aiAvailable: boolean }) {
  const { retryAnalysis } = useUpload();
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-500">
          {doc.name}
        </p>
        <h1 className="mt-2 font-display text-[32px] font-normal leading-[1.08] tracking-tight text-ink-950 sm:text-[38px]">
          {doc.analysis?.document.title ?? doc.name}
        </h1>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <CategoryBadge category={doc.category} />
          <StatusBadge status={doc.status} />
          {doc.isDemo && <Badge tone="info">Demo</Badge>}
          {doc.analysis?.engine === "offline" && !doc.isDemo && <Badge tone="neutral">Offline analysis</Badge>}
          {doc.analysis?.engine === "ai" && <Badge tone="success">AI analysis</Badge>}
          {doc.pageCount !== null && (
            <span className="font-mono text-[11px] text-ink-500">{doc.pageCount} pages</span>
          )}
        </div>
      </div>
      {doc.status === "ready" && !doc.analysis && !doc.isDemo && (
        <Button variant="outline" onClick={() => retryAnalysis(doc)}>
          <RefreshCw className="h-4 w-4" /> {aiAvailable ? "Analyse with AI" : "Analyse now"}
        </Button>
      )}
    </div>
  );
}

function OverviewTab({
  doc,
  linkedTaskCount,
  dateFormat,
}: {
  doc: StoredDocument;
  linkedTaskCount: number;
  dateFormat: "dd/mm/yyyy" | "mm/dd/yyyy" | "iso";
}) {
  const a = doc.analysis!;
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <div className="px-5 pt-5">
          <h3 className="font-display text-[22px] font-normal leading-none text-ink-950">Summary</h3>
        </div>
        <div className="px-5 py-4">
          <p className="text-[15px] leading-relaxed text-ink-800">{a.document.summary}</p>
          <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            <MetaItem label="Issuing organisation" value={a.document.organisation} />
            <MetaItem
              label="Issue date"
              value={a.document.issueDate ? formatIsoDate(a.document.issueDate, "dd/mm/yyyy") : null}
            />
            <MetaItem
              label="Intended audience"
              value={a.document.audience.length ? a.document.audience.join(", ") : null}
            />
            <MetaItem label="Category" value={a.document.category} />
          </dl>
        </div>
      </Card>
      <Card>
        <div className="px-5 pt-5">
          <h3 className="font-display text-[22px] font-normal leading-none text-ink-950">At a glance</h3>
        </div>
        <div className="grid grid-cols-2 gap-3 px-5 py-4">
          <GlanceStat value={a.dates.length} label="Dates extracted" />
          <GlanceStat value={a.tasks.length} label="Tasks suggested" />
          <GlanceStat value={linkedTaskCount} label="Tasks approved" />
          <GlanceStat value={a.attentionItems.length} label="Attention items" tone="warning" />
        </div>
        {a.attentionItems.length > 0 && (
          <div className="px-5 pb-5">
            <p className="flex items-center gap-1.5 text-xs font-medium text-amber-600">
              <TriangleAlert className="h-3.5 w-3.5" />
              {a.attentionItems.length} item{a.attentionItems.length === 1 ? "" : "s"} may need your confirmation.
            </p>
          </div>
        )}
      </Card>

      <ComingUp doc={doc} dateFormat={dateFormat} />

      {a.attentionItems.length > 0 && (
        <Card className={cn(upcomingDates(doc).length > 0 ? "lg:col-span-2" : "lg:col-span-3")}>
          <div className="px-5 pt-5">
            <h3 className="flex items-center gap-2 font-display text-[22px] font-normal leading-none text-ink-950">
              <TriangleAlert className="h-4 w-4 text-amber-600" aria-hidden /> Needs your attention
            </h3>
          </div>
          <ul className="space-y-3 px-5 py-4">
            {a.attentionItems.map((item) => (
              <li
                key={item.id}
                className={cn(
                  "rounded-lg border-l-[3px] bg-ink-50/60 px-3 py-2.5",
                  item.severity === "high" ? "border-l-rose-500" : item.severity === "medium" ? "border-l-amber-500" : "border-l-ink-300",
                )}
              >
                <p className="text-sm font-semibold text-ink-900">{item.title}</p>
                <p className="mt-0.5 text-sm text-ink-600">{item.description}</p>
                {item.source?.quote && item.source.quote !== item.description && (
                  <div className="mt-2">
                    <SourceCitation source={item.source} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function upcomingDates(doc: StoredDocument) {
  return (doc.analysis?.dates ?? [])
    .filter((d) => d.normalisedDate)
    .sort((x, y) => (x.normalisedDate! < y.normalisedDate! ? -1 : 1))
    .slice(0, 5);
}

function ComingUp({ doc, dateFormat }: { doc: StoredDocument; dateFormat: "dd/mm/yyyy" | "mm/dd/yyyy" | "iso" }) {
  const dates = upcomingDates(doc);
  if (dates.length === 0) return null;
  return (
    <Card className={cn(doc.analysis?.attentionItems.length ? "" : "lg:col-span-3")}>
      <div className="px-5 pt-5">
        <h3 className="font-display text-[22px] font-normal leading-none text-ink-950">Key dates</h3>
      </div>
      <ol className="relative space-y-1 px-5 py-4 before:absolute before:bottom-6 before:left-[25px] before:top-6 before:w-px before:bg-ink-200">
        {dates.map((d) => (
          <li key={d.id} className="relative flex gap-3 py-1.5">
            <span
              aria-hidden
              className={cn(
                "relative z-10 mt-1.5 h-[11px] w-[11px] shrink-0 rounded-full border border-ink-950/10 ring-4",
                d.requiresConfirmation ? "bg-amber-400 ring-amber-100" : "bg-white ring-ink-200",
              )}
            />
            <div className="min-w-0">
              <p className="text-sm font-medium leading-snug text-ink-900">{d.title}</p>
              <p className="mt-0.5 font-mono text-[11px] text-ink-500">
                {formatIsoDate(d.normalisedDate, dateFormat)}
                {d.requiresConfirmation ? " · confirm" : ""}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function MetaItem({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-ink-500">{label}</dt>
      <dd className="text-sm font-medium text-ink-800">{value ?? "Not stated"}</dd>
    </div>
  );
}

function GlanceStat({
  value,
  label,
  tone,
}: {
  value: number;
  label: string;
  tone?: "warning";
}) {
  return (
    <div className="rounded-lg border border-ink-200/70 bg-ink-50 p-3">
      <p className={cn("font-mono text-[28px] font-medium leading-none tabular-nums", tone === "warning" ? "text-amber-700" : "text-ink-950")}>
        {String(value).padStart(2, "0")}
      </p>
      <p className="mt-1.5 text-xs text-ink-500">{label}</p>
    </div>
  );
}

function InfoTab({ doc }: { doc: StoredDocument }) {
  const a = doc.analysis!;
  const info = a.importantInformation;
  const groups = useMemo(() => {
    const map = new Map<string, typeof info>();
    for (const item of info) {
      const list = map.get(item.category) ?? [];
      list.push(item);
      map.set(item.category, list);
    }
    return Array.from(map.entries());
  }, [info]);

  const empty =
    info.length === 0 && a.fees.length === 0 && a.requiredDocuments.length === 0 && a.eligibility.length === 0;
  if (empty) {
    return <p className="px-1 py-6 text-sm text-ink-500">No important information extracted.</p>;
  }

  return (
    <div className="space-y-6">
      {(a.fees.length > 0 || a.requiredDocuments.length > 0 || a.eligibility.length > 0) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {a.fees.length > 0 && (
            <Card className="p-4">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900">
                <Wallet className="h-4 w-4 text-ink-500" aria-hidden /> Fees &amp; payments
              </h3>
              <ul className="mt-3 space-y-3">
                {a.fees.map((f) => (
                  <li key={f.id}>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-sm font-medium text-ink-800">{f.label}</span>
                      <span className="shrink-0 font-mono text-[15px] font-medium text-ink-950">
                        {f.currency ?? ""}
                        {f.amount ?? "—"}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-ink-500">
                      {[f.dueDate ? `Due ${formatIsoDate(f.dueDate, "dd/mm/yyyy")}` : null, f.lateFee ? `Late: ${f.lateFee}` : null, f.reason]
                        .filter(Boolean)
                        .join(" · ") || "No due date stated"}
                    </p>
                    {f.source?.quote && (
                      <div className="mt-1.5">
                        <SourceCitation source={f.source} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {a.requiredDocuments.length > 0 && (
            <Card className="p-4">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900">
                <ClipboardCheck className="h-4 w-4 text-ink-500" aria-hidden /> Documents to bring
              </h3>
              <ul className="mt-3 space-y-2.5">
                {a.requiredDocuments.map((r) => (
                  <li key={r.id} className="flex gap-2">
                    <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-ink-400" aria-hidden />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink-800">{r.title}</p>
                      {r.description && r.description !== r.title && (
                        <p className="text-xs text-ink-500">{r.description}</p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {a.eligibility.length > 0 && (
            <Card className="p-4">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900">
                <UserCheck className="h-4 w-4 text-ink-500" aria-hidden /> Eligibility
              </h3>
              <ul className="mt-3 space-y-3">
                {a.eligibility.map((e) => (
                  <li key={e.id}>
                    <p className="text-sm font-medium text-ink-800">{e.title}</p>
                    <p className="mt-0.5 text-xs text-ink-500">{e.description}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
      {groups.map(([category, items]) => (
        <div key={category}>
          <h3 className="mb-2 font-mono text-[11px] uppercase tracking-[0.14em] text-ink-500">{category}</h3>
          <div className="space-y-2">
            {items.map((item) => (
              <Card key={item.id} className="p-4">
                <p className="text-sm font-semibold text-ink-900">{item.title}</p>
                <p className="mt-0.5 text-sm text-ink-600">{item.description}</p>
                {item.source?.quote && (
                  <div className="mt-2">
                    <SourceCitation source={item.source} />
                  </div>
                )}
              </Card>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function DeadlinesTab({
  doc,
  dateFormat,
  timezone,
}: {
  doc: StoredDocument;
  dateFormat: "dd/mm/yyyy" | "mm/dd/yyyy" | "iso";
  timezone: string;
}) {
  const dates = doc.analysis!.dates;
  const sorted = useMemo(() => {
    return [...dates].sort((a, b) => {
      if (a.normalisedDate && b.normalisedDate) return a.normalisedDate < b.normalisedDate ? -1 : 1;
      if (a.normalisedDate) return -1;
      if (b.normalisedDate) return 1;
      return 0;
    });
  }, [dates]);

  if (sorted.length === 0) {
    return <p className="px-1 py-6 text-sm text-ink-500">No dates were extracted from this document.</p>;
  }

  return (
    <div className="space-y-2">
      <p className="text-xs text-ink-500">
        Confirmed dates are shown with a solid treatment; uncertain dates have a dashed amber outline.
      </p>
      {sorted.map((d) => (
        <Card
          key={d.id}
          className={cn(
            "p-4",
            d.requiresConfirmation && "border-dashed border-amber-500/80 bg-amber-50/40",
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink-900">{d.title}</p>
              <p className="mt-1 text-sm text-ink-600">
                <span className={cn("font-mono text-[13px] font-medium", d.normalisedDate ? "text-ink-950" : "text-amber-800")}>
                  {d.normalisedDate
                    ? formatIsoDate(d.normalisedDate, dateFormat)
                    : "No confirmed date"}
                </span>
                <span className="text-ink-400"> · “{d.originalExpression}”</span>
              </p>
              {d.requiresConfirmation && d.reason && (
                <p className="mt-1 text-xs text-amber-700">{d.reason}</p>
              )}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <ConfidenceBadge confidence={d.confidence} />
              <Badge tone="neutral">{d.type}</Badge>
            </div>
          </div>
          {d.source?.quote && (
            <div className="mt-2">
              <SourceCitation source={d.source} />
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}

function SourceTab({ doc, page }: { doc: StoredDocument; page: number | null }) {
  const [view, setView] = useState<"text" | "original">("text");
  return (
    <div className="space-y-3">
      <div className="inline-flex rounded-lg border border-ink-200 bg-white p-0.5 text-sm" role="tablist" aria-label="Source view">
        {(
          [
            ["text", "Extracted text"],
            ["original", "Original file"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={view === value}
            onClick={() => setView(value)}
            className={cn(
              "rounded-md px-3 py-1.5 font-medium transition-colors",
              view === value ? "bg-ink-950 text-paper" : "text-ink-600 hover:text-ink-900",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {view === "original" ? (
        <Card className="p-5">
          <OriginalViewer doc={doc} page={page} />
        </Card>
      ) : (
        <ExtractedText doc={doc} />
      )}
    </div>
  );
}

function ExtractedText({ doc }: { doc: StoredDocument }) {
  if (doc.chunks.length === 0) {
    return <p className="px-1 py-6 text-sm text-ink-500">No extracted text is available.</p>;
  }
  return (
    <Card className="p-5">
      <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1 scrollbar-thin">
        {doc.chunks.map((chunk) => (
          <div key={chunk.id} id={chunk.page ? `page-${chunk.page}` : undefined}>
            {chunk.page !== null && (
              <div className="mb-2 flex items-center gap-2">
                <span className="rounded-md bg-ink-950 px-2 py-0.5 font-mono text-[11px] font-medium text-paper">
                  Page {chunk.page}
                </span>
                <span className="h-px flex-1 bg-ink-200" />
              </div>
            )}
            <p className="whitespace-pre-wrap text-[16px] leading-[1.65] text-ink-800 [font-family:Georgia,'Times_New_Roman',serif]">
              {chunk.text}
            </p>
          </div>
        ))}
      </div>
    </Card>
  );
}
