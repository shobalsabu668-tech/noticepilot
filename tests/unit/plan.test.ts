import { describe, expect, it } from "vitest";
import type { Task } from "@/types";
import { actionLabel, addDays, buildPlan, formatPlanDay, leadDaysFor } from "@/lib/plan/buildPlan";
import { buildDemoDocument, buildDemoTasks, DEMO_WRITTEN_FOR_DATE } from "@/lib/demo/seed";

// Wednesday 25 November 2026.
const NOW = new Date("2026-11-25T12:00:00Z");
const at = { now: NOW, timezone: "UTC" };

function task(id: string, title: string, dueDate: string | null, extra: Partial<Task> = {}): Task {
  return {
    id,
    title,
    description: "",
    priority: "medium",
    dueDate,
    status: "open",
    createdAt: 0,
    updatedAt: 0,
    documentId: null,
    suggestionId: null,
    source: null,
    aiGenerated: false,
    requiresConfirmation: false,
    ...extra,
  };
}

describe("leadDaysFor", () => {
  it("gives work items more lead time than quick admin, and day-of items none", () => {
    expect(leadDaysFor("Submit Machine Learning assignment", "task")).toBe(5);
    expect(leadDaysFor("Pay hostel fee at the accounts office", "task")).toBe(2);
    expect(leadDaysFor("Complete IA registration through the portal", "task")).toBe(2);
    expect(leadDaysFor("Carry hall ticket and ID card", "task")).toBe(0);
    expect(leadDaysFor("Meet the class coordinator", "task")).toBe(3);
    expect(leadDaysFor("Data Structures exam", "exam")).toBe(5);
  });
});

describe("buildPlan", () => {
  it("places each task on the day to start it, grouped by week", () => {
    const plan = buildPlan(
      {
        tasks: [
          task("a", "Submit lab report", "2026-12-04"), // start 29 Nov → this week
          task("b", "Pay exam fee", "2026-12-03"), // start 1 Dec → next week
          task("c", "Bring your ID card", "2026-11-25"), // today
          task("d", "Register for electives", "2027-01-20"), // January 2027
          task("e", "Read the code of conduct", null), // no date
        ],
        documents: [],
      },
      at,
    );
    expect(plan.today).toBe("2026-11-25");
    expect(plan.groups.map((g) => g.label)).toEqual(["Today", "This week", "Next week", "January 2027", "No fixed date"]);
    expect(plan.groups.find((g) => g.id === "this-week")?.range).toBe("26–29 Nov");
    expect(plan.groups.find((g) => g.id === "next-week")?.range).toBe("30 Nov – 6 Dec");
    const byTitle = Object.fromEntries(plan.items.map((i) => [i.title, i]));
    expect(byTitle["Submit lab report"]?.actionDate).toBe("2026-11-29");
    expect(byTitle["Pay exam fee"]?.actionDate).toBe("2026-12-01");
    expect(byTitle["Read the code of conduct"]?.actionDate).toBeNull();
  });

  it("never schedules a start date in the past", () => {
    const plan = buildPlan({ tasks: [task("a", "Submit final project", "2026-11-27")], documents: [] }, at);
    expect(plan.items[0]?.actionDate).toBe("2026-11-25");
    expect(actionLabel(plan.items[0]!, plan.today)).toBe("Start today");
  });

  it("puts overdue tasks first and excludes completed ones", () => {
    const plan = buildPlan(
      {
        tasks: [
          task("a", "Submit essay", "2026-12-10"),
          task("b", "Pay library fine", "2026-11-20"),
          task("c", "Old task", "2026-11-30", { status: "completed" }),
        ],
        documents: [],
      },
      at,
    );
    expect(plan.groups[0]?.id).toBe("overdue");
    expect(plan.nextUp?.title).toBe("Pay library fine");
    expect(plan.stats).toMatchObject({ tasks: 2, overdue: 1, completed: 1 });
    expect(plan.items.some((i) => i.title === "Old task")).toBe(false);
  });

  it("adds exam days from documents with what to bring, skipping range ends", () => {
    const doc = buildDemoDocument(DEMO_WRITTEN_FOR_DATE);
    const plan = buildPlan({ tasks: buildDemoTasks(DEMO_WRITTEN_FOR_DATE), documents: [doc] }, at);
    const exam = plan.items.find((i) => i.kind === "exam");
    expect(exam).toMatchObject({
      title: "IA examinations",
      dueDate: "2026-11-28",
      actionDate: "2026-11-25",
      detail: "Bring: Student identity card, IA hall ticket and passport-sized photograph",
    });
    expect(plan.items.some((i) => /conclude/i.test(i.title))).toBe(false);
    expect(actionLabel(exam!, plan.today)).toBe("Start revising today");
  });

  it("summarises the plan in one readable paragraph", () => {
    const plan = buildPlan({ tasks: buildDemoTasks(DEMO_WRITTEN_FOR_DATE), documents: [buildDemoDocument(DEMO_WRITTEN_FOR_DATE)] }, at);
    expect(plan.summary).toBe(
      "3 tasks and 1 exam from 1 document. 1 is already overdue. " +
        "First up: Complete IA registration on the student portal (was due Tue 24 Nov). " +
        "Busiest stretch: 25–29 Nov, with 2 things due.",
    );
  });

  it("phrases an exam as the first thing to start revising for", () => {
    const doc = buildDemoDocument(DEMO_WRITTEN_FOR_DATE);
    const plan = buildPlan({ tasks: [], documents: [doc] }, at);
    expect(plan.nextUp?.kind).toBe("exam");
    expect(plan.summary).toBe("1 exam from 1 document. First up: start revising for the IA examinations (Sat 28 Nov).");
  });

  it("can be limited to particular documents", () => {
    const doc = buildDemoDocument(DEMO_WRITTEN_FOR_DATE);
    const tasks = [...buildDemoTasks(DEMO_WRITTEN_FOR_DATE), task("manual", "Buy stationery", "2026-11-26")];
    const scoped = buildPlan({ tasks, documents: [doc] }, { ...at, documentIds: [], includeManualTasks: false });
    expect(scoped.items).toEqual([]);
    expect(scoped.summary).toMatch(/Nothing to plan yet/);
    // Hand-made tasks stay in the plan by default, even when documents are filtered.
    const ownOnly = buildPlan({ tasks, documents: [doc] }, { ...at, documentIds: [] });
    expect(ownOnly.items.map((i) => i.title)).toEqual(["Buy stationery"]);
  });

  it("uses the user's timezone to decide what 'today' is", () => {
    // 03:00 UTC on 25 Nov is still 24 Nov in Los Angeles.
    const plan = buildPlan(
      { tasks: [task("a", "Bring ID card", "2026-11-24")], documents: [] },
      { now: new Date("2026-11-25T03:00:00Z"), timezone: "America/Los_Angeles" },
    );
    expect(plan.today).toBe("2026-11-24");
    expect(plan.groups[0]?.id).toBe("today");
  });
});

describe("date helpers", () => {
  it("formats and shifts calendar days without timezone drift", () => {
    expect(formatPlanDay("2026-11-25")).toBe("Wed 25 Nov");
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
  });
});
