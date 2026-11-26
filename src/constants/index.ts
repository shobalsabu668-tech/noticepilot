import type {
  Confidence,
  DateType,
  DocumentCategory,
  Priority,
  ProcessingStatus,
} from "@/types";

export const APP_NAME = "NoticePilot";
export const APP_TAGLINE = "From academic documents to actionable intelligence.";

export const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB
export const MAX_PDF_PAGES = 50;
export const MAX_TXT_CHARS = 500_000;
export const MAX_CHAT_QUESTION_CHARS = 2_000;
export const MIN_OCR_TEXT_LENGTH = 40; // below this, a PDF is considered scanned

export const ACCEPTED_EXTENSIONS = [
  "pdf",
  "docx",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "txt",
] as const;

export const ACCEPTED_MIME_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/plain",
] as const;

export const DOCUMENT_CATEGORIES: {
  value: DocumentCategory;
  label: string;
}[] = [
  { value: "notice", label: "Notice" },
  { value: "syllabus", label: "Syllabus" },
  { value: "assignment", label: "Assignment" },
  { value: "exam_timetable", label: "Exam Timetable" },
  { value: "registration", label: "Registration" },
  { value: "other", label: "Other" },
];

export const PRIORITIES: {
  value: Priority;
  label: string;
  description: string;
}[] = [
  { value: "urgent", label: "Urgent", description: "Needs immediate attention" },
  { value: "high", label: "High", description: "Important, act soon" },
  { value: "medium", label: "Medium", description: "Normal priority" },
  { value: "low", label: "Low", description: "When convenient" },
];

export const DATE_TYPES: { value: DateType; label: string }[] = [
  { value: "deadline", label: "Deadline" },
  { value: "examination", label: "Examination" },
  { value: "event", label: "Event" },
  { value: "registration", label: "Registration" },
  { value: "payment", label: "Payment" },
  { value: "other", label: "Other" },
];

export const CONFIDENCE_LABELS: Record<Confidence, string> = {
  high: "High confidence",
  medium: "Medium confidence",
  low: "Needs confirmation",
};

export const PROCESSING_LABELS: Record<ProcessingStatus, string> = {
  waiting: "Waiting for processing",
  extracting: "Extracting text",
  ocr: "Running OCR",
  analyzing: "Analysing with AI",
  verifying: "Verifying extracted information",
  ready: "Ready",
  failed: "Failed",
  cancelled: "Cancelled",
};

/** Statuses after which a document's pipeline is no longer running. */
export const TERMINAL_STATUSES: readonly ProcessingStatus[] = ["ready", "failed", "cancelled"];

export function isProcessingStatus(status: ProcessingStatus): boolean {
  return !TERMINAL_STATUSES.includes(status);
}

export const DEFAULT_SETTINGS_TIMEZONE = "Asia/Kolkata";

export const SUPPORTED_TIMEZONES = [
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Dubai",
  "Asia/Tokyo",
  "Australia/Sydney",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
  "America/Chicago",
  "UTC",
];

/**
 * OCR languages offered in Settings (Tesseract codes). English is always
 * included because notices often mix English with a regional language.
 */
export const OCR_LANGUAGES: { value: string; label: string }[] = [
  { value: "eng", label: "English" },
  { value: "eng+hin", label: "English + Hindi" },
  { value: "eng+ben", label: "English + Bengali" },
  { value: "eng+mar", label: "English + Marathi" },
  { value: "eng+tam", label: "English + Tamil" },
  { value: "eng+tel", label: "English + Telugu" },
  { value: "eng+kan", label: "English + Kannada" },
  { value: "eng+mal", label: "English + Malayalam" },
  { value: "eng+guj", label: "English + Gujarati" },
  { value: "eng+pan", label: "English + Punjabi" },
  { value: "eng+urd", label: "English + Urdu" },
  { value: "eng+spa", label: "English + Spanish" },
  { value: "eng+fra", label: "English + French" },
  { value: "eng+deu", label: "English + German" },
];

/** Short-circuit the AI when no API key is configured (demo mode). */
export const DEMO_MODE_LABEL = "Demonstration mode";

export const DEFAULT_MODEL = "gemini-2.5-flash";
