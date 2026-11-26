import { z } from "zod";
import type { Conversation, Settings, StoredDocument, Task } from "@/types";

/**
 * Strict schemas for a NoticePilot backup file. Every record is validated
 * before anything in local storage is touched, so a malformed or tampered
 * backup is rejected up front instead of failing halfway through a restore.
 *
 * The schemas mirror the stored types in `@/types` field-for-field, so a
 * valid backup round-trips without losing data.
 */

export const BACKUP_APP_ID = "noticepilot";
export const BACKUP_VERSION = 1;

const id = z.string().min(1).max(200);
const timestamp = z.number().finite().nonnegative();
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "expected a YYYY-MM-DD date")
  .nullable();

const sourceRef = z.object({
  page: z.number().int().positive().nullable(),
  section: z.string().nullable(),
  quote: z.string(),
  verified: z.boolean().optional(),
});

const category = z.enum([
  "notice",
  "syllabus",
  "assignment",
  "exam_timetable",
  "registration",
  "other",
]);
const priority = z.enum(["low", "medium", "high", "urgent"]);
const confidence = z.enum(["high", "medium", "low"]);
const processingStatus = z.enum([
  "waiting",
  "extracting",
  "ocr",
  "analyzing",
  "verifying",
  "ready",
  "failed",
  "cancelled",
]);

const analysis = z.object({
  document: z.object({
    title: z.string(),
    category,
    organisation: z.string().nullable(),
    issueDate: z.string().nullable(),
    summary: z.string(),
    audience: z.array(z.string()),
  }),
  importantInformation: z.array(
    z.object({
      id,
      title: z.string(),
      description: z.string(),
      category: z.string(),
      source: sourceRef,
    }),
  ),
  dates: z.array(
    z.object({
      id,
      title: z.string(),
      originalExpression: z.string(),
      normalisedDate: isoDate,
      type: z.enum(["deadline", "examination", "event", "registration", "payment", "other"]),
      confidence,
      requiresConfirmation: z.boolean(),
      reason: z.string().nullable(),
      source: sourceRef,
    }),
  ),
  tasks: z.array(
    z.object({
      id,
      title: z.string(),
      description: z.string(),
      priority,
      dueDate: isoDate,
      requiresConfirmation: z.boolean(),
      source: sourceRef,
    }),
  ),
  requiredDocuments: z.array(
    z.object({ id, title: z.string(), description: z.string(), source: sourceRef }),
  ),
  eligibility: z.array(
    z.object({ id, title: z.string(), description: z.string(), source: sourceRef }),
  ),
  fees: z.array(
    z.object({
      id,
      label: z.string(),
      amount: z.string().nullable(),
      currency: z.string().nullable(),
      reason: z.string().nullable(),
      dueDate: isoDate,
      lateFee: z.string().nullable(),
      source: sourceRef,
    }),
  ),
  attentionItems: z.array(
    z.object({
      id,
      title: z.string(),
      description: z.string(),
      severity: confidence,
      source: sourceRef,
    }),
  ),
  engine: z.enum(["ai", "offline"]).optional(),
  engineNote: z.string().nullable().optional(),
});

const storedDocument = z.object({
  id,
  name: z.string().min(1).max(500),
  mimeType: z.string(),
  size: z.number().finite().nonnegative(),
  category: category.nullable(),
  status: processingStatus,
  createdAt: timestamp,
  updatedAt: timestamp,
  isDemo: z.boolean(),
  progress: z.number().finite().min(0).max(1),
  stageLabel: z.string().nullable(),
  chunks: z.array(
    z.object({
      id,
      page: z.number().int().positive().nullable(),
      section: z.string().nullable(),
      text: z.string(),
      order: z.number().int(),
    }),
  ),
  pageCount: z.number().int().nonnegative().nullable(),
  metadata: z
    .object({
      author: z.string().optional(),
      title: z.string().optional(),
      producer: z.string().optional(),
    })
    .nullable(),
  analysis: analysis.nullable(),
  error: z.string().nullable(),
});

const task = z.object({
  id,
  title: z.string().min(1).max(1000),
  description: z.string(),
  priority,
  dueDate: isoDate,
  status: z.enum(["open", "completed"]),
  createdAt: timestamp,
  updatedAt: timestamp,
  documentId: z.string().nullable(),
  suggestionId: z.string().nullable(),
  source: sourceRef.nullable(),
  aiGenerated: z.boolean(),
  requiresConfirmation: z.boolean(),
});

function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const settings = z
  .object({
    displayName: z.string().max(200),
    timezone: z.string().refine(isValidTimezone, "unknown timezone"),
    dateFormat: z.enum(["dd/mm/yyyy", "mm/dd/yyyy", "iso"]),
    // Older backups carry an unused "theme" field; it is accepted and dropped below.
    theme: z.enum(["light", "dark", "system"]).optional(),
    ocrLanguage: z
      .string()
      .regex(/^[a-z_]{3,10}(\+[a-z_]{3,10}){0,3}$/, "unknown OCR language")
      .optional(),
    notifications: z.object({
      inApp: z.boolean(),
      browser: z.boolean(),
      // Older builds did not clamp this input, so clamp instead of rejecting.
      reminderLeadHours: z
        .number()
        .finite()
        .transform((h) => Math.min(168, Math.max(1, Math.round(h)))),
    }),
  })
  .transform(({ theme: _unused, ...rest }) => rest);

const conversation = z.object({
  id,
  title: z.string(),
  documentIds: z.array(z.string()),
  messages: z.array(
    z.object({
      id,
      role: z.enum(["user", "assistant"]),
      content: z.string(),
      createdAt: timestamp,
      sources: z.array(
        z.object({
          documentId: z.string(),
          documentName: z.string(),
          page: z.number().int().positive().nullable(),
          section: z.string().nullable(),
          quote: z.string(),
        }),
      ),
      generalOnly: z.boolean().optional(),
      uncertainty: z.string().nullable().optional(),
      error: z.boolean().optional(),
      pending: z.boolean().optional(),
      engine: z.enum(["ai", "offline"]).optional(),
      grounded: z.boolean().optional(),
      unmatchedQuotes: z.number().int().nonnegative().optional(),
    }),
  ),
  createdAt: timestamp,
  updatedAt: timestamp,
});

function uniqueIds<T extends { id: string }>(label: string) {
  return (rows: T[], ctx: z.RefinementCtx) => {
    const seen = new Set<string>();
    rows.forEach((row, i) => {
      if (seen.has(row.id)) {
        ctx.addIssue({
          code: "custom",
          path: [i, "id"],
          message: `duplicate ${label} id "${row.id}"`,
        });
      }
      seen.add(row.id);
    });
  };
}

export const backupSchema = z.object({
  app: z.literal(BACKUP_APP_ID),
  version: z.literal(BACKUP_VERSION),
  exportedAt: z.string(),
  documents: z.array(storedDocument).superRefine(uniqueIds("document")),
  tasks: z.array(task).superRefine(uniqueIds("task")),
  settings: settings.nullable().optional().default(null),
  conversations: z
    .array(conversation)
    .superRefine(uniqueIds("conversation"))
    .optional()
    .default([]),
});

export interface BackupPayload {
  app: typeof BACKUP_APP_ID;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  documents: StoredDocument[];
  tasks: Task[];
  settings: Settings | null;
  conversations: Conversation[];
}

export type ParseBackupResult =
  | { ok: true; backup: BackupPayload }
  | { ok: false; error: string };

function formatPath(path: PropertyKey[]): string {
  return path
    .map((p, i) => (typeof p === "number" ? `[${p}]` : i === 0 ? String(p) : `.${String(p)}`))
    .join("");
}

/** Validate an unknown JSON value as a NoticePilot backup. Never throws. */
export function parseBackup(data: unknown): ParseBackupResult {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, error: "This file is not a NoticePilot backup." };
  }
  const raw = data as { app?: unknown; version?: unknown };
  if (raw.app !== BACKUP_APP_ID) {
    return { ok: false, error: "This file is not a NoticePilot backup." };
  }
  if (typeof raw.version === "number" && raw.version > BACKUP_VERSION) {
    return {
      ok: false,
      error: `This backup was made by a newer version of NoticePilot (format ${raw.version}). Update the app and try again.`,
    };
  }

  const parsed = backupSchema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue ? formatPath(issue.path) : "";
    return {
      ok: false,
      error: `This backup is damaged or incomplete${where ? ` (${where}: ${issue!.message})` : ""}. Nothing was changed.`,
    };
  }
  return { ok: true, backup: parsed.data as BackupPayload };
}
