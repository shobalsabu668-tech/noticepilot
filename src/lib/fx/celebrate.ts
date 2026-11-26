/**
 * A small moment of delight: when something worth celebrating happens (a task ticked off, a
 * plan built), the paper-plane cursor loops the loop and throws paper confetti. If the cursor
 * isn't running (touch screens, reduced motion, or turned off) nothing happens.
 */

export const CELEBRATE_EVENT = "noticepilot:celebrate";

export interface CelebrateDetail {
  /** Where to throw the confetti (CSS px). Defaults to the pointer. */
  x?: number;
  y?: number;
  size?: "small" | "big";
}

export function celebrate(
  origin?: Element | { x: number; y: number } | null,
  size: CelebrateDetail["size"] = "small",
): void {
  if (typeof window === "undefined") return;
  const detail: CelebrateDetail = { size };
  if (origin instanceof Element) {
    const r = origin.getBoundingClientRect();
    if (r.width || r.height) {
      detail.x = r.left + r.width / 2;
      detail.y = r.top + r.height / 2;
    }
  } else if (origin) {
    detail.x = origin.x;
    detail.y = origin.y;
  }
  window.dispatchEvent(new CustomEvent<CelebrateDetail>(CELEBRATE_EVENT, { detail }));
}
