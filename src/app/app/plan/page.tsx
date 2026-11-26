"use client";

import { useMemo } from "react";
import Link from "next/link";
import { CalendarPlus, Plus } from "lucide-react";
import { useDocuments, useSettings, useTasks } from "@/hooks/useStore";
import { updateTask } from "@/lib/storage/repositories";
import { buildPlan } from "@/lib/plan/buildPlan";
import { buildIcsCalendar, downloadIcsFile } from "@/lib/export/ics";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { PlanStats, PlanView } from "@/components/plan/plan-view";

export default function PlanPage() {
  const documents = useDocuments();
  const tasks = useTasks();
  const { settings } = useSettings();
  const { toast } = useToast();

  // Once you have documents of your own, the sample notice stays out of your plan.
  const scopeIds = useMemo(() => {
    const own = documents.filter((d) => !d.isDemo);
    return (own.length ? own : documents).map((d) => d.id);
  }, [documents]);

  const plan = useMemo(
    () => buildPlan({ tasks, documents }, { timezone: settings.timezone, documentIds: scopeIds }),
    [tasks, documents, settings.timezone, scopeIds],
  );

  const exportCalendar = () => {
    const ids = new Set(plan.items.map((i) => i.taskId).filter(Boolean));
    const list = tasks.filter((t) => ids.has(t.id) && t.dueDate);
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="max-w-2xl">
          <h1 className="font-display text-[40px] font-normal leading-[1.02] tracking-tight text-ink-950 sm:text-[44px]">My Plan</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-600">{plan.summary}</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button variant="outline" onClick={exportCalendar}>
            <CalendarPlus className="h-4 w-4" aria-hidden /> Add to calendar
          </Button>
          <Link
            href="/app/start?step=documents"
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white shadow-soft hover:bg-brand-700"
          >
            <Plus className="h-4 w-4" aria-hidden /> Add documents
          </Link>
        </div>
      </div>

      {plan.items.length > 0 && <PlanStats plan={plan} />}

      <PlanView
        plan={plan}
        onComplete={(id) => {
          void updateTask(id, { status: "completed" });
          toast("Nice, marked as done.", "success");
        }}
        empty={
          <Link
            href="/app/start"
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700"
          >
            Set up my plan
          </Link>
        }
      />
    </div>
  );
}
