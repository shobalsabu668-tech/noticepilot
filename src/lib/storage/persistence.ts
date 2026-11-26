/**
 * Keeping local data from disappearing.
 *
 * NoticePilot stores everything in this browser. Browsers may clear a site's
 * storage under storage pressure, and Safari deletes script-written storage
 * for sites that haven't been used for 7 days, unless the site has
 * *persistent* storage. So NoticePilot asks for it, shows whether it was
 * granted, and reminds people to export a backup now and then.
 */

export interface StorageStatus {
  /** true = the browser promised to keep the data; null = the browser can't say. */
  persisted: boolean | null;
  usageBytes: number | null;
  quotaBytes: number | null;
}

export async function storageStatus(): Promise<StorageStatus> {
  const storage = typeof navigator !== "undefined" ? navigator.storage : undefined;
  const [persisted, estimate] = await Promise.all([
    storage?.persisted ? storage.persisted().catch(() => null) : Promise.resolve(null),
    storage?.estimate ? storage.estimate().catch(() => null) : Promise.resolve(null),
  ]);
  return {
    persisted,
    usageBytes: estimate?.usage ?? null,
    quotaBytes: estimate?.quota ?? null,
  };
}

/**
 * Ask the browser to keep NoticePilot's data. Chrome decides silently from how
 * the site is used; Firefox asks the user. Returns the outcome, or null when
 * the browser doesn't support persistent storage.
 */
export async function requestPersistentStorage(): Promise<boolean | null> {
  const storage = typeof navigator !== "undefined" ? navigator.storage : undefined;
  if (!storage?.persist) return null;
  try {
    if (storage.persisted && (await storage.persisted())) return true;
    return await storage.persist();
  } catch {
    return null;
  }
}

const LAST_BACKUP_KEY = "noticepilot.lastBackupAt";
const LAST_NUDGE_KEY = "noticepilot.backupNudgeAt";
const DAY = 86_400_000;

function readNumber(key: string): number | null {
  try {
    const raw = window.localStorage.getItem(key);
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function writeNumber(key: string, value: number): void {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    /* storage unavailable */
  }
}

export function lastBackupAt(): number | null {
  return readNumber(LAST_BACKUP_KEY);
}

export function recordBackup(now = Date.now()): void {
  writeNumber(LAST_BACKUP_KEY, now);
}

export function recordBackupNudge(now = Date.now()): void {
  writeNumber(LAST_NUDGE_KEY, now);
}

/**
 * Whether to remind the user to export a backup: they have documents of their
 * own, the oldest is at least 3 days old, there's been no backup for 14 days,
 * and they weren't reminded in the last 7 days.
 */
export function shouldNudgeBackup(opts: {
  now: number;
  /** Creation times of the user's own (non-sample) documents. */
  documentCreatedAt: number[];
  lastBackup: number | null;
  lastNudge: number | null;
}): boolean {
  if (opts.documentCreatedAt.length === 0) return false;
  const oldest = Math.min(...opts.documentCreatedAt);
  if (opts.now - oldest < 3 * DAY) return false;
  if (opts.lastBackup !== null && opts.now - opts.lastBackup < 14 * DAY) return false;
  if (opts.lastNudge !== null && opts.now - opts.lastNudge < 7 * DAY) return false;
  return true;
}

export function lastBackupNudgeAt(): number | null {
  return readNumber(LAST_NUDGE_KEY);
}
