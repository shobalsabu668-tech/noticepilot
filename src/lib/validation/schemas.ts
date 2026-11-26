import { z } from "zod";

/** Shared source-reference schema. Page may be null (DOCX/TXT have no page). */
export const sourceRefSchema = z.object({
  page: z
    .union([z.number().int().positive(), z.null()])
    .optional()
    .nullable()
    .default(null),
  section: z.string().nullable().optional().default(null),
  quote: z.string().default(""),
});

export const documentCategorySchema = z.enum([
  "notice",
  "syllabus",
  "assignment",
  "exam_timetable",
  "registration",
  "other",
]);

export const prioritySchema = z.enum(["low", "medium", "high", "urgent"]);

export const dateTypeSchema = z.enum([
  "deadline",
  "examination",
  "event",
  "registration",
  "payment",
  "other",
]);

export const confidenceSchema = z.enum(["high", "medium", "low"]);

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")
  .nullable();

export const analysisSchema = z.object({
  document: z.object({
    title: z.string().min(1, "title required"),
    category: documentCategorySchema.catch("other"),
    organisation: z.string().nullable().catch(null),
    issueDate: z.string().nullable().catch(null),
    summary: z.string().catch(""),
    audience: z.array(z.string()).catch([]),
  }),
  importantInformation: z
    .array(
      z.object({
        title: z.string(),
        description: z.string().catch(""),
        category: z.string().catch("general"),
        source: sourceRefSchema,
      }),
    )
    .catch([]),
  dates: z
    .array(
      z.object({
        title: z.string(),
        originalExpression: z.string().catch(""),
        normalisedDate: isoDateSchema.catch(null),
        type: dateTypeSchema.catch("other"),
        confidence: confidenceSchema.catch("low"),
        requiresConfirmation: z.boolean().catch(true),
        reason: z.string().nullable().catch(null),
        source: sourceRefSchema,
      }),
    )
    .catch([]),
  tasks: z
    .array(
      z.object({
        title: z.string(),
        description: z.string().catch(""),
        priority: prioritySchema.catch("medium"),
        dueDate: isoDateSchema.catch(null),
        requiresConfirmation: z.boolean().catch(false),
        source: sourceRefSchema,
      }),
    )
    .catch([]),
  requiredDocuments: z
    .array(
      z.object({
        title: z.string(),
        description: z.string().catch(""),
        source: sourceRefSchema,
      }),
    )
    .catch([]),
  eligibility: z
    .array(
      z.object({
        title: z.string(),
        description: z.string().catch(""),
        source: sourceRefSchema,
      }),
    )
    .catch([]),
  fees: z
    .array(
      z.object({
        label: z.string(),
        amount: z.string().nullable().catch(null),
        currency: z.string().nullable().catch(null),
        reason: z.string().nullable().catch(null),
        dueDate: isoDateSchema.catch(null),
        lateFee: z.string().nullable().catch(null),
        source: sourceRefSchema,
      }),
    )
    .catch([]),
  attentionItems: z
    .array(
      z.object({
        title: z.string(),
        description: z.string().catch(""),
        severity: confidenceSchema.catch("medium"),
        source: sourceRefSchema,
      }),
    )
    .catch([]),
});

export type AnalysisSchemaInput = z.input<typeof analysisSchema>;
export type AnalysisSchemaOutput = z.output<typeof analysisSchema>;

export const chatResponseSchema = z.object({
  answer: z.string().min(1, "answer required"),
  generalOnly: z.boolean().catch(false),
  uncertainty: z.string().nullable().catch(null),
  quotes: z.array(z.string()).catch([]),
});

export type ChatResponseSchema = z.output<typeof chatResponseSchema>;
