import Dexie, { type Table } from "dexie";
import type {
  Conversation,
  Settings,
  StoredDocument,
  StoredFile,
  Task,
} from "@/types";

export class NoticePilotDB extends Dexie {
  documents!: Table<StoredDocument, string>;
  tasks!: Table<Task, string>;
  settings!: Table<Settings, string>;
  conversations!: Table<Conversation, string>;
  /** Original uploaded files, keyed by document id. Kept apart so document lists stay light. */
  files!: Table<StoredFile, string>;

  constructor() {
    super("noticepilot");
    this.version(1).stores({
      documents: "id, name, category, status, createdAt, updatedAt, isDemo",
      tasks: "id, status, priority, dueDate, documentId, createdAt, updatedAt",
      settings: "id",
      conversations: "id, updatedAt, createdAt",
    });
    this.version(2).stores({
      documents: "id, name, category, status, createdAt, updatedAt, isDemo",
      tasks: "id, status, priority, dueDate, documentId, createdAt, updatedAt",
      settings: "id",
      conversations: "id, updatedAt, createdAt",
      files: "id",
    });
  }
}

// Instantiated lazily to avoid touching IndexedDB during SSR / module eval in tests.
let _db: NoticePilotDB | null = null;

export function getDb(): NoticePilotDB {
  if (!_db) _db = new NoticePilotDB();
  return _db;
}

export const SETTINGS_KEY = "user";
