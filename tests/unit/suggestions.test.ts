import { describe, expect, it } from "vitest";
import type { SuggestedTask, Task } from "@/types";
import { carryOverSuggestionIds, hasTaskFor } from "@/lib/tasks/suggestions";

const s = (id: string, title: string, dueDate: string | null = null): SuggestedTask => ({
  id,
  title,
  description: "",
  priority: "medium",
  dueDate,
  requiresConfirmation: false,
  source: { page: null, section: null, quote: "" },
});

const task = (suggestionId: string | null, title: string, dueDate: string | null = null): Task => ({
  id: `t_${title}`,
  title,
  description: "",
  priority: "medium",
  dueDate,
  status: "open",
  createdAt: 0,
  updatedAt: 0,
  documentId: "d1",
  suggestionId,
  source: null,
  aiGenerated: true,
  requiresConfirmation: false,
});

describe("carryOverSuggestionIds", () => {
  const previous = [
    s("old_1", "Complete IA registration on the student portal", "2026-11-24"),
    s("old_2", "Submit Machine Learning Assignment 3", "2026-11-30"),
    s("old_3", "Download the hall ticket"),
  ];

  it("reuses the id of the matching earlier suggestion", () => {
    const next = [
      s("new_a", "Submit Machine Learning assignment (Assignment 3)", "2026-11-30"),
      s("new_b", "Complete IA registration through the student portal", "2026-11-24"),
      s("new_c", "Bring two passport photographs"),
    ];
    const out = carryOverSuggestionIds(previous, next);
    expect(out.map((x) => x.id)).toEqual(["old_2", "old_1", "new_c"]);
  });

  it("never gives two new suggestions the same old id", () => {
    const next = [s("a", "Submit Machine Learning Assignment 3"), s("b", "Submit Machine Learning Assignment 3")];
    const ids = carryOverSuggestionIds(previous, next).map((x) => x.id);
    expect(new Set(ids).size).toBe(2);
    expect(ids).toContain("old_2");
  });

  it("keeps an approved suggestion the new analysis no longer finds", () => {
    const out = carryOverSuggestionIds(previous, [s("x", "Something else entirely")], new Set(["old_3"]));
    expect(out.map((x) => x.id)).toEqual(["x", "old_3"]);
  });
});

describe("hasTaskFor", () => {
  it("matches by suggestion id", () => {
    expect(hasTaskFor(s("old_1", "Anything"), [task("old_1", "Renamed by user")])).toBe(true);
  });

  it("matches an unlinked task with the same title and date", () => {
    const tasks = [task("stale_id", "Pay the exam fee", "2026-12-01")];
    expect(hasTaskFor(s("fresh", "Pay the exam fee.", "2026-12-01"), tasks)).toBe(true);
    expect(hasTaskFor(s("fresh", "Pay the exam fee", "2026-12-02"), tasks)).toBe(false);
  });
});
