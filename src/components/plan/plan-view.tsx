"use client";

import Link from "next/link";
import { CalendarClock, Circle, GraduationCap, ListChecks, PartyPopper, TriangleAlert } from "lucide-react";
import type { Plan, PlanItem } from "@/lib/plan/buildPlan";
import { actionLabel, daysLeft, formatPlanDay } from "@/lib/plan/buildPlan";
import { celebrate } from "@/lib/fx/celebrate";
import { Badge } from "@/components/ui/badge";
import { PriorityBadge } from "@/components/ui/domain";
import { cn } from "@/lib/utils";

const WEEKDAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });

function DateChip({ item }: { item: PlanItem }) {
  if (!item.actionDate) {
    return (
      <span className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-lg border border-dashed border-ink-300 font-mono text-[10px] uppercase leading-tight text-ink-400">
        any
        <br />
        time
      </span>
    );
  }
  const d = new Date(`${item.actionDate}T00:00:00Z`);
  return (
    <span
      className={cn(
        "flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-lg border font-mono leading-none",
        item.overdue
          ? "border-rose-200 bg-rose-50 text-[#A82A1A]"
          : item.kind === "exam"
            ? "border-ink-900 bg-ink-950 text-hl"
            : "border-ink-200 bg-paper-50 text-ink-900",
      )}
      aria-hidden
    >
      <span className="text-[9.5px] uppercase tracking-[0.12em] opacity-70">{WEEKDAY.format(d)}</span>
      <span className="mt-1 text-[19px] font-medium tabular-nums">{d.getUTCDate()}</span>
    </span>
  );
}

function KindIcon({ item }: { item: PlanItem }) {
  const cls = "h-3.5 w-3.5 shrink-0";
  if (item.kind === "exam") return <GraduationCap className={cls} aria-hidden />;
  if (item.kind === "event") return <PartyPopper className={cls} aria-hidden />;
  return <ListChecks className={cls} aria-hidden />;
}

function dueLine(item: PlanItem, today: string): string | null {
  if (!item.dueDate) return null;
  const left = daysLeft(item, today);
  const when = left === 0 ? "today" : left === 1 ? "tomorrow" : left !== null && left > 1 && left <= 14 ? `in ${left} days` : null;
  const label = item.kind === "exam" ? "Exam" : item.kind === "event" ? "On" : "Due";
  return `${label} ${formatPlanDay(item.dueDate)}${when && !item.overdue ? ` · ${when}` : ""}`;
}

function PlanRow({
  item,
  today,
  onComplete,
}: {
  item: PlanItem;
  today: string;
  onComplete?: (taskId: string) => void;
}) {
  const due = dueLine(item, today);
  const action = actionLabel(item, today);
  return (
    <li className="flex items-start gap-3 rounded-xl border border-ink-200/80 bg-white p-3 shadow-card transition-[border-color] duration-150 hover:border-ink-300 sm:p-3.5">
      <DateChip item={item} />
      <div className="min-w-0 flex-1">
        <p className="flex items-start gap-1.5 text-[15px] font-semibold leading-snug text-ink-900">
          <span className="mt-[3px] text-ink-500">
            <KindIcon item={item} />
          </span>
          <span className="min-w-0">{item.title}</span>
        </p>
        <p className="mt-1 font-mono text-[11px] text-ink-500">
          <span className={cn(item.overdue ? "text-[#A82A1A]" : "text-ink-700")}>{action}</span>
          {due && due !== action && <span> · {due}</span>}
        </p>
        {item.detail && <p className="mt-1 text-xs text-ink-600">{item.detail}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <PriorityBadge priority={item.priority} />
          {item.needsConfirmation && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
              <TriangleAlert className="h-3 w-3" aria-hidden /> confirm
            </span>
          )}
          {item.fromSample && <Badge tone="info">Sample</Badge>}
          {item.documentId && item.documentName && (
            <Link
              href={`/app/documents/${item.documentId}`}
              className="max-w-[220px] truncate text-[11px] text-ink-400 hover:text-ink-800"
              title={item.documentName}
            >
              {item.documentName}
            </Link>
          )}
        </div>
      </div>
      {item.taskId && onComplete && (
        <button
          type="button"
          onClick={(e) => {
            celebrate(e.currentTarget);
            onComplete(item.taskId!);
          }}
          className="mt-0.5 shrink-0 rounded-md p-1 text-ink-300 transition-colors hover:text-emerald-600"
          aria-label={`Mark "${item.title}" complete`}
          title="Mark complete"
        >
          <Circle className="h-5 w-5" />
        </button>
      )}
    </li>
  );
}

export function PlanView({
  plan,
  onComplete,
  empty,
}: {
  plan: Plan;
  /** Called with a task id when the user ticks it off. */
  onComplete?: (taskId: string) => void;
  /** Shown when the plan has nothing in it. */
  empty?: React.ReactNode;
}) {
  if (plan.groups.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-ink-300 bg-white/60 px-6 py-10 text-center">
        <CalendarClock className="mx-auto h-8 w-8 text-ink-300" aria-hidden />
        <p className="mt-3 text-sm text-ink-600">{plan.summary}</p>
        {empty && <div className="mt-4 flex justify-center">{empty}</div>}
      </div>
    );
  }
  return (
    <div className="space-y-7">
      {plan.groups.map((group) => (
        <section key={group.id} aria-labelledby={`plan-${group.id}`}>
          <div className="mb-2.5 flex items-baseline justify-between gap-3 border-b border-ink-200 pb-2">
            <h3
              id={`plan-${group.id}`}
              className={cn(
                "font-display text-[24px] font-normal leading-none",
                group.id === "overdue" ? "text-[#A82A1A]" : "text-ink-950",
              )}
            >
              {group.label}
            </h3>
            <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-ink-500">
              {group.range ? `${group.range} · ` : ""}
              {group.items.length} item{group.items.length === 1 ? "" : "s"}
            </span>
          </div>
          <ol className="space-y-2">
            {group.items.map((item) => (
              <PlanRow key={item.id} item={item} today={plan.today} onComplete={onComplete} />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

/** Small stat tiles for a plan header. */
export function PlanStats({ plan }: { plan: Plan }) {
  const tiles = [
    { label: "Tasks", value: plan.stats.tasks },
    { label: "Exams", value: plan.stats.exams },
    { label: "Due this week", value: plan.stats.dueThisWeek },
    { label: "Overdue", value: plan.stats.overdue, warn: plan.stats.overdue > 0 },
  ];
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {tiles.map((t) => (
        <div key={t.label} className="rounded-lg border border-ink-200/80 bg-white px-3 py-2.5 shadow-soft">
          <p className={cn("font-mono text-[24px] font-medium leading-none tabular-nums", t.warn ? "text-[#A82A1A]" : "text-ink-950")}>
            {String(t.value).padStart(2, "0")}
          </p>
          <p className="mt-1 text-[11px] text-ink-500">{t.label}</p>
        </div>
      ))}
    </div>
  );
}
