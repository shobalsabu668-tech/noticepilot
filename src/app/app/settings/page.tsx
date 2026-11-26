"use client";

import { useEffect, useRef, useState } from "react";
import {
  Database,
  Download,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  User,
} from "lucide-react";
import { useDocuments, useSettings, useTasks } from "@/hooks/useStore";
import { clearAllData } from "@/lib/storage/repositories";
import {
  buildBackup,
  countOverlaps,
  downloadJson,
  parseBackup,
  restoreBackup,
  type BackupPayload,
  type RestoreMode,
} from "@/lib/storage/backup";
import {
  PERMISSION_FAILURE_MESSAGES,
  requestBrowserNotifications,
} from "@/lib/tasks/browserNotifications";
import { cn } from "@/lib/utils";
import { checkAiStatus, type AiStatus } from "@/lib/ai/clientApi";
import {
  CURSOR_PREF_EVENT,
  cursorStatus,
  readCursorPref,
  writeCursorPref,
  type CursorPref,
  type CursorStatus,
} from "@/lib/fx/cursorPref";
import { OCR_LANGUAGES, SUPPORTED_TIMEZONES } from "@/constants";
import { formatBytes } from "@/lib/utils";
import {
  lastBackupAt,
  recordBackup,
  requestPersistentStorage,
  storageStatus,
  type StorageStatus,
} from "@/lib/storage/persistence";
import { Button } from "@/components/ui/button";
import { Card, SectionLabel } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";

export default function SettingsPage() {
  const { settings, updateSettings } = useSettings();
  const documents = useDocuments();
  const tasks = useTasks();
  const { toast } = useToast();
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<BackupPayload | null>(null);
  const [restoreMode, setRestoreMode] = useState<RestoreMode>("merge");
  const [restoring, setRestoring] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  const [storage, setStorage] = useState<StorageStatus | null>(null);
  const [lastBackup, setLastBackup] = useState<number | null>(null);

  useEffect(() => {
    checkAiStatus().then(setAiStatus).catch(() => undefined);
    storageStatus().then(setStorage).catch(() => undefined);
    setLastBackup(lastBackupAt());
  }, []);

  const exportData = async () => {
    const backup = await buildBackup();
    downloadJson(
      JSON.stringify(backup, null, 2),
      `noticepilot-backup-${new Date().toISOString().slice(0, 10)}`,
    );
    recordBackup();
    setLastBackup(Date.now());
    toast("Backup exported.", "success");
  };

  const keepData = async () => {
    const granted = await requestPersistentStorage();
    setStorage(await storageStatus().catch(() => null));
    toast(
      granted
        ? "This browser will keep NoticePilot's data."
        : granted === null
          ? "This browser can't promise to keep site data. Export a backup regularly."
          : "The browser declined for now. It may agree once you've used NoticePilot more, or after you bookmark or install it. Keep a backup in the meantime.",
      granted ? "success" : "info",
    );
  };

  // Step 1: read and fully validate the file. Nothing in storage changes here.
  const importData = async (file: File) => {
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch {
      toast("This file is not valid JSON, so it can't be a NoticePilot backup.", "error");
      return;
    }
    const parsed = parseBackup(data);
    if (!parsed.ok) {
      toast(parsed.error, "error");
      return;
    }
    setRestoreMode("merge");
    setPendingRestore(parsed.backup);
  };

  // Step 2: after the user has seen the preview and chosen merge or replace.
  const confirmRestore = async () => {
    if (!pendingRestore) return;
    setRestoring(true);
    try {
      const r = await restoreBackup(pendingRestore, restoreMode);
      toast(
        `Restored ${r.documents} documents, ${r.tasks} tasks and ${r.conversations} conversations${r.settingsRestored ? ", plus your settings" : ""}.`,
        "success",
      );
      setPendingRestore(null);
    } catch {
      toast("The backup could not be restored. Your existing data was not changed.", "error");
    } finally {
      setRestoring(false);
    }
  };

  const toggleBrowserNotifications = async (enabled: boolean) => {
    if (!enabled) {
      updateSettings({ notifications: { ...settings.notifications, browser: false } });
      return;
    }
    const outcome = await requestBrowserNotifications();
    if (outcome !== "granted") {
      toast(PERMISSION_FAILURE_MESSAGES[outcome], "info");
      return;
    }
    updateSettings({ notifications: { ...settings.notifications, browser: true } });
  };

  const doClear = async () => {
    await clearAllData();
    setConfirmClear(false);
    toast("All local data cleared.", "success");
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-[40px] font-normal leading-[1.02] tracking-tight text-ink-950 sm:text-[44px]">Settings</h1>
        <p className="mt-2 text-sm text-ink-500">
          Personal preferences, AI status and data management.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <div className="flex items-center gap-2 px-5 pt-5">
            <User className="h-4 w-4 text-ink-700" aria-hidden />
            <SectionLabel>Personal preferences</SectionLabel>
          </div>
          <div className="space-y-4 px-5 py-4">
            <Field label="Display name">
              <Input
                value={settings.displayName}
                onChange={(e) => updateSettings({ displayName: e.target.value })}
                placeholder="Your name"
              />
            </Field>
            <Field label="Timezone">
              <Select
                value={settings.timezone}
                onChange={(e) => updateSettings({ timezone: e.target.value })}
              >
                {(SUPPORTED_TIMEZONES.includes(settings.timezone as (typeof SUPPORTED_TIMEZONES)[number])
                  ? [...SUPPORTED_TIMEZONES]
                  : [settings.timezone, ...SUPPORTED_TIMEZONES]
                ).map((tz) => (
                  <option key={tz} value={tz}>{tz}</option>
                ))}
              </Select>
            </Field>
            <Field label="Date format">
              <Select
                value={settings.dateFormat}
                onChange={(e) =>
                  updateSettings({ dateFormat: e.target.value as typeof settings.dateFormat })
                }
              >
                <option value="dd/mm/yyyy">DD/MM/YYYY</option>
                <option value="mm/dd/yyyy">MM/DD/YYYY</option>
                <option value="iso">YYYY-MM-DD</option>
              </Select>
            </Field>
            <Field label="Language of scanned documents (OCR)">
              <Select
                value={settings.ocrLanguage ?? "eng"}
                onChange={(e) => updateSettings({ ocrLanguage: e.target.value })}
              >
                {OCR_LANGUAGES.map((l) => (
                  <option key={l.value} value={l.value}>{l.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Reminder lead time (hours)">
              <Input
                type="number"
                min={1}
                max={168}
                value={settings.notifications.reminderLeadHours}
                onChange={(e) =>
                  updateSettings({
                    notifications: {
                      ...settings.notifications,
                      reminderLeadHours: Math.min(
                        168,
                        Math.max(1, Math.round(Number(e.target.value) || 24)),
                      ),
                    },
                  })
                }
              />
            </Field>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-700">
              <input
                type="checkbox"
                checked={settings.notifications.inApp}
                onChange={(e) =>
                  updateSettings({
                    notifications: { ...settings.notifications, inApp: e.target.checked },
                  })
                }
                className="h-4 w-4 rounded border-ink-300 accent-[#151A28]"
              />
              In-app reminders
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-700">
              <input
                type="checkbox"
                checked={settings.notifications.browser}
                onChange={(e) => void toggleBrowserNotifications(e.target.checked)}
                className="h-4 w-4 rounded border-ink-300 accent-[#151A28]"
              />
              Browser notifications
            </label>
            <p className="text-xs leading-relaxed text-ink-500">
              You get a reminder when a deadline comes within the lead time, another on the day, and
              one if it passes while the task is still open. These are shown while NoticePilot is open
              in a browser tab. For reminders on your phone even when NoticePilot is closed, export your
              tasks to your calendar: each event carries alarms at the same lead time.
            </p>
            <div className="border-t border-ink-100 pt-4">
              <CursorSetting />
            </div>
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <div className="flex items-center gap-2 px-5 pt-5">
              <Sparkles className="h-4 w-4 text-ink-700" aria-hidden />
              <SectionLabel>AI settings</SectionLabel>
            </div>
            <div className="space-y-3 px-5 py-4 text-sm">
              <StatusRow label="Live AI available" value={aiStatus?.available ? "Yes" : aiStatus ? "No" : "Checking…"} />
              <StatusRow label="Configured model" value={aiStatus?.model || "—"} />
              <StatusRow
                label="Mode"
                value={aiStatus ? (aiStatus.available ? "Live AI (offline reader as fallback)" : "Offline analysis") : "Checking…"}
              />
              <p className="rounded-lg bg-ink-50 px-3 py-2 text-xs leading-relaxed text-ink-500">
                Without a key, NoticePilot analyses documents on this device with its rule-based reader:
                deadlines, tasks, fees and rules are extracted and quoted from the text, and vague dates are
                flagged. For deeper AI analysis, set{" "}
                <code className="rounded bg-ink-100 px-1">GEMINI_API_KEY</code> in your server environment.
                The key is never exposed to the browser.
              </p>
            </div>
          </Card>

          <Card>
            <div className="flex items-center gap-2 px-5 pt-5">
              <Database className="h-4 w-4 text-ink-700" aria-hidden />
              <SectionLabel>Data management</SectionLabel>
            </div>
            <div className="space-y-3 px-5 py-4 text-sm">
              <p className="text-xs text-ink-500">
                {documents.length} documents · {tasks.length} tasks stored locally in this browser
                {storage?.usageBytes ? ` (${formatBytes(storage.usageBytes)} used)` : ""}.
              </p>
              <div className="rounded-lg bg-ink-50 px-3 py-2 text-xs leading-relaxed text-ink-600">
                {storage?.persisted ? (
                  <p>This browser has agreed to keep NoticePilot&apos;s data.</p>
                ) : (
                  <div className="space-y-2">
                    <p>
                      The browser may clear this data when space runs low, and Safari clears it after
                      7 days without a visit. Ask it to keep the data, and export a backup regularly.
                    </p>
                    {storage?.persisted === false && (
                      <Button variant="outline" size="sm" onClick={keepData}>
                        <ShieldCheck className="h-3.5 w-3.5" /> Keep my data
                      </Button>
                    )}
                  </div>
                )}
                <p className="mt-1.5">
                  Last backup:{" "}
                  {lastBackup
                    ? new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(lastBackup)
                    : "never"}
                  . Backups include documents, tasks, conversations and settings, but not the original
                  files.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={exportData}>
                  <Download className="h-4 w-4" /> Export backup
                </Button>
                <Button variant="outline" onClick={() => importRef.current?.click()}>
                  <Upload className="h-4 w-4" /> Import backup
                </Button>
                <input
                  ref={importRef}
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void importData(f);
                    e.target.value = "";
                  }}
                />
              </div>
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-rose-600 hover:text-rose-700"
              >
                <Trash2 className="h-4 w-4" /> Clear all local data
              </button>
            </div>
          </Card>
        </div>
      </div>

      <Card>
        <div className="flex items-center gap-2 px-5 pt-5">
          <ShieldCheck className="h-4 w-4 text-ink-700" aria-hidden />
          <SectionLabel>Privacy</SectionLabel>
        </div>
        <div className="space-y-2 px-5 py-4 text-sm text-ink-600">
          <p>
            · Your documents are stored locally in this browser (IndexedDB) by default. They are
            not uploaded to or stored on a NoticePilot server.
          </p>
          <p>
            · When AI analysis or comparison is requested, the extracted <em>text</em> of the selected
            documents is sent to the configured AI provider (Google Gemini). For chat, only the passages
            that match your question (and your last few messages) are sent.
          </p>
          <p>
            · The application does not intentionally store original documents on its backend, and
            your API key is kept server-side only.
          </p>
          <p>
            · External AI providers have their own privacy and data-retention policies. Please
            review them before uploading sensitive documents.
          </p>
          <p>
            · Data is kept in this browser profile and isn&apos;t encrypted or locked. On a shared or lab
            computer, export a backup and use <strong>Clear all local data</strong> before you leave,
            or use a private window.
          </p>
        </div>
      </Card>

      <Modal
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title="Clear all local data?"
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmClear(false)}>Cancel</Button>
            <Button variant="danger" onClick={doClear}>Delete everything</Button>
          </>
        }
      >
        <p className="text-sm text-ink-600">
          This permanently deletes everything NoticePilot keeps in this browser: documents and their
          original files, tasks, conversations, settings and reminder history. It cannot be undone.
          Consider exporting a backup first.
        </p>
      </Modal>

      <Modal
        open={pendingRestore !== null}
        onClose={() => !restoring && setPendingRestore(null)}
        title="Restore this backup?"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setPendingRestore(null)}
              disabled={restoring}
            >
              Cancel
            </Button>
            <Button
              variant={restoreMode === "replace" ? "danger" : "primary"}
              onClick={confirmRestore}
              disabled={restoring}
            >
              {restoring
                ? "Restoring…"
                : restoreMode === "replace"
                  ? "Replace my data"
                  : "Merge backup"}
            </Button>
          </>
        }
      >
        {pendingRestore && (
          <RestorePreview
            backup={pendingRestore}
            mode={restoreMode}
            onModeChange={setRestoreMode}
            localDocumentIds={documents.map((d) => d.id)}
            localTaskIds={tasks.map((t) => t.id)}
          />
        )}
      </Modal>
    </div>
  );
}

function formatExportedAt(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "an unknown date";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(d);
}

function RestorePreview({
  backup,
  mode,
  onModeChange,
  localDocumentIds,
  localTaskIds,
}: {
  backup: BackupPayload;
  mode: RestoreMode;
  onModeChange: (mode: RestoreMode) => void;
  localDocumentIds: string[];
  localTaskIds: string[];
}) {
  const overlap = countOverlaps(backup, { documentIds: localDocumentIds, taskIds: localTaskIds });
  const overlapCount = overlap.documents + overlap.tasks;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  const options: { value: RestoreMode; title: string; detail: string }[] = [
    {
      value: "merge",
      title: "Merge with my current data",
      detail: `Keeps your ${plural(localDocumentIds.length, "document")} and ${plural(localTaskIds.length, "task")}. ${
        overlapCount > 0
          ? `${plural(overlapCount, "record")} with the same ID will be replaced by the backup's version.`
          : "Nothing you have now will be overwritten."
      } Your current settings are kept.`,
    },
    {
      value: "replace",
      title: "Replace all current data",
      detail: `Deletes your ${plural(localDocumentIds.length, "document")}, ${plural(localTaskIds.length, "task")} and conversations, then restores the backup. ${
        backup.settings
          ? "Settings are restored from the backup."
          : "This backup has no settings, so settings reset to defaults."
      }`,
    },
  ];

  return (
    <div className="space-y-4 text-sm text-ink-600">
      <div className="rounded-lg bg-ink-50 px-3 py-2">
        <p className="font-medium text-ink-800">Backup from {formatExportedAt(backup.exportedAt)}</p>
        <p className="mt-0.5 text-xs text-ink-500">
          {plural(backup.documents.length, "document")} · {plural(backup.tasks.length, "task")} ·{" "}
          {plural(backup.conversations.length, "conversation")} · settings{" "}
          {backup.settings ? "included" : "not included"}
        </p>
      </div>
      <fieldset className="space-y-2">
        <legend className="sr-only">How to restore</legend>
        {options.map((o) => (
          <label
            key={o.value}
            className={cn(
              "flex cursor-pointer gap-3 rounded-lg border px-3 py-2.5",
              mode === o.value ? "border-ink-900 bg-hl/15" : "border-ink-200",
            )}
          >
            <input
              type="radio"
              name="restore-mode"
              value={o.value}
              checked={mode === o.value}
              onChange={() => onModeChange(o.value)}
              className="mt-0.5 h-4 w-4 accent-[#151A28]"
            />
            <span>
              <span className="block font-medium text-ink-800">{o.title}</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-ink-500">{o.detail}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}

const CURSOR_NOTES: Record<CursorStatus, string> = {
  on: "A 3D paper plane follows your mouse, lands on buttons and celebrates finished tasks.",
  off: "You're using your system's standard pointer.",
  "no-mouse": "It appears when you use a mouse or trackpad.",
  "reduced-motion": "Your device asks for reduced motion, so the standard pointer is used.",
  "forced-colors": "High-contrast mode is on, so the standard pointer is used.",
  automated: "It isn't shown in automated browsers.",
};

function CursorSetting() {
  const [pref, setPref] = useState<CursorPref>("auto");
  const [status, setStatus] = useState<CursorStatus>("off");

  useEffect(() => {
    const update = () => {
      setPref(readCursorPref());
      setStatus(cursorStatus());
    };
    update();
    window.addEventListener(CURSOR_PREF_EVENT, update);
    return () => window.removeEventListener(CURSOR_PREF_EVENT, update);
  }, []);

  return (
    <label className="flex cursor-pointer items-start gap-2 text-sm text-ink-700">
      <input
        type="checkbox"
        checked={pref !== "off"}
        onChange={(e) => writeCursorPref(e.target.checked ? "auto" : "off")}
        className="mt-0.5 h-4 w-4 rounded border-ink-300 accent-[#151A28]"
      />
      <span>
        <span className="block">Paper-plane cursor</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-ink-500">{CURSOR_NOTES[status]}</span>
      </span>
    </label>
  );
}

function StatusRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between border-b border-ink-100 pb-2">
      <span className="text-ink-500">{label}</span>
      <span className="font-medium text-ink-800">{value}</span>
    </div>
  );
}
