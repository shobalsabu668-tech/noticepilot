import type {
  Conversation,
  Settings,
  StoredDocument,
  Task,
} from "@/types";
import { getDb, SETTINGS_KEY } from "./db";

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

export async function clearAllData(): Promise<void> {
  await Promise.all([
    getDb().documents.clear(),
    getDb().tasks.clear(),
    getDb().conversations.clear(),
  ]);
}
