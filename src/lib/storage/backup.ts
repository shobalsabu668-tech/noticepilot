import type { StoredDocument } from "@/types";
import { getDb, SETTINGS_KEY } from "@/lib/storage/db";
import {
  getSettings,
  listConversations,
  listDocuments,
  listTasks,
} from "@/lib/storage/repositories";
import {
  BACKUP_APP_ID,
  BACKUP_VERSION,
  parseBackup,
  type BackupPayload,
  type ParseBackupResult,
} from "@/lib/storage/backupSchema";

export { parseBackup };
export type { BackupPayload, ParseBackupResult };

/**
 * - `replace`: local documents, tasks and conversations are deleted and the
 *   backup becomes the only data. Settings are taken from the backup, or reset
 *   to defaults when the backup has none.
 * - `merge`: local data is kept. Backup records are added, and a record with
 *   the same id as a local one overwrites it. Local settings are kept.
 */
export type RestoreMode = "replace" | "merge";

export interface RestoreSummary {
  documents: number;
  tasks: number;
  conversations: number;
  settingsRestored: boolean;
}

export async function buildBackup(): Promise<BackupPayload> {
  const [documents, tasks, settings, conversations] = await Promise.all([
    listDocuments(),
    listTasks(),
    getSettings(),
    listConversations(),
  ]);
  let cleanSettings = null;
  if (settings) {
    const { id: _key, ...rest } = settings as typeof settings & { id?: string };
    cleanSettings = rest;
  }
  return {
    app: BACKUP_APP_ID,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    documents,
    tasks,
    settings: cleanSettings,
    conversations,
  };
}

/**
 * A document that was still processing when the backup was taken can never
 * finish after restore (its pipeline is gone), so mark it as interrupted
 * instead of leaving a progress bar that never moves.
 */
function settleInterrupted(doc: StoredDocument): StoredDocument {
  if (doc.status === "ready" || doc.status === "failed" || doc.status === "cancelled") {
    return doc;
  }
  return {
    ...doc,
    status: "failed",
    stageLabel: "Interrupted",
    error: "Processing had not finished when this backup was made. Upload the file again.",
  };
}

/**
 * Restore a validated backup. All tables are written in one IndexedDB
 * transaction: if any write fails, nothing is changed.
 */
export async function restoreBackup(
  backup: BackupPayload,
  mode: RestoreMode = "merge",
): Promise<RestoreSummary> {
  const db = getDb();
  const documents = backup.documents.map(settleInterrupted);

  await db.transaction(
    "rw",
    [db.documents, db.tasks, db.conversations, db.settings, db.files],
    async () => {
      if (mode === "replace") {
        await db.documents.clear();
        await db.tasks.clear();
        await db.conversations.clear();
        // Backups don't carry original files, so the old ones would be orphans.
        await db.files.clear();
        if (!backup.settings) await db.settings.delete(SETTINGS_KEY);
      }
      await db.documents.bulkPut(documents);
      await db.tasks.bulkPut(backup.tasks);
      await db.conversations.bulkPut(backup.conversations);
      if (backup.settings && mode === "replace") {
        await db.settings.put({ ...backup.settings, id: SETTINGS_KEY } as typeof backup.settings & {
          id: string;
        });
      }
    },
  );

  return {
    documents: documents.length,
    tasks: backup.tasks.length,
    conversations: backup.conversations.length,
    settingsRestored: mode === "replace" && backup.settings !== null,
  };
}

/** Count how many backup records would overwrite existing local records in merge mode. */
export function countOverlaps(
  backup: BackupPayload,
  local: { documentIds: Iterable<string>; taskIds: Iterable<string> },
): { documents: number; tasks: number } {
  const docIds = new Set(local.documentIds);
  const taskIds = new Set(local.taskIds);
  return {
    documents: backup.documents.filter((d) => docIds.has(d.id)).length,
    tasks: backup.tasks.filter((t) => taskIds.has(t.id)).length,
  };
}

export function downloadJson(content: string, filename: string): void {
  const blob = new Blob([content], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".json") ? filename : `${filename}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
