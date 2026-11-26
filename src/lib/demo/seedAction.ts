import { getDb } from "@/lib/storage/db";
import { buildDemoDocument, buildDemoTasks, DEMO_DOCUMENT_ID } from "./seed";

/**
 * Idempotently load the demonstration document + tasks into local storage.
 * Both are written in one transaction: writing them one by one meant that
 * leaving the page mid-seed kept the sample without its tasks, and because
 * the sample then "existed", the tasks were never added.
 */
export async function seedDemoData(): Promise<{ loaded: boolean; alreadyPresent: boolean }> {
  const db = getDb();
  return db.transaction("rw", db.documents, db.tasks, async () => {
    const existing = await db.documents.get(DEMO_DOCUMENT_ID);
    if (existing) return { loaded: false, alreadyPresent: true };
    await db.documents.put(buildDemoDocument());
    await db.tasks.bulkPut(buildDemoTasks());
    return { loaded: true, alreadyPresent: false };
  });
}
