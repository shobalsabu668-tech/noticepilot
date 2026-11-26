import type { SuggestedTask, Task } from "@/types";
import { fuzzyNormalise } from "@/lib/utils";
import { tokenOverlap } from "@/lib/offline/text";

/** How closely two task titles must agree to count as the same task. */
const SAME_TASK_OVERLAP = 0.6;

function sameTitle(a: string, b: string): boolean {
  return fuzzyNormalise(a) === fuzzyNormalise(b);
}

/**
 * Re-analysis produces fresh suggestion ids, but approved tasks are linked to
 * suggestions by id. Give each new suggestion the id of the previous
 * suggestion it matches (same or very similar title), so approved tasks stay
 * linked and are not offered for approval a second time.
 *
 * Previous suggestions that the user approved but that the new analysis no
 * longer finds are kept at the end of the list, so the approved task is still
 * visible next to its source.
 */
export function carryOverSuggestionIds(
  previous: SuggestedTask[],
  next: SuggestedTask[],
  approvedSuggestionIds: ReadonlySet<string> = new Set(),
): SuggestedTask[] {
  const unused = new Set(previous.map((p) => p.id));
  const byId = new Map(previous.map((p) => [p.id, p]));

  const matched = next.map((s) => {
    let best: { id: string; score: number } | null = null;
    for (const id of unused) {
      const p = byId.get(id)!;
      const score = sameTitle(p.title, s.title)
        ? 2
        : tokenOverlap(p.title, s.title) + (p.dueDate && p.dueDate === s.dueDate ? 0.15 : 0);
      if (score >= SAME_TASK_OVERLAP && (!best || score > best.score)) best = { id, score };
    }
    if (!best) return s;
    unused.delete(best.id);
    return { ...s, id: best.id };
  });

  const keptApproved = previous.filter((p) => unused.has(p.id) && approvedSuggestionIds.has(p.id));
  return [...matched, ...keptApproved];
}

/**
 * True when the document already has a task for this suggestion: linked by
 * id, or (for tasks saved before ids were kept) the same title and due date.
 */
export function hasTaskFor(suggestion: SuggestedTask, documentTasks: Task[]): boolean {
  return documentTasks.some(
    (t) =>
      t.suggestionId === suggestion.id ||
      (sameTitle(t.title, suggestion.title) && (t.dueDate ?? null) === (suggestion.dueDate ?? null)),
  );
}
