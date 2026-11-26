/**
 * What is under the pointer, as the paper-plane cursor sees it: a text field (the plane steps
 * aside for the text cursor), something to press (the plane lands and the reticle locks on),
 * a disabled control, or nothing in particular. Also whether the page there is ink or paper,
 * so the cursor's colours stay readable on both.
 */
import type { Tone } from "./flight";

export type TargetKind = "none" | "text" | "press" | "blocked" | "native";

export interface CursorTarget {
  kind: TargetKind;
  /** The control itself, for "press" and "blocked". */
  element: Element | null;
  /** Buttons marked data-magnetic lean toward the pointer. */
  magnetic: boolean;
}

const NOT_TEXT_INPUTS = ["button", "submit", "reset", "checkbox", "radio", "range", "file", "color", "image", "hidden"];

/** Fields that keep the system text cursor. globals.css lists the same ones. */
export const TEXT_SELECTOR = [
  "textarea",
  "select",
  '[contenteditable]:not([contenteditable="false"])',
  `input:not(${NOT_TEXT_INPUTS.map((t) => `[type="${t}"]`).join(", ")})`,
].join(", ");

export const PRESS_SELECTOR = [
  "a[href]",
  "button",
  "summary",
  "label",
  '[role="button"]',
  '[role="link"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
  ...["button", "submit", "reset", "checkbox", "radio", "file", "range", "color", "image"].map((t) => `input[type="${t}"]`),
  '[data-cursor="press"]',
].join(", ");

const NOTHING: CursorTarget = { kind: "none", element: null, magnetic: false };

export function classifyTarget(node: EventTarget | null): CursorTarget {
  const el = node instanceof Element ? node : null;
  if (!el) return NOTHING;
  if (el.closest('[data-cursor="native"]')) return { kind: "native", element: null, magnetic: false };
  const text = el.closest(TEXT_SELECTOR);
  if (text) return { kind: "text", element: text, magnetic: false };
  const press = el.closest(PRESS_SELECTOR);
  if (press) {
    const blocked = press.matches(':disabled, [aria-disabled="true"]') || press.closest("fieldset:disabled") !== null;
    return {
      kind: blocked ? "blocked" : "press",
      element: press,
      magnetic: !blocked && press.hasAttribute("data-magnetic"),
    };
  }
  return NOTHING;
}

/** [r, g, b, a] with r, g, b in 0–255, from a computed colour such as "rgba(10, 14, 26, 0.85)". */
export function parseColor(value: string): [number, number, number, number] | null {
  const m = /rgba?\(([^)]+)\)/.exec(value);
  if (!m?.[1]) return null;
  const parts = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  const [r, g, b, a = 1] = parts;
  if (r === undefined || g === undefined || b === undefined || [r, g, b, a].some(Number.isNaN)) return null;
  return [r, g, b, a];
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/**
 * Ink or paper at this element: the first ancestor that says so (data-cursor-tone, or the
 * site's on-ink class) or that has a mostly opaque background colour.
 */
export function toneAt(node: Element | null, view: Pick<Window, "getComputedStyle"> = window): Tone {
  for (let el = node; el; el = el.parentElement) {
    const explicit = el.getAttribute("data-cursor-tone");
    if (explicit === "dark" || explicit === "light") return explicit;
    if (el.classList.contains("on-ink")) return "dark";
    const c = parseColor(view.getComputedStyle(el).backgroundColor);
    if (c && c[3] >= 0.5) return luminance(c[0], c[1], c[2]) < 0.4 ? "dark" : "light";
  }
  return "light";
}
