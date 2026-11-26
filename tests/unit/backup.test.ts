import { describe, expect, it } from "vitest";
import { parseBackup } from "@/lib/storage/backupSchema";
import { buildDemoDocument, buildDemoTasks, DEMO_WRITTEN_FOR_DATE } from "@/lib/demo/seed";
import type { Conversation, Settings } from "@/types";

const settings: Settings = {
  displayName: "Asha",
  timezone: "Asia/Kolkata",
  dateFormat: "dd/mm/yyyy",
  ocrLanguage: "eng",
  notifications: { inApp: true, browser: false, reminderLeadHours: 24 },
};

const conversation: Conversation = {
  id: "conv_1",
  title: "Fees",
  documentIds: ["demo_dca_internal_assessment"],
  messages: [
    {
      id: "m1",
      role: "user",
      content: "What is the fee?",
      createdAt: 1,
      sources: [],
    },
    {
      id: "m2",
      role: "assistant",
      content: "₹500.",
      createdAt: 2,
      sources: [
        {
          documentId: "demo_dca_internal_assessment",
          documentName: "DCA.pdf",
          page: 1,
          section: null,
          quote: "fee of ₹500",
        },
      ],
      generalOnly: false,
      uncertainty: null,
    },
  ],
  createdAt: 1,
  updatedAt: 2,
};

function validBackup() {
  // Round-trip through JSON exactly as an exported file would be.
  return JSON.parse(
    JSON.stringify({
      app: "noticepilot",
      version: 1,
      exportedAt: "2026-11-25T10:00:00.000Z",
      documents: [buildDemoDocument(DEMO_WRITTEN_FOR_DATE)],
      tasks: buildDemoTasks(DEMO_WRITTEN_FOR_DATE),
      settings,
      conversations: [conversation],
    }),
  );
}

describe("parseBackup", () => {
  it("accepts a real export and round-trips it without losing fields", () => {
    const input = validBackup();
    const r = parseBackup(input);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.backup.documents).toEqual(input.documents);
    expect(r.backup.tasks).toEqual(input.tasks);
    expect(r.backup.conversations).toEqual(input.conversations);
    expect(r.backup.settings).toEqual(settings);
  });

  it("defaults missing conversations and settings", () => {
    const input = validBackup();
    delete input.conversations;
    delete input.settings;
    const r = parseBackup(input);
    expect(r.ok && r.backup.conversations).toEqual([]);
    expect(r.ok && r.backup.settings).toBeNull();
  });

  it("rejects a file from another app", () => {
    const r = parseBackup({ app: "other", documents: [], tasks: [] });
    expect(r.ok).toBe(false);
  });

  it("rejects a newer backup format with a clear message", () => {
    const r = parseBackup({ ...validBackup(), version: 2 });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/newer version/);
  });

  it("rejects a malformed nested record and says where", () => {
    const input = validBackup();
    input.tasks[1].status = "maybe";
    const r = parseBackup(input);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain("tasks[1].status");
    expect(!r.ok && r.error).toContain("Nothing was changed");
  });

  it("rejects a document whose analysis is the wrong shape", () => {
    const input = validBackup();
    input.documents[0].analysis.dates = "soon";
    expect(parseBackup(input).ok).toBe(false);
  });

  it("rejects duplicate ids, which would silently collapse on restore", () => {
    const input = validBackup();
    input.tasks.push({ ...input.tasks[0] });
    const r = parseBackup(input);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/duplicate task id/);
  });

  it("rejects an invalid timezone in settings", () => {
    const input = validBackup();
    input.settings.timezone = "Mars/Olympus";
    expect(parseBackup(input).ok).toBe(false);
  });

  it("clamps an out-of-range reminder lead time instead of rejecting", () => {
    const input = validBackup();
    input.settings.notifications.reminderLeadHours = -5;
    const r = parseBackup(input);
    expect(r.ok && r.backup.settings?.notifications.reminderLeadHours).toBe(1);
  });

  it("rejects non-object input", () => {
    expect(parseBackup(null).ok).toBe(false);
    expect(parseBackup([]).ok).toBe(false);
    expect(parseBackup("noticepilot").ok).toBe(false);
  });
});
