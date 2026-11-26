/**
 * Whether to show the paper-plane cursor. Kept in localStorage rather than the settings store
 * because the landing page needs it before any app data loads.
 *
 * - "auto" (nothing stored): on for mouse and trackpad users, unless the system asks for
 *   reduced motion or forced colours. Automated browsers get the standard pointer.
 * - "off": always the standard pointer.
 * - "on": as "auto", but also in automated browsers (the end-to-end tests use this).
 */

export const CURSOR_PREF_KEY = "noticepilot.cursor";
export const CURSOR_PREF_EVENT = "noticepilot:cursor-pref";

export type CursorPref = "auto" | "on" | "off";

export function readCursorPref(): CursorPref {
  try {
    const v = window.localStorage.getItem(CURSOR_PREF_KEY);
    return v === "on" || v === "off" ? v : "auto";
  } catch {
    return "auto";
  }
}

export function writeCursorPref(pref: CursorPref): void {
  try {
    if (pref === "auto") window.localStorage.removeItem(CURSOR_PREF_KEY);
    else window.localStorage.setItem(CURSOR_PREF_KEY, pref);
  } catch {
    // Storage can be unavailable (private modes); the choice then lasts for this page only.
  }
  window.dispatchEvent(new Event(CURSOR_PREF_EVENT));
}

export const CURSOR_MEDIA = {
  fine: "(hover: hover) and (pointer: fine)",
  reduce: "(prefers-reduced-motion: reduce)",
  forced: "(forced-colors: active)",
} as const;

/** Why the paper-plane cursor is or isn't showing, for the settings page and the component. */
export type CursorStatus = "on" | "off" | "no-mouse" | "reduced-motion" | "forced-colors" | "automated";

export function cursorStatus(): CursorStatus {
  if (typeof window === "undefined") return "off";
  const pref = readCursorPref();
  if (pref === "off") return "off";
  if (window.matchMedia(CURSOR_MEDIA.forced).matches) return "forced-colors";
  if (window.matchMedia(CURSOR_MEDIA.reduce).matches) return "reduced-motion";
  if (!window.matchMedia(CURSOR_MEDIA.fine).matches) return "no-mouse";
  if (navigator.webdriver && pref !== "on") return "automated";
  return "on";
}
