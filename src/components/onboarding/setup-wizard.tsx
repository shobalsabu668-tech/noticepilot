"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  CalendarPlus,
  Check,
  FileText,
  ListChecks,
  Route,
  Sparkles,
  TriangleAlert,
  X,
} from "lucide-react";
import type { Settings, StoredDocument } from "@/types";
import { DEFAULT_SETTINGS, useDocuments, useSettings, useTasks } from "@/hooks/useStore";
import { getSettings, putTask, saveSettings, updateTask } from "@/lib/storage/repositories";
import { seedDemoData } from "@/lib/demo/seedAction";
import { hasTaskFor } from "@/lib/tasks/suggestions";
import { DEMO_DOCUMENT_ID } from "@/lib/demo/seed";
import { buildPlan, formatPlanDay } from "@/lib/plan/buildPlan";
import { buildIcsCalendar, downloadIcsFile } from "@/lib/export/ics";
import { celebrate } from "@/lib/fx/celebrate";
import { PERMISSION_FAILURE_MESSAGES, requestBrowserNotifications } from "@/lib/tasks/browserNotifications";
import { isProcessingStatus, SUPPORTED_TIMEZONES } from "@/constants";
import { cn, uid } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { CategoryBadge, PriorityBadge } from "@/components/ui/domain";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { UploadZone } from "@/components/documents/upload-zone";
import { useUpload } from "@/components/documents/upload-provider";
import { PlanStats, PlanView } from "@/components/plan/plan-view";

const STEPS = [
  { id: "about", label: "About you" },
  { id: "documents", label: "Your documents" },
  { id: "review", label: "Review" },
  { id: "plan", label: "Your plan" },
] as const;

const SESSION_KEY = "noticepilot.setup";
/** Set once someone has finished setup (read by the dashboard). */
export const ONBOARDED_KEY = "noticepilot.onboarded";
const CONDITIONAL = "(if it applies to you)";

interface SetupState {
  step: number;
  docIds: string[];
}

function readSession(): SetupState | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SetupState>;
    const step = typeof parsed.step === "number" ? Math.min(3, Math.max(0, Math.floor(parsed.step))) : 0;
    const docIds = Array.isArray(parsed.docIds) ? parsed.docIds.filter((x): x is string => typeof x === "string") : [];
    return { step, docIds };
  } catch {
    return null;
  }
}

export function SetupWizard() {
  const router = useRouter();
  const [state, setState] = useState<SetupState | null>(null);

  // Restore progress after a reload; "?step=documents" jumps straight to adding files.
  useEffect(() => {
    const jump = new URLSearchParams(window.location.search).get("step") === "documents";
    setState(jump ? { step: 1, docIds: [] } : (readSession() ?? { step: 0, docIds: [] }));
  }, []);

  useEffect(() => {
    if (state) sessionStorage.setItem(SESSION_KEY, JSON.stringify(state));
  }, [state]);

  if (!state) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-2 w-full" />
        <Skeleton className="h-14 w-2/3" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  const go = (step: number) => {
    setState((s) => (s ? { ...s, step } : s));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const setDocIds = (update: (ids: string[]) => string[]) =>
    setState((s) => (s ? { ...s, docIds: update(s.docIds) } : s));

  const finish = (href: string) => {
    sessionStorage.removeItem(SESSION_KEY);
    router.push(href);
  };

  return (
    <div className="space-y-8">
      <Stepper step={state.step} />
      <div key={state.step} className="animate-page-in">
        {state.step === 0 && <AboutStep onNext={() => go(1)} />}
        {state.step === 1 && (
          <DocumentsStep docIds={state.docIds} setDocIds={setDocIds} onBack={() => go(0)} onNext={() => go(2)} />
        )}
        {state.step === 2 && <ReviewStep docIds={state.docIds} onBack={() => go(1)} onNext={() => go(3)} />}
        {state.step === 3 && <PlanStep docIds={state.docIds} onAddMore={() => go(1)} onFinish={finish} />}
      </div>
    </div>
  );
}

function Stepper({ step }: { step: number }) {
  return (
    <ol className="grid grid-cols-4 gap-2" aria-label="Setup progress">
      {STEPS.map((s, i) => (
        <li key={s.id} aria-current={i === step ? "step" : undefined}>
          <div
            className={cn(
              "h-1 rounded-full transition-colors duration-300",
              i < step ? "bg-ink-900" : i === step ? "bg-hl-deep" : "bg-ink-200",
            )}
          />
          <p
            className={cn(
              "mt-2 flex items-center gap-1 font-mono text-[10.5px] uppercase tracking-[0.12em]",
              i === step ? "text-ink-900" : i < step ? "text-ink-600" : "text-ink-400",
            )}
          >
            {i < step ? <Check className="h-3 w-3" aria-hidden /> : <span className="hidden sm:inline">{String(i + 1).padStart(2, "0")} ·</span>}
            <span className="truncate">{s.label}</span>
          </p>
        </li>
      ))}
    </ol>
  );
}

function StepHeading({ eyebrow, title, children }: { eyebrow: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="max-w-2xl">
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-500">{eyebrow}</p>
      <h1 className="mt-2 font-display text-[38px] font-normal leading-[1.04] tracking-tight text-ink-950 sm:text-[46px]">
        {title}
      </h1>
      {children && <div className="mt-3 text-[15px] leading-relaxed text-ink-600">{children}</div>}
    </div>
  );
}

function StepFooter({ children }: { children: ReactNode }) {
  return (
    <div className="mt-8 flex flex-col-reverse gap-2 border-t border-ink-200 pt-5 sm:flex-row sm:items-center sm:justify-between">
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step 1: about you
// ---------------------------------------------------------------------------

/** Old IANA names some systems still report, mapped to the current ones. */
const TZ_ALIASES: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Dacca": "Asia/Dhaka",
  "Europe/Kiev": "Europe/Kyiv",
};

function canonicalTimezone(tz: string): string {
  const mapped = TZ_ALIASES[tz];
  return mapped && isValidTimezone(mapped) ? mapped : tz;
}

function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function AboutStep({ onNext }: { onNext: () => void }) {
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [timezone, setTimezone] = useState(DEFAULT_SETTINGS.timezone);
  const [dateFormat, setDateFormat] = useState<Settings["dateFormat"]>("dd/mm/yyyy");

  useEffect(() => {
    let alive = true;
    void getSettings().then((stored) => {
      if (!alive) return;
      if (stored) {
        setName(stored.displayName);
        setTimezone(stored.timezone);
        setDateFormat(stored.dateFormat);
      } else {
        // First visit: start from the device's timezone and its usual date order.
        const raw = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const detected = raw ? canonicalTimezone(raw) : "";
        if (detected && isValidTimezone(detected)) {
          setTimezone(detected);
          setDateFormat(detected.startsWith("America/") ? "mm/dd/yyyy" : "dd/mm/yyyy");
        }
      }
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const zones = useMemo(() => {
    const list: string[] = [...SUPPORTED_TIMEZONES];
    if (!list.includes(timezone)) list.unshift(timezone);
    return list;
  }, [timezone]);

  const save = async () => {
    setSaving(true);
    try {
      const current = (await getSettings()) ?? DEFAULT_SETTINGS;
      await saveSettings({ ...current, displayName: name.trim(), timezone, dateFormat });
      onNext();
    } finally {
      setSaving(false);
    }
  };

  const steps = [
    { icon: <FileText className="h-4 w-4" />, title: "Add your documents", text: "Notices, syllabuses, timetables or assignment briefs: PDF, Word, photos or pasted text." },
    { icon: <ListChecks className="h-4 w-4" />, title: "Check what we found", text: "Every deadline, fee and instruction, each quoted from your document. Keep what applies to you." },
    { icon: <Route className="h-4 w-4" />, title: "Get your plan", text: "What to start today, this week and later, with reminders and a calendar file." },
  ];

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start">
      <div>
        <StepHeading
          eyebrow="Welcome to NoticePilot"
          title={
            <>
              Let&apos;s turn your notices into a <span className="hl-mark italic">plan</span>.
            </>
          }
        >
          Give NoticePilot the documents you&apos;re dealing with. It reads them, pulls out what you have to do and
          when, and lays it out as a dated plan. It takes about a minute, and your documents stay on this device.
        </StepHeading>
        <ol className="mt-7 space-y-3">
          {steps.map((s, i) => (
            <li key={s.title} className="flex gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ink-950 text-hl">{s.icon}</span>
              <div>
                <p className="text-sm font-semibold text-ink-900">
                  <span className="font-mono text-[11px] text-ink-400">{String(i + 1).padStart(2, "0")} </span>
                  {s.title}
                </p>
                <p className="text-sm text-ink-500">{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>

      <Card className="p-5 sm:p-6">
        <h2 className="font-display text-[26px] font-normal leading-tight text-ink-950">A little about you</h2>
        <p className="mt-1 text-sm text-ink-500">This makes dates and reminders come out right.</p>
        <div className="mt-5 space-y-5">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-ink-700">What should we call you?</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your first name (optional)" autoComplete="given-name" />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-ink-700">Your timezone</span>
            <Select value={timezone} onChange={(e) => setTimezone(e.target.value)} aria-label="Your timezone">
              {zones.map((tz) => (
                <option key={tz} value={tz}>
                  {tz.replace(/_/g, " ")}
                </option>
              ))}
            </Select>
            <span className="mt-1 block text-xs text-ink-400">Decides what counts as today, overdue and due soon.</span>
          </label>
          <fieldset>
            <legend className="mb-1.5 block text-sm font-medium text-ink-700">How are dates written in your notices?</legend>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["dd/mm/yyyy", "31/12/2026", "Day first"],
                  ["mm/dd/yyyy", "12/31/2026", "Month first"],
                ] as const
              ).map(([value, example, label]) => (
                <label
                  key={value}
                  className={cn(
                    "cursor-pointer rounded-lg border px-3 py-2.5 transition-colors",
                    dateFormat === value || (value === "dd/mm/yyyy" && dateFormat === "iso")
                      ? "border-ink-900 bg-hl/20"
                      : "border-ink-200 bg-white hover:border-ink-400",
                  )}
                >
                  <input
                    type="radio"
                    name="dateFormat"
                    value={value}
                    checked={dateFormat === value || (value === "dd/mm/yyyy" && dateFormat === "iso")}
                    onChange={() => setDateFormat(value)}
                    className="sr-only"
                  />
                  <span className="block font-mono text-[15px] text-ink-950">{example}</span>
                  <span className="block text-xs text-ink-500">{label}</span>
                </label>
              ))}
            </div>
            <span className="mt-1 block text-xs text-ink-400">So a date like 05/12/2026 is read the way your college means it.</span>
          </fieldset>
        </div>
        <Button onClick={save} loading={saving} disabled={!loaded} size="lg" className="mt-6 w-full">
          Continue <ArrowRight className="h-4 w-4" aria-hidden />
        </Button>
        <p className="mt-3 text-center text-xs text-ink-500">
          Just looking?{" "}
          <Link href="/app/demo" className="font-medium text-ink-800 underline decoration-hl decoration-2 underline-offset-4">
            Explore the sample notice
          </Link>
        </p>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step 2: documents
// ---------------------------------------------------------------------------

function countsFor(doc: StoredDocument): string {
  const a = doc.analysis;
  if (!a) return "";
  const parts = [
    `${a.dates.length} date${a.dates.length === 1 ? "" : "s"}`,
    `${a.tasks.length} task${a.tasks.length === 1 ? "" : "s"}`,
  ];
  if (a.fees.length) parts.push(`${a.fees.length} fee${a.fees.length === 1 ? "" : "s"}`);
  return `${parts.join(" · ")} found`;
}

function DocumentsStep({
  docIds,
  setDocIds,
  onBack,
  onNext,
}: {
  docIds: string[];
  setDocIds: (update: (ids: string[]) => string[]) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const documents = useDocuments();
  const { removeDocument } = useUpload();
  const [addingSample, setAddingSample] = useState(false);

  const byId = useMemo(() => new Map(documents.map((d) => [d.id, d])), [documents]);
  const added = docIds.map((id) => ({ id, doc: byId.get(id) }));
  const earlier = documents.filter((d) => !d.isDemo && !docIds.includes(d.id) && d.status === "ready" && d.analysis);
  const waiting = added.filter((a) => !a.doc || isProcessingStatus(a.doc.status));
  const ready = added.filter((a) => a.doc?.status === "ready" && a.doc.analysis);

  const add = (ids: string[]) => setDocIds((prev) => [...prev, ...ids.filter((id) => !prev.includes(id))]);
  const drop = (id: string) => setDocIds((prev) => prev.filter((x) => x !== id));

  const useSample = async () => {
    setAddingSample(true);
    try {
      await seedDemoData();
      add([DEMO_DOCUMENT_ID]);
    } finally {
      setAddingSample(false);
    }
  };

  return (
    <div>
      <StepHeading eyebrow="Step 2 of 4" title="Add what's on your plate">
        Add every notice, timetable or assignment brief you need to act on. NoticePilot reads each one as it arrives.
      </StepHeading>

      <div className="mt-7 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start">
        <div className="space-y-3">
          <UploadZone onStarted={add} />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-500">
            <span>No document handy?</span>
            <button
              type="button"
              onClick={useSample}
              disabled={addingSample || docIds.includes(DEMO_DOCUMENT_ID)}
              className="font-medium text-ink-800 underline decoration-hl decoration-2 underline-offset-4 disabled:no-underline disabled:opacity-50"
            >
              Use the sample notice
            </button>
          </div>
        </div>

        <Card className="p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-ink-900">In your plan</h2>
          {added.length === 0 ? (
            <p className="mt-2 text-sm text-ink-500">Nothing added yet. Documents appear here as soon as you add them.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {added.map(({ id, doc }) => (
                <DocumentRow
                  key={id}
                  id={id}
                  doc={doc}
                  onRemove={() => {
                    drop(id);
                    if (doc && (doc.status === "failed" || doc.status === "cancelled")) void removeDocument(doc);
                  }}
                />
              ))}
            </ul>
          )}

          {earlier.length > 0 && (
            <div className="mt-5 border-t border-ink-100 pt-4">
              <p className="text-xs font-medium text-ink-500">Already in NoticePilot</p>
              <ul className="mt-2 space-y-1.5">
                {earlier.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate text-ink-700">{d.name}</span>
                    <Button size="sm" variant="ghost" onClick={() => add([d.id])}>
                      Add
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </div>

      <StepFooter>
        <Button variant="ghost" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" aria-hidden /> Back
        </Button>
        <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
          {waiting.length > 0 && (
            <span className="text-center text-xs text-ink-500 sm:text-right">
              Reading {waiting.length} document{waiting.length === 1 ? "" : "s"}…
            </span>
          )}
          <Button size="lg" onClick={onNext} disabled={ready.length === 0 || waiting.length > 0}>
            Review what we found <ArrowRight className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      </StepFooter>
    </div>
  );
}

function DocumentRow({ id, doc, onRemove }: { id: string; doc: StoredDocument | undefined; onRemove: () => void }) {
  const processing = !doc || isProcessingStatus(doc.status);
  const failed = doc && (doc.status === "failed" || doc.status === "cancelled");
  const progress = doc ? Math.round(doc.progress * 100) : 3;
  return (
    <li className="rounded-lg border border-ink-200/80 bg-paper-50 px-3 py-2.5">
      <div className="flex items-start gap-2.5">
        <span
          className={cn(
            "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full",
            failed ? "bg-rose-100 text-rose-700" : processing ? "bg-hl/40 text-ink-900" : "bg-emerald-100 text-emerald-700",
          )}
          aria-hidden
        >
          {failed ? <X className="h-3.5 w-3.5" /> : processing ? <span className="h-2 w-2 animate-pulse rounded-full bg-ink-900" /> : <Check className="h-3.5 w-3.5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-ink-900" title={doc?.name}>
            {doc?.analysis?.document.title ?? doc?.name ?? "Starting…"}
          </p>
          <p className={cn("mt-0.5 text-xs", failed ? "text-rose-600" : "text-ink-500")}>
            {failed
              ? doc.error ?? "Couldn't read this document."
              : processing
                ? `${doc?.stageLabel ?? "Starting"} · ${progress}%`
                : countsFor(doc!)}
          </p>
          {processing && (
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-ink-100">
              <div className="h-full rounded-full bg-hl-deep transition-all duration-300 ease-ink" style={{ width: `${progress}%` }} />
            </div>
          )}
        </div>
        {doc?.isDemo && <Badge tone="info">Sample</Badge>}
        <button
          type="button"
          onClick={onRemove}
          className="rounded-md p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-700"
          aria-label={`Remove ${doc?.name ?? id} from the plan`}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </li>
  );
}

// ---------------------------------------------------------------------------
// Step 3: review
// ---------------------------------------------------------------------------

function ReviewStep({ docIds, onBack, onNext }: { docIds: string[]; onBack: () => void; onNext: () => void }) {
  const documents = useDocuments();
  const tasks = useTasks();
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);

  const docs = useMemo(
    () =>
      docIds
        .map((id) => documents.find((d) => d.id === id))
        .filter((d): d is StoredDocument => Boolean(d && d.status === "ready" && d.analysis)),
    [docIds, documents],
  );
  const linked = useMemo(() => new Set(tasks.map((t) => t.suggestionId).filter((x): x is string => Boolean(x))), [tasks]);
  const suggestions = useMemo(() => docs.flatMap((doc) => doc.analysis!.tasks.map((s) => ({ s, doc }))), [docs]);

  // Pre-select everything except instructions aimed at a subgroup ("if it applies to you")
  // and items flagged for confirmation: those wait until the user has checked them.
  useEffect(() => {
    if (selected !== null || docs.length === 0) return;
    setSelected(
      new Set(
        suggestions.filter(({ s }) => !s.title.endsWith(CONDITIONAL) && !s.requiresConfirmation).map(({ s }) => s.id),
      ),
    );
  }, [docs.length, selected, suggestions]);

  const chosen = selected ?? new Set<string>();
  const toAdd = suggestions.filter(
    ({ s, doc }) => chosen.has(s.id) && !linked.has(s.id) && !hasTaskFor(s, tasks.filter((t) => t.documentId === doc.id)),
  );
  const totals = docs.reduce(
    (n, d) => ({ dates: n.dates + d.analysis!.dates.length, fees: n.fees + d.analysis!.fees.length }),
    { dates: 0, fees: 0 },
  );

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev ?? []);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const build = async () => {
    setBusy(true);
    try {
      const now = Date.now();
      for (const { s, doc } of toAdd) {
        await putTask({
          id: uid("task"),
          title: s.title,
          description: s.description,
          priority: s.priority,
          dueDate: s.dueDate,
          status: "open",
          createdAt: now,
          updatedAt: now,
          documentId: doc.id,
          suggestionId: s.id,
          source: s.source,
          aiGenerated: true,
          requiresConfirmation: s.requiresConfirmation,
        });
      }
      // The plan is ready: the paper plane loops the loop where the button was clicked.
      celebrate(null, "big");
      onNext();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <StepHeading eyebrow="Step 3 of 4" title="Here's what we found">
        {suggestions.length} task{suggestions.length === 1 ? "" : "s"}, {totals.dates} date{totals.dates === 1 ? "" : "s"}
        {totals.fees ? ` and ${totals.fees} fee${totals.fees === 1 ? "" : "s"}` : ""} across {docs.length} document
        {docs.length === 1 ? "" : "s"}. Untick anything that doesn&apos;t apply to you. Each item shows the line it came from.
      </StepHeading>

      {suggestions.length > 1 && (
        <div className="mt-5 flex gap-3 text-xs font-medium">
          <button type="button" className="text-ink-700 hover:text-ink-950" onClick={() => setSelected(new Set(suggestions.map(({ s }) => s.id)))}>
            Select all
          </button>
          <button type="button" className="text-ink-700 hover:text-ink-950" onClick={() => setSelected(new Set())}>
            Clear
          </button>
        </div>
      )}

      <div className="mt-4 space-y-4">
        {docs.map((doc) => {
          const a = doc.analysis!;
          const watch = a.attentionItems.filter((x) => x.severity !== "low").slice(0, 3);
          return (
            <Card key={doc.id} className="p-4 sm:p-5">
              <div className="flex flex-wrap items-center gap-2">
                <CategoryBadge category={a.document.category} />
                {doc.isDemo && <Badge tone="info">Sample</Badge>}
                <span className="font-mono text-[11px] text-ink-400">{doc.name}</span>
              </div>
              <h2 className="mt-2 font-display text-[24px] font-normal leading-tight text-ink-950">{a.document.title}</h2>
              <p className="mt-1 line-clamp-2 text-sm text-ink-500">{a.document.summary}</p>

              {a.tasks.length === 0 ? (
                <p className="mt-4 text-sm text-ink-500">No tasks in this one, but its dates still go into your plan.</p>
              ) : (
                <ul className="mt-4 divide-y divide-ink-100 border-t border-ink-100">
                  {a.tasks.map((s) => {
                    const already = linked.has(s.id);
                    return (
                      <li key={s.id}>
                        <label className="flex cursor-pointer items-start gap-3 py-2.5">
                          <input
                            type="checkbox"
                            checked={already || chosen.has(s.id)}
                            disabled={already}
                            onChange={() => toggle(s.id)}
                            className="mt-1 h-4 w-4 shrink-0 rounded border-ink-300 accent-ink-900"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium text-ink-900">{s.title}</span>
                            <span className="mt-1 flex flex-wrap items-center gap-2">
                              <span className="font-mono text-[11px] text-ink-600">
                                {s.dueDate ? `Due ${formatPlanDay(s.dueDate)}` : "No date given"}
                              </span>
                              <PriorityBadge priority={s.priority} />
                              {s.requiresConfirmation && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                                  <TriangleAlert className="h-3 w-3" aria-hidden /> check this
                                </span>
                              )}
                              {already && <span className="text-[11px] text-emerald-700">Already in your tasks</span>}
                            </span>
                            {s.source?.quote && (
                              <span className="mt-1 block truncate text-xs italic text-ink-400" title={s.source.quote}>
                                “{s.source.quote}”
                              </span>
                            )}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}

              {watch.length > 0 && (
                <div className="mt-3 rounded-lg bg-amber-50/70 px-3 py-2.5">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                    <TriangleAlert className="h-3.5 w-3.5" aria-hidden /> Worth double-checking
                  </p>
                  <ul className="mt-1 space-y-0.5">
                    {watch.map((x) => (
                      <li key={x.id} className="text-xs text-amber-900">
                        {x.title}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          );
        })}
      </div>

      <StepFooter>
        <Button variant="ghost" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" aria-hidden /> Add more documents
        </Button>
        <Button size="lg" onClick={build} loading={busy} disabled={docs.length === 0}>
          {toAdd.length ? `Add ${toAdd.length} task${toAdd.length === 1 ? "" : "s"} and build my plan` : "Build my plan"}
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Button>
      </StepFooter>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step 4: the plan
// ---------------------------------------------------------------------------

function PlanStep({
  docIds,
  onAddMore,
  onFinish,
}: {
  docIds: string[];
  onAddMore: () => void;
  onFinish: (href: string) => void;
}) {
  const documents = useDocuments();
  const tasks = useTasks();
  const { settings, updateSettings } = useSettings();
  const { toast } = useToast();
  const [remindersOn, setRemindersOn] = useState(false);

  useEffect(() => {
    localStorage.setItem(ONBOARDED_KEY, new Date().toISOString());
    setRemindersOn(
      settings.notifications.browser && typeof Notification !== "undefined" && Notification.permission === "granted",
    );
  }, [settings.notifications.browser]);

  const plan = useMemo(
    () => buildPlan({ tasks, documents }, { timezone: settings.timezone, documentIds: docIds, includeManualTasks: false }),
    [tasks, documents, settings.timezone, docIds],
  );
  const hasOtherWork = documents.some((d) => !docIds.includes(d.id) && !d.isDemo) || tasks.some((t) => !t.documentId);

  const enableReminders = async () => {
    const outcome = await requestBrowserNotifications();
    if (outcome !== "granted") {
      toast(PERMISSION_FAILURE_MESSAGES[outcome], "info");
      return;
    }
    updateSettings({ notifications: { ...settings.notifications, inApp: true, browser: true } });
    setRemindersOn(true);
    toast(`Reminders are on: ${settings.notifications.reminderLeadHours} hours before each deadline.`, "success");
  };

  const exportCalendar = () => {
    const list = tasks.filter((t) => t.status === "open" && t.dueDate && t.documentId && docIds.includes(t.documentId));
    if (list.length === 0) {
      toast("There are no dated tasks to add to a calendar yet.", "info");
      return;
    }
    downloadIcsFile(buildIcsCalendar(list, {
        documentNames: new Map(documents.map((d) => [d.id, d.name])),
        leadHours: settings.notifications.reminderLeadHours,
        title: "NoticePilot plan",
      }), "noticepilot-plan");
    toast(`Calendar file with ${list.length} deadline${list.length === 1 ? "" : "s"} downloaded.`, "success");
  };

  const name = settings.displayName.trim();

  return (
    <div>
      <StepHeading eyebrow="Step 4 of 4" title={<>Here&apos;s your plan{name ? <span className="italic">, {name}</span> : ""}.</>}>
        {plan.summary}
      </StepHeading>

      <div className="mt-6">
        <PlanStats plan={plan} />
      </div>

      <div className="mt-7 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_290px] lg:items-start">
        <PlanView plan={plan} onComplete={(id) => void updateTask(id, { status: "completed" })} />

        <aside className="space-y-3 lg:sticky lg:top-6">
          <Card className="p-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-ink-900">
              <BellRing className="h-4 w-4 text-ink-600" aria-hidden /> Reminders
            </p>
            <p className="mt-1 text-xs text-ink-500">
              {remindersOn
                ? `On: you'll be reminded ${settings.notifications.reminderLeadHours} hours before each deadline while NoticePilot is open.`
                : "Get a nudge before each deadline. In-app reminders are already on."}
            </p>
            {!remindersOn && (
              <Button size="sm" variant="outline" className="mt-3 w-full" onClick={enableReminders}>
                Turn on browser reminders
              </Button>
            )}
          </Card>
          <Card className="p-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-ink-900">
              <CalendarPlus className="h-4 w-4 text-ink-600" aria-hidden /> Your calendar
            </p>
            <p className="mt-1 text-xs text-ink-500">Add every deadline to Google Calendar, Outlook or Apple Calendar.</p>
            <Button size="sm" variant="outline" className="mt-3 w-full" onClick={exportCalendar}>
              Download calendar file
            </Button>
          </Card>
          <Card className="p-4">
            <Button className="w-full" size="lg" onClick={() => onFinish("/app")}>
              Go to my dashboard <ArrowRight className="h-4 w-4" aria-hidden />
            </Button>
            {hasOtherWork && (
              <Button variant="ghost" className="mt-2 w-full" onClick={() => onFinish("/app/plan")}>
                <Sparkles className="h-4 w-4" aria-hidden /> See my full plan
              </Button>
            )}
            <Button variant="ghost" className="mt-1 w-full" onClick={onAddMore}>
              Add more documents
            </Button>
          </Card>
        </aside>
      </div>
    </div>
  );
}
