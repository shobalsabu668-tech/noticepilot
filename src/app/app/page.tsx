"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  FileText,
  ListChecks,
  Search,
  Sparkles,
  Upload,
} from "lucide-react";
import {
  bucketDeadline,
  DEADLINE_BUCKET_LABELS,
  formatIsoDate,
  formatLongDate,
  greetingForTime,
} from "@/lib/dates";
import { useDocuments, useSettings, useTasks } from "@/hooks/useStore";
import { seedDemoData } from "@/lib/demo/seedAction";
import { DEMO_DOCUMENT_ID } from "@/lib/demo/seed";
import { useUpload } from "@/components/documents/upload-provider";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { PriorityBadge } from "@/components/ui/domain";
import { UploadZone } from "@/components/documents/upload-zone";
import { DocumentCard } from "@/components/documents/document-card";
import { Modal } from "@/components/ui/modal";
import type { Task } from "@/types";

const PRIORITY_ORDER = { urgent: 0, high: 1, medium: 2, low: 3 } as const;

export default function DashboardPage() {
  const { settings } = useSettings();
  const documents = useDocuments();
  const tasks = useTasks();
  const { toast } = useToast();
  const { removeDocument } = useUpload();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [search, setSearch] = useState("");
  const router = useRouter();

  // "Explore Demo" links here with ?demo=1: make sure the sample notice is loaded
  // (it may have been cleared from Settings). seedDemoData() is idempotent.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("demo") !== "1") return;
    void seedDemoData().then((res) => {
      if (res.loaded) toast("Sample document loaded.", "success");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stats = useMemo(() => {
    const pending = tasks.filter((t) => t.status === "open").length;
    const completed = tasks.filter((t) => t.status === "completed").length;
    const upcoming = tasks.filter(
      (t) =>
        t.status === "open" &&
        t.dueDate &&
        ["today", "soon", "upcoming"].includes(
          bucketDeadline(t.dueDate, new Date(), settings.timezone),
        ),
    ).length;
    return {
      documents: documents.length,
      pending,
      upcoming,
      completed,
    };
  }, [documents, tasks, settings.timezone]);

  const priorities = useMemo(() => {
    return tasks
      .filter((t) => t.status === "open")
      .sort((a, b) => {
        const ad = a.dueDate
          ? bucketDeadline(a.dueDate, new Date(), settings.timezone)
          : "upcoming";
        const bd = b.dueDate
          ? bucketDeadline(b.dueDate, new Date(), settings.timezone)
          : "upcoming";
        const bucketRank = { overdue: 0, today: 1, soon: 2, upcoming: 3, none: 4 };
        if (bucketRank[ad] !== bucketRank[bd]) return bucketRank[ad] - bucketRank[bd];
        return PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
      })
      .slice(0, 6);
  }, [tasks, settings.timezone]);

  const deadlines = useMemo(() => {
    return tasks
      .filter((t) => t.status === "open" && t.dueDate)
      .sort((a, b) => (a.dueDate! < b.dueDate! ? -1 : 1))
      .slice(0, 6);
  }, [tasks]);

  const recent = useMemo(
    () => [...documents].sort((a, b) => b.createdAt - a.createdAt).slice(0, 5),
    [documents],
  );

  const insights = useMemo(
    () => buildInsights(documents, tasks, settings.timezone),
    [documents, tasks, settings.timezone],
  );

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = search.trim();
    router.push(q ? `/app/documents?q=${encodeURIComponent(q)}` : "/app/documents");
  };

  const onlySample = documents.length > 0 && documents.every((d) => d.isDemo);

  const removeSample = async () => {
    const sample = documents.find((d) => d.id === DEMO_DOCUMENT_ID);
    if (sample) await removeDocument(sample);
  };

  // A single upload opens straight into its workspace so the result is visible.
  const openStarted = (ids: string[]) => {
    setUploadOpen(false);
    if (ids.length === 1) router.push(`/app/documents/${ids[0]}`);
  };

  return (
    <div className="space-y-6">
      <DashboardHeader
        displayName={settings.displayName}
        timezone={settings.timezone}
        search={search}
        onSearchChange={setSearch}
        onSearchSubmit={submitSearch}
        onUpload={() => setUploadOpen(true)}
        hasDocuments={documents.length > 0}
        onLoadSample={() => router.push("/app/demo")}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Total Documents"
          value={stats.documents}
          href="/app/documents"
          icon={<FileText className="h-5 w-5" />}
        />
        <StatCard
          label="Pending Tasks"
          value={stats.pending}
          href="/app/tasks"
          icon={<ListChecks className="h-5 w-5" />}
        />
        <StatCard
          label="Upcoming Deadlines"
          value={stats.upcoming}
          href="/app/tasks"
          icon={<CalendarClock className="h-5 w-5" />}
        />
        <StatCard
          label="Completed Tasks"
          value={stats.completed}
          href="/app/tasks"
          icon={<CheckCircle2 className="h-5 w-5" />}
        />
      </div>

      {onlySample && <SampleBanner onRemove={removeSample} />}

      {documents.length === 0 && tasks.length === 0 ? (
        <Onboarding onUpload={() => setUploadOpen(true)} />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <TodayPriorities tasks={priorities} dateFormat={settings.dateFormat} timezone={settings.timezone} />
            <RecentDocuments documents={recent} />
          </div>
          <div className="space-y-6">
            <UpcomingDeadlines tasks={deadlines} dateFormat={settings.dateFormat} timezone={settings.timezone} />
            <Insights items={insights} />
          </div>
        </div>
      )}

      <Modal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Upload documents"
        size="lg"
      >
        <UploadZone onStarted={openStarted} />
      </Modal>
    </div>
  );
}

/** Empty dashboard: send people into setup (their own documents) or the sample. */
function Onboarding({ onUpload }: { onUpload: () => void }) {
  const steps = [
    { icon: <Upload className="h-4 w-4" />, label: "Add your notices, timetables or assignment briefs" },
    { icon: <ListChecks className="h-4 w-4" />, label: "Check the deadlines and tasks NoticePilot found" },
    { icon: <CalendarClock className="h-4 w-4" />, label: "Get a dated plan, with reminders" },
  ];
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
      <Card className="relative overflow-hidden p-5 sm:p-7 lg:col-span-3">
        <span aria-hidden className="absolute inset-y-0 left-0 w-1 bg-hl" />
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-500">Start here · about a minute</p>
        <h2 className="mt-2 font-display text-[32px] font-normal leading-tight text-ink-950">
          Turn your documents into a plan
        </h2>
        <ol className="mt-4 space-y-2.5">
          {steps.map((s, i) => (
            <li key={s.label} className="flex items-center gap-3 text-sm text-ink-700">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-ink-950 font-mono text-[11px] text-hl">
                {i + 1}
              </span>
              {s.label}
            </li>
          ))}
        </ol>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:items-center">
          <Link
            href="/app/start"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-brand-600 px-5 text-base font-medium text-white shadow-soft transition-colors hover:bg-brand-700"
          >
            Start setup <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
          <Button variant="ghost" onClick={onUpload}>
            Just upload a file
          </Button>
        </div>
      </Card>
      <Card className="flex flex-col p-5 sm:p-7 lg:col-span-2">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-500">Or look around first</p>
        <h2 className="mt-2 font-display text-[28px] font-normal leading-tight text-ink-950">See a finished example</h2>
        <p className="mt-1.5 text-sm text-ink-500">
          A sample internal-assessment circular, already read: deadlines, fees, an attendance rule and the source
          text for every item.
        </p>
        <div className="mt-auto pt-5">
          <Link
            href="/app/demo"
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-ink-200 bg-white text-sm font-medium text-ink-800 shadow-soft hover:border-ink-900"
          >
            <Sparkles className="h-4 w-4" aria-hidden /> Explore the sample notice
          </Link>
        </div>
      </Card>
    </div>
  );
}

function SampleBanner({ onRemove }: { onRemove: () => void }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-ink-200 bg-white px-4 py-3 shadow-soft sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-2.5">
        <span aria-hidden className="mt-1 h-2 w-2 shrink-0 rounded-full bg-hl-deep" />
        <p className="text-sm text-ink-700">
          <span className="font-semibold text-ink-900">You&apos;re exploring the sample notice.</span>{" "}
          <Link href={`/app/documents/${DEMO_DOCUMENT_ID}`} className="font-medium text-ink-900 underline decoration-hl decoration-2 underline-offset-4">
            Open it
          </Link>{" "}
          to see what NoticePilot found, or set up with your own documents to get your own plan.
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <Link
          href="/app/start"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-sm font-medium text-white hover:bg-brand-700"
        >
          Set up with my documents
        </Link>
        <Button size="sm" variant="ghost" onClick={onRemove}>
          Remove sample
        </Button>
      </div>
    </div>
  );
}

function DashboardHeader({
  displayName,
  timezone,
  search,
  onSearchChange,
  onSearchSubmit,
  onUpload,
  hasDocuments,
  onLoadSample,
}: {
  displayName: string;
  timezone: string;
  search: string;
  onSearchChange: (v: string) => void;
  onSearchSubmit: (e: React.FormEvent) => void;
  onUpload: () => void;
  hasDocuments: boolean;
  onLoadSample: () => void;
}) {
  const now = new Date();
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-500">
          {formatLongDate(now, timezone)}
        </p>
        <h1 className="mt-2 font-display text-[40px] font-normal leading-[1.02] tracking-tight text-ink-950 sm:text-[46px]">
          {greetingForTime(now, timezone)}
          {displayName ? <span className="italic">, {displayName}</span> : ""}
        </h1>
        <p className="mt-2 text-sm text-ink-500">
          Here&apos;s what needs your attention today.
        </p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <form onSubmit={onSearchSubmit} className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" aria-hidden />
          <input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search documents & tasks"
            aria-label="Search documents and tasks"
            className="h-10 w-full rounded-lg border border-ink-200 bg-white pl-9 pr-3 text-sm shadow-soft transition-[border-color,box-shadow] duration-150 placeholder:text-ink-400 hover:border-ink-300 focus:border-ink-900 focus:outline-none focus:ring-[3px] focus:ring-hl/50 sm:w-64"
          />
        </form>
        <Button onClick={onUpload}>
          <Upload className="h-4 w-4" /> Upload
        </Button>
        {!hasDocuments && (
          <Button variant="outline" onClick={onLoadSample}>
            <Sparkles className="h-4 w-4" /> Sample
          </Button>
        )}
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  href,
  icon,
}: {
  label: string;
  value: number;
  href: string;
  icon: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="group relative overflow-hidden rounded-xl border border-ink-200/80 bg-white p-4 shadow-card transition-[transform,box-shadow,border-color] duration-200 ease-ink hover:-translate-y-0.5 hover:border-ink-300 hover:shadow-pop sm:p-5"
    >
      <div className="flex items-center justify-between">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-ink-50 text-ink-700 transition-colors group-hover:bg-hl group-hover:text-ink-950 [&_svg]:h-4 [&_svg]:w-4">
          {icon}
        </span>
        <ArrowRight className="h-4 w-4 text-ink-300 transition-transform duration-200 ease-ink group-hover:translate-x-0.5 group-hover:text-ink-700" aria-hidden />
      </div>
      <p className="mt-5 font-mono text-[34px] font-medium leading-none tabular-nums tracking-tight text-ink-950">
        {String(value).padStart(2, "0")}
      </p>
      <p className="mt-2 text-xs font-medium text-ink-500">{label}</p>
    </Link>
  );
}

function TodayPriorities({
  tasks,
  dateFormat,
  timezone,
}: {
  tasks: Task[];
  dateFormat: "dd/mm/yyyy" | "mm/dd/yyyy" | "iso";
  timezone: string;
}) {
  return (
    <Card>
      <div className="flex items-center justify-between px-5 pt-5">
        <h3 className="font-display text-[22px] font-normal leading-none text-ink-950">Today&apos;s priorities</h3>
        <div className="flex items-center gap-3">
          <Link href="/app/plan" className="text-xs font-medium text-brand-600 hover:text-brand-700">
            Open my plan
          </Link>
          <Link href="/app/tasks" className="text-xs font-medium text-ink-500 hover:text-ink-800">
            All tasks
          </Link>
        </div>
      </div>
      <div className="px-5 py-4">
        {tasks.length === 0 ? (
          <p className="text-sm text-ink-500">Nothing urgent right now.</p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {tasks.map((t) => {
              const bucket = bucketDeadline(t.dueDate, new Date(), timezone);
              return (
                <li key={t.id} className="flex items-center gap-3 py-3">
                  <PriorityDot priority={t.priority} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink-900">{t.title}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-ink-500">
                      {t.dueDate
                        ? `${DEADLINE_BUCKET_LABELS[bucket]} · ${formatIsoDate(t.dueDate, dateFormat)}`
                        : "No deadline"}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}

function PriorityDot({ priority }: { priority: Task["priority"] }) {
  const color = {
    urgent: "bg-rose-500",
    high: "bg-amber-500",
    medium: "bg-sky-500",
    low: "bg-ink-300",
  }[priority];
  return <span className={`h-2 w-2 shrink-0 rounded-full ${color}`} aria-hidden />;
}

function UpcomingDeadlines({
  tasks,
  dateFormat,
  timezone,
}: {
  tasks: Task[];
  dateFormat: "dd/mm/yyyy" | "mm/dd/yyyy" | "iso";
  timezone: string;
}) {
  return (
    <Card>
      <div className="px-5 pt-5">
        <h3 className="font-display text-[22px] font-normal leading-none text-ink-950">Upcoming deadlines</h3>
      </div>
      <div className="px-5 py-4">
        {tasks.length === 0 ? (
          <p className="text-sm text-ink-500">No confirmed deadlines yet.</p>
        ) : (
          <ol className="relative space-y-1 before:absolute before:bottom-3 before:left-[5px] before:top-3 before:w-px before:bg-ink-200">
            {tasks.map((t) => {
              const bucket = bucketDeadline(t.dueDate, new Date(), timezone);
              const dot =
                bucket === "overdue"
                  ? "bg-[#C2321F] ring-rose-100"
                  : bucket === "today"
                    ? "bg-hl-deep ring-hl/30"
                    : "bg-white ring-ink-200";
              const label =
                bucket === "overdue"
                  ? "text-[#C2321F]"
                  : bucket === "today"
                    ? "text-amber-800"
                    : "text-ink-500";
              return (
                <li key={t.id} className="relative flex gap-3 rounded-lg py-2 pl-0 pr-1">
                  <span
                    aria-hidden
                    className={`relative z-10 mt-1.5 h-[11px] w-[11px] shrink-0 rounded-full border border-ink-950/10 ring-4 ${dot}`}
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium leading-snug text-ink-900">{t.title}</p>
                    <p className={`mt-0.5 font-mono text-[11px] ${label}`}>
                      {formatIsoDate(t.dueDate, dateFormat)} ·{" "}
                      {DEADLINE_BUCKET_LABELS[bucket]}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </Card>
  );
}

function RecentDocuments({ documents }: { documents: import("@/types").StoredDocument[] }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-display text-[22px] font-normal leading-none text-ink-950">Recent documents</h3>
        <Link href="/app/documents" className="text-xs font-medium text-brand-600 hover:text-brand-700">
          View all
        </Link>
      </div>
      {documents.length === 0 ? (
        <p className="text-sm text-ink-500">No documents yet.</p>
      ) : (
        documents.map((d) => <DocumentCard key={d.id} doc={d} />)
      )}
    </div>
  );
}

function Insights({ items }: { items: string[] }) {
  return (
    <Card className="relative overflow-hidden border-ink-200/80 bg-white">
      <span aria-hidden className="absolute inset-y-0 left-0 w-1 bg-hl" />
      <div className="px-5 pt-5">
        <h3 className="flex items-center gap-2 font-display text-[22px] font-normal leading-none text-ink-950">
          <Sparkles className="h-4 w-4 text-ink-700" aria-hidden /> Insights
        </h3>
      </div>
      <div className="space-y-2 px-5 py-4">
        {items.length === 0 ? (
          <p className="text-sm text-ink-500">Upload a document to get started.</p>
        ) : (
          items.map((item, i) => (
            <p key={i} className="font-display text-[17px] italic leading-snug text-ink-700">
              {item}
            </p>
          ))
        )}
      </div>
    </Card>
  );
}

function buildInsights(
  documents: import("@/types").StoredDocument[],
  tasks: Task[],
  timezone: string,
): string[] {
  const insights: string[] = [];
  if (documents.length === 0 && tasks.length === 0) return insights;

  const open = tasks.filter((t) => t.status === "open");
  const overdue = open.filter(
    (t) => t.dueDate && bucketDeadline(t.dueDate, new Date(), timezone) === "overdue",
  );
  const weekAhead = open.filter((t) => {
    if (!t.dueDate) return false;
    const bucket = bucketDeadline(t.dueDate, new Date(), timezone);
    return bucket === "today" || bucket === "soon";
  });

  if (open.length > 0) {
    insights.push(
      `You have ${open.length} unfinished task${open.length === 1 ? "" : "s"} and ${weekAhead.length} confirmed deadline${weekAhead.length === 1 ? "" : "s"} in the next few days.`,
    );
  } else {
    insights.push("You're all caught up — no open tasks.");
  }
  if (overdue.length > 0) {
    insights.push(
      `${overdue.length} task${overdue.length === 1 ? " is" : "s are"} overdue and needs your attention.`,
    );
  }
  const needsConfirm = documents.reduce(
    (n, d) => n + (d.analysis?.dates.filter((x) => x.requiresConfirmation).length ?? 0),
    0,
  );
  if (needsConfirm > 0) {
    insights.push(
      `${needsConfirm} date${needsConfirm === 1 ? "" : "s"} across your documents ${needsConfirm === 1 ? "is" : "are"} vague or relative. Confirm ${needsConfirm === 1 ? "it" : "them"} before relying on ${needsConfirm === 1 ? "it" : "them"}.`,
    );
  }
  const unapproved = documents.reduce((n, d) => {
    const approved = new Set(tasks.filter((t) => t.documentId === d.id).map((t) => t.suggestionId));
    return n + (d.analysis?.tasks.filter((s) => !approved.has(s.id)).length ?? 0);
  }, 0);
  if (unapproved > 0) {
    insights.push(
      `${unapproved} suggested task${unapproved === 1 ? " is" : "s are"} waiting for your approval in the documents' Action Checklist.`,
    );
  }
  return insights;
}
