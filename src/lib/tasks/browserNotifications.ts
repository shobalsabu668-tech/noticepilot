export type PermissionOutcome = "granted" | "denied" | "dismissed" | "unsupported";

/** Ask for browser notification permission, without re-prompting when already decided. */
export async function requestBrowserNotifications(): Promise<PermissionOutcome> {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "granted") return "granted";
  if (Notification.permission === "denied") return "denied";
  const result = await Notification.requestPermission();
  if (result === "granted") return "granted";
  return result === "denied" ? "denied" : "dismissed";
}

export const PERMISSION_FAILURE_MESSAGES: Record<Exclude<PermissionOutcome, "granted">, string> = {
  unsupported: "Browser notifications are not supported here. In-app reminders still work.",
  denied: "Notifications are blocked for this site. Allow them in your browser's site settings.",
  dismissed: "Notification permission was not granted.",
};
