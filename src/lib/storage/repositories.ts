import type {
  Conversation,
  Settings,
  StoredDocument,
  StoredFile,
  Task,
} from "@/types";
import { getDb, SETTINGS_KEY } from "./db";

// ---- Original files ---------------------------------------------------------

/**
 * Keep the original upload so its pages can be shown next to a citation.
 * Best effort: when the browser is out of storage space the document is still
 * processed, just without its original.
 */
export async function saveOriginalFile(id: string, file: File): Promise<boolean> {
  try {
    await getDb().files.put({
      id,
      name: file.name,
      mimeType: file.type || "application/octet-stream",
      size: file.size,
      blob: file,
      storedAt: Date.now(),
    });
    return true;
  } catch {
    return false;
  }
}

export async function getOriginalFile(id: string): Promise<StoredFile | undefined> {
  return getDb().files.get(id);
}

// ---- Documents -------------------------------------------------------------

export async function listDocuments(): Promise<StoredDocument[]> {
  return (await getDb().documents.toArray()).sort(
    (a, b) => b.createdAt - a.createdAt,
  );
}

export async function getDocument(id: string): Promise<StoredDocument | undefined> {
  return getDb().documents.get(id);
}

export async function putDocument(doc: StoredDocument): Promise<void> {
  await getDb().documents.put(doc);
}

export async function updateDocument(
  id: string,
  patch: Partial<StoredDocument>,
): Promise<void> {
  await getDb().documents.update(id, { ...patch, updatedAt: Date.now() });
}

export async function deleteDocument(id: string): Promise<void> {
  await getDb().documents.delete(id);
}

/**
 * Delete a document and, unless `keepTasks` is set, the tasks created from it, in one
 * transaction. Kept tasks are unlinked from the document but keep their source quote.
 */
export async function removeDocumentCascade(id: string, opts: { keepTasks?: boolean } = {}): Promise<void> {
  const db = getDb();
  await db.transaction("rw", [db.documents, db.tasks, db.files, db.conversations], async () => {
    const linked = await db.tasks.where("documentId").equals(id).toArray();
    if (opts.keepTasks) {
      const now = Date.now();
      await db.tasks.bulkPut(linked.map((t) => ({ ...t, documentId: null, suggestionId: null, updatedAt: now })));
    } else {
      await db.tasks.bulkDelete(linked.map((t) => t.id));
    }
    await db.documents.delete(id);
    await db.files.delete(id);
    // Saved chats about this document can no longer be continued or cited.
    const chats = await db.conversations.filter((c) => c.documentIds.includes(id)).primaryKeys();
    await db.conversations.bulkDelete(chats);
  });
}

export async function clearDocuments(): Promise<void> {
  await getDb().documents.clear();
}

// ---- Tasks ------------------------------------------------------------------

export async function listTasks(): Promise<Task[]> {
  return (await getDb().tasks.toArray()).sort((a, b) => {
    if (!a.dueDate && !b.dueDate) return b.createdAt - a.createdAt;
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    return a.dueDate.localeCompare(b.dueDate) || b.createdAt - a.createdAt;
  });
}

export async function getTask(id: string): Promise<Task | undefined> {
  return getDb().tasks.get(id);
}

export async function putTask(task: Task): Promise<void> {
  await getDb().tasks.put(task);
}

export async function updateTask(
  id: string,
  patch: Partial<Task>,
): Promise<void> {
  await getDb().tasks.update(id, { ...patch, updatedAt: Date.now() });
}

export async function deleteTask(id: string): Promise<void> {
  await getDb().tasks.delete(id);
}

export async function clearTasks(): Promise<void> {
  await getDb().tasks.clear();
}

// ---- Settings ----------------------------------------------------------------

export async function getSettings(): Promise<Settings | undefined> {
  return getDb().settings.get(SETTINGS_KEY);
}

/**
 * Apply a change to the stored settings in one read-modify-write transaction.
 * Merging into the latest stored value (not a copy held by a component)
 * means two quick changes can't overwrite each other, and a change made before
 * settings finished loading can't reset the rest to defaults.
 */
export async function patchSettings(patch: Partial<Settings>, defaults: Settings): Promise<void> {
  const db = getDb();
  await db.transaction("rw", db.settings, async () => {
    const current = await db.settings.get(SETTINGS_KEY);
    const base = { ...defaults, ...current };
    await db.settings.put({
      ...base,
      ...patch,
      notifications: { ...base.notifications, ...patch.notifications },
      id: SETTINGS_KEY,
    } as Settings & { id: string });
  });
}

export async function saveSettings(settings: Settings): Promise<void> {
  await getDb().settings.put({ ...settings, id: SETTINGS_KEY } as Settings & {
    id: string;
  });
}

// ---- Conversations -----------------------------------------------------------

export async function listConversations(): Promise<Conversation[]> {
  return (await getDb().conversations.toArray()).sort(
    (a, b) => b.updatedAt - a.updatedAt,
  );
}

export async function getConversation(
  id: string,
): Promise<Conversation | undefined> {
  return getDb().conversations.get(id);
}

export async function putConversation(conv: Conversation): Promise<void> {
  await getDb().conversations.put(conv);
}

export async function deleteConversation(id: string): Promise<void> {
  await getDb().conversations.delete(id);
}

export async function clearConversations(): Promise<void> {
  await getDb().conversations.clear();
}

/**
 * Delete everything NoticePilot keeps in this browser: documents, original
 * files, tasks, conversations and settings in IndexedDB (in one transaction),
 * plus its local- and session-storage keys (reminder history, setup progress,
 * cursor and backup preferences). Meant for shared or lab computers too.
 */
export async function clearAllData(): Promise<void> {
  const db = getDb();
  await db.transaction("rw", [db.documents, db.tasks, db.conversations, db.settings, db.files], async () => {
    await Promise.all([
      db.documents.clear(),
      db.tasks.clear(),
      db.conversations.clear(),
      db.settings.clear(),
      db.files.clear(),
    ]);
  });
  if (typeof window !== "undefined") {
    for (const store of [window.localStorage, window.sessionStorage]) {
      try {
        const keys: string[] = [];
        for (let i = 0; i < store.length; i++) {
          const key = store.key(i);
          if (key?.startsWith("noticepilot")) keys.push(key);
        }
        for (const key of keys) store.removeItem(key);
      } catch {
        /* storage unavailable */
      }
    }
  }
}
