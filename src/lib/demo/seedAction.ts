import { getDb } from "@/lib/storage/db";
import type { StoredDocument, Task } from "@/types";
import {
  buildDemoDocument,
  buildDemoTasks,
  DEMO_DOCUMENT_ID,
  DEMO_WRITTEN_FOR_DATE,
} from "./seed";

const DAY_MS = 86_400_000;
/** Due date of the first demo suggestion on the day the notice was written for. */
const AUTHORED_FIRST_DUE = buildDemoDocument(DEMO_WRITTEN_FOR_DATE).analysis!.tasks[0]!.dueDate!;

/** The `now` a stored sample was built for, recovered from its first due date. */
function builtFor(doc: StoredDocument): Date | null {
  const first = doc.analysis?.tasks[0]?.dueDate;
  if (!first) return null;
  const days = Math.round((Date.parse(first) - Date.parse(AUTHORED_FIRST_DUE)) / DAY_MS);
  const d = new Date(DEMO_WRITTEN_FOR_DATE);
  d.setDate(d.getDate() + days);
  return d;
}

/**
 * Move a stored sample's dates forward to today, in place. The notice and its
 * analysis are rebuilt; demo tasks get the new due date unless the user
 * changed it, and keep their status. Returns true when anything changed.
 */
async function refreshStoredDemo(existing: StoredDocument, now: Date): Promise<boolean> {
  const db = getDb();
  const fresh = buildDemoDocument(now);
  const oldSuggestions = existing.analysis?.tasks ?? [];
  const newSuggestions = fresh.analysis?.tasks ?? [];
  const stale = oldSuggestions.some((t, i) => t.dueDate !== newSuggestions[i]?.dueDate);
  if (!stale) return false;

  await db.documents.put({ ...fresh, createdAt: existing.createdAt });

  const moved = new Map<string, string | null>();
  oldSuggestions.forEach((t, i) => moved.set(`${t.id}:${t.dueDate}`, newSuggestions[i]?.dueDate ?? t.dueDate));
  const oldNow = builtFor(existing);
  const oldSeed = new Map((oldNow ? buildDemoTasks(oldNow) : []).map((t) => [t.id, t]));
  const newSeed = new Map(buildDemoTasks(now).map((t) => [t.id, t]));

  const linked = await db.tasks.where("documentId").equals(DEMO_DOCUMENT_ID).toArray();
  const updates: Task[] = [];
  for (const task of linked) {
    const key = `${task.suggestionId}:${task.dueDate}`;
    // Only move a date the user hasn't changed.
    if (!task.suggestionId || !moved.has(key)) continue;
    const before = oldSeed.get(task.id);
    const after = newSeed.get(task.id);
    const untouched = before && after && task.description === before.description;
    updates.push({
      ...task,
      dueDate: moved.get(key) ?? task.dueDate,
      description: untouched ? after.description : task.description,
      source: after?.source ?? task.source,
      updatedAt: Date.now(),
    });
  }
  if (updates.length) await db.tasks.bulkPut(updates);
  return true;
}

/**
 * Load the demonstration document and tasks into local storage, or bring an
 * already-loaded sample up to date. Both are written in one transaction:
 * writing them one by one meant that leaving the page mid-seed kept the sample
 * without its tasks, and because the sample then "existed", the tasks were
 * never added.
 */
export async function seedDemoData(
  now: Date = new Date(),
): Promise<{ loaded: boolean; alreadyPresent: boolean; refreshed: boolean }> {
  const db = getDb();
  return db.transaction("rw", db.documents, db.tasks, async () => {
    const existing = await db.documents.get(DEMO_DOCUMENT_ID);
    if (!existing) {
      await db.documents.put(buildDemoDocument(now));
      await db.tasks.bulkPut(buildDemoTasks(now));
      return { loaded: true, alreadyPresent: false, refreshed: false };
    }
    const refreshed = await refreshStoredDemo(existing, now);
    return { loaded: false, alreadyPresent: true, refreshed };
  });
}

/** Bring the sample's dates up to date if it is loaded; never adds it. */
export async function refreshDemoIfPresent(now: Date = new Date()): Promise<boolean> {
  const db = getDb();
  return db.transaction("rw", db.documents, db.tasks, async () => {
    const existing = await db.documents.get(DEMO_DOCUMENT_ID);
    return existing ? refreshStoredDemo(existing, now) : false;
  });
}
