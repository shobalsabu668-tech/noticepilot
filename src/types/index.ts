// NoticePilot — shared domain types (client + server + tests).

export type DocumentCategory =
  | "notice"
  | "syllabus"
  | "assignment"
  | "exam_timetable"
  | "registration"
  | "other";

export type ProcessingStatus =
  | "waiting"
  | "extracting"
  | "ocr"
  | "analyzing"
  | "verifying"
  | "ready"
  | "failed"
  | "cancelled";

export type Priority = "low" | "medium" | "high" | "urgent";

export type DateType =
  | "deadline"
  | "examination"
  | "event"
  | "registration"
  | "payment"
  | "other";

export type Confidence = "high" | "medium" | "low";

export type TaskStatus = "open" | "completed";

/** A source citation into the original document. */
export interface SourceRef {
  /** 1-based page number for paginated sources; null when the format has no page (DOCX/TXT). */
  page: number | null;
  /** Heading/section identifier, mainly for DOCX/TXT sources. */
  section: string | null;
  /** The supporting quotation claimed by the AI. */
  quote: string;
  /** Whether the quotation was verified against the extracted text (set after verification). */
  verified?: boolean;
}

export interface DocumentOverview {
  title: string;
  category: DocumentCategory;
  organisation: string | null;
  issueDate: string | null;
  summary: string;
  audience: string[];
}

export interface ImportantInfo {
  id: string;
  title: string;
  description: string;
  category: string;
  source: SourceRef;
}

export interface ExtractedDate {
  id: string;
  title: string;
  originalExpression: string;
  /** Normalised YYYY-MM-DD, or null when ambiguous. */
  normalisedDate: string | null;
  type: DateType;
  confidence: Confidence;
  requiresConfirmation: boolean;
  reason: string | null;
  source: SourceRef;
}

export interface SuggestedTask {
  id: string;
  title: string;
  description: string;
  priority: Priority;
  /** Normalised YYYY-MM-DD, or null. */
  dueDate: string | null;
  requiresConfirmation: boolean;
  source: SourceRef;
}

export interface RequiredDocumentItem {
  id: string;
  title: string;
  description: string;
  source: SourceRef;
}

export interface EligibilityItem {
  id: string;
  title: string;
  description: string;
  source: SourceRef;
}

export interface FeeItem {
  id: string;
  label: string;
  amount: string | null;
  currency: string | null;
  reason: string | null;
  dueDate: string | null;
  lateFee: string | null;
  source: SourceRef;
}

export interface AttentionItem {
  id: string;
  title: string;
  description: string;
  severity: Confidence;
  source: SourceRef;
}

export interface AnalysisResult {
  document: DocumentOverview;
  importantInformation: ImportantInfo[];
  dates: ExtractedDate[];
  tasks: SuggestedTask[];
  requiredDocuments: RequiredDocumentItem[];
  eligibility: EligibilityItem[];
  fees: FeeItem[];
  attentionItems: AttentionItem[];
  /**
   * Which engine produced this analysis: Gemini ("ai") or NoticePilot's
   * built-in rule-based reader ("offline"). Older records have no value.
   */
  engine?: AnalysisEngine;
  /** Why the offline engine was used instead of AI (e.g. a provider error). */
  engineNote?: string | null;
}

export type AnalysisEngine = "ai" | "offline";

/** A page/heading-aware chunk of extracted text used for retrieval + source mapping. */
export interface TextChunk {
  id: string;
  page: number | null;
  section: string | null;
  text: string;
  order: number;
}

/** The original uploaded file, stored locally so citations can be checked against it. */
export interface StoredFile {
  /** Same as the document id. */
  id: string;
  name: string;
  mimeType: string;
  size: number;
  blob: Blob;
  storedAt: number;
}

export interface StoredDocument {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  category: DocumentCategory | null;
  status: ProcessingStatus;
  createdAt: number;
  updatedAt: number;
  isDemo: boolean;
  /** Progress 0..1 for upload/processing feedback. */
  progress: number;
  /** Progress label for the current pipeline stage. */
  stageLabel: string | null;
  chunks: TextChunk[];
  pageCount: number | null;
  metadata: {
    author?: string;
    title?: string;
    producer?: string;
  } | null;
  analysis: AnalysisResult | null;
  error: string | null;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  priority: Priority;
  dueDate: string | null;
  status: TaskStatus;
  createdAt: number;
  updatedAt: number;
  documentId: string | null;
  /** Links an approved task back to a SuggestedTask within a document's analysis. */
  suggestionId: string | null;
  source: SourceRef | null;
  aiGenerated: boolean;
  requiresConfirmation: boolean;
}

export interface Settings {
  displayName: string;
  timezone: string;
  dateFormat: "dd/mm/yyyy" | "mm/dd/yyyy" | "iso";
  /** Tesseract language code(s) for OCR, e.g. "eng" or "eng+hin". */
  ocrLanguage?: string;
  notifications: {
    inApp: boolean;
    browser: boolean;
    reminderLeadHours: number;
  };
}

export interface ChatSource {
  documentId: string;
  documentName: string;
  page: number | null;
  section: string | null;
  quote: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  sources: ChatSource[];
  /** Answer contains content the document could not ground. */
  generalOnly?: boolean;
  uncertainty?: string | null;
  error?: boolean;
  pending?: boolean;
  engine?: AnalysisEngine;
  grounded?: boolean;
  unmatchedQuotes?: number;
}

export interface ChatResult {
  answer: string;
  generalOnly: boolean;
  uncertainty: string | null;
  sources: ChatSource[];
  /** True only when at least one quote in the answer was found in the document. */
  grounded: boolean;
  /** Quotes the model gave that could not be found in the document (and were dropped). */
  unmatchedQuotes?: number;
  /** Produced by Gemini ("ai") or by quoting matching passages ("offline"). */
  engine?: AnalysisEngine;
}

export interface Conversation {
  id: string;
  title: string;
  documentIds: string[];
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

/** Conflict found across two or more documents. */
export interface DocumentConflict {
  id: string;
  kind: "deadline" | "instruction" | "fee" | "requirement" | "other";
  title: string;
  description: string;
  items: {
    documentId: string;
    documentName: string;
    claim: string;
    source: SourceRef;
  }[];
  supersededByDocumentId?: string | null;
  supersededByQuote?: string | null;
}
