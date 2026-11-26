import type { StoredDocument } from "@/types";
import {
  ACCEPTED_EXTENSIONS,
  MAX_FILE_SIZE_BYTES,
} from "@/constants";
import { fileExtension, formatBytes } from "@/lib/utils";

export interface ValidationResult {
  ok: boolean;
  error?: string;
}

export function validateFile(file: File): ValidationResult {
  if (!file || file.size === 0) {
    return { ok: false, error: "This file is empty and cannot be processed." };
  }
  const ext = fileExtension(file.name);
  if (!ext || !ACCEPTED_EXTENSIONS.includes(ext as (typeof ACCEPTED_EXTENSIONS)[number])) {
    return {
      ok: false,
      error: `Unsupported file type ".${ext}". Use PDF, DOCX, PNG, JPG, WEBP or TXT.`,
    };
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      ok: false,
      error: `This file is ${formatBytes(file.size)}, which exceeds the ${formatBytes(MAX_FILE_SIZE_BYTES)} limit.`,
    };
  }
  return { ok: true };
}

/**
 * Find an existing document with the same name and size. Failed or cancelled
 * uploads that never extracted any text are ignored, so the user can upload
 * the file again instead of being told it already exists.
 */
export function detectDuplicate(
  file: File,
  existing: StoredDocument[],
): StoredDocument | null {
  return (
    existing.find(
      (d) =>
        d.name.toLowerCase() === file.name.toLowerCase() &&
        d.size === file.size &&
        !((d.status === "failed" || d.status === "cancelled") && d.chunks.length === 0),
    ) ?? null
  );
}

export function classifyMime(name: string): string {
  const ext = fileExtension(name);
  switch (ext) {
    case "pdf":
      return "application/pdf";
    case "docx":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "txt":
      return "text/plain";
    default:
      return "application/octet-stream";
  }
}

export function isImageFile(name: string): boolean {
  return ["png", "jpg", "jpeg", "webp"].includes(fileExtension(name));
}

export function isPdf(name: string): boolean {
  return fileExtension(name) === "pdf";
}
