// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { classifyTarget, luminance, parseColor, toneAt } from "@/components/cursor/context";
import { CELEBRATE_EVENT, celebrate, type CelebrateDetail } from "@/lib/fx/celebrate";
import { CURSOR_PREF_EVENT, cursorStatus, readCursorPref, writeCursorPref } from "@/lib/fx/cursorPref";

function $(selector: string): Element {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`missing ${selector}`);
  return el;
}

describe("what the cursor is over", () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <main>
        <p id="plain">Just text</p>
        <a id="link" href="/app"><span id="inside">Open <b>it</b></span></a>
        <a id="magnet" href="/app/start" data-magnetic>Get Started</a>
        <a id="nohref">Not a link</a>
        <button id="btn">Go</button>
        <button id="off" disabled>Go</button>
        <a id="aria-off" href="#" aria-disabled="true">Nope</a>
        <fieldset disabled><button id="in-fieldset">Inside</button></fieldset>
        <input id="name" type="text" />
        <input id="email" type="email" />
        <input id="tick" type="checkbox" />
        <input id="go" type="submit" />
        <textarea id="notes"></textarea>
        <select id="pick"><option>A</option></select>
        <div id="editor" contenteditable="true"></div>
        <div id="frozen" contenteditable="false">Read only</div>
        <div data-cursor="native"><span id="native">Drag me</span></div>
        <label id="lbl"><input id="lbl-check" type="checkbox" /> Remember</label>
      </main>`;
  });

  it("steps aside for text fields", () => {
    for (const id of ["#name", "#email", "#notes", "#pick", "#editor"]) {
      expect(classifyTarget($(id)).kind, id).toBe("text");
    }
    expect(classifyTarget($("#frozen")).kind).toBe("none");
  });

  it("locks onto anything you can press, from anywhere inside it", () => {
    const t = classifyTarget($("#inside b"));
    expect(t.kind).toBe("press");
    expect(t.element).toBe($("#link"));
    for (const id of ["#btn", "#tick", "#go", "#lbl"]) expect(classifyTarget($(id)).kind, id).toBe("press");
    expect(classifyTarget($("#nohref")).kind).toBe("none");
  });

  it("knows disabled controls", () => {
    for (const id of ["#off", "#aria-off", "#in-fieldset"]) expect(classifyTarget($(id)).kind, id).toBe("blocked");
  });

  it("marks magnetic buttons, and leaves the rest alone", () => {
    expect(classifyTarget($("#magnet")).magnetic).toBe(true);
    expect(classifyTarget($("#btn")).magnetic).toBe(false);
    expect(classifyTarget($("#native")).kind).toBe("native");
    expect(classifyTarget($("#plain")).kind).toBe("none");
    expect(classifyTarget(null).kind).toBe("none");
  });
});

describe("ink or paper", () => {
  it("reads the site's on-ink sections and explicit hints", () => {
    document.body.innerHTML = `
      <section class="on-ink"><p id="a">On ink</p></section>
      <div data-cursor-tone="dark"><p id="b">Hinted</p></div>
      <section class="on-ink"><div data-cursor-tone="light"><p id="c">Paper card</p></div></section>`;
    expect(toneAt($("#a"))).toBe("dark");
    expect(toneAt($("#b"))).toBe("dark");
    expect(toneAt($("#c"))).toBe("light");
  });

  it("falls back to the first mostly opaque background colour", () => {
    document.body.innerHTML = `
      <div style="background-color: rgb(10, 14, 26)"><span id="dark">x</span></div>
      <div style="background-color: rgb(247, 244, 236)"><span id="light">x</span></div>
      <div style="background-color: rgb(255, 212, 59)"><span id="yellow">x</span></div>
      <div style="background-color: rgb(247, 244, 236)">
        <div style="background-color: rgba(10, 14, 26, 0.2)"><span id="faint">x</span></div>
      </div>`;
    expect(toneAt($("#dark"))).toBe("dark");
    expect(toneAt($("#light"))).toBe("light");
    expect(toneAt($("#yellow"))).toBe("light");
    expect(toneAt($("#faint"))).toBe("light");
    expect(toneAt(null)).toBe("light");
  });

  it("parses computed colours", () => {
    expect(parseColor("rgba(10, 14, 26, 0.85)")).toEqual([10, 14, 26, 0.85]);
    expect(parseColor("rgb(255 253 248)")).toEqual([255, 253, 248, 1]);
    expect(parseColor("rgb(255 253 248 / 0.5)")).toEqual([255, 253, 248, 0.5]);
    expect(parseColor("transparent")).toBeNull();
    expect(luminance(0, 0, 0)).toBe(0);
    expect(luminance(255, 255, 255)).toBeCloseTo(1, 5);
  });
});

describe("celebrate", () => {
  it("announces a celebration at a point, or at the pointer by default", () => {
    const seen: CelebrateDetail[] = [];
    const listener = (e: Event) => seen.push((e as CustomEvent<CelebrateDetail>).detail);
    window.addEventListener(CELEBRATE_EVENT, listener);
    celebrate({ x: 12, y: 34 }, "big");
    celebrate();
    window.removeEventListener(CELEBRATE_EVENT, listener);
    expect(seen).toEqual([{ size: "big", x: 12, y: 34 }, { size: "small" }]);
  });
});

describe("cursor preference", () => {
  const media = (matches: Record<string, boolean>) =>
    vi.fn((query: string) => ({ matches: matches[query] ?? false, addEventListener() {}, removeEventListener() {} }));

  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    Object.defineProperty(navigator, "webdriver", { value: false, configurable: true });
  });

  it("is on for mouse users unless motion should be reduced", () => {
    vi.stubGlobal("matchMedia", media({ "(hover: hover) and (pointer: fine)": true }));
    Object.defineProperty(navigator, "webdriver", { value: false, configurable: true });
    expect(cursorStatus()).toBe("on");
    vi.stubGlobal(
      "matchMedia",
      media({ "(hover: hover) and (pointer: fine)": true, "(prefers-reduced-motion: reduce)": true }),
    );
    expect(cursorStatus()).toBe("reduced-motion");
    vi.stubGlobal("matchMedia", media({}));
    expect(cursorStatus()).toBe("no-mouse");
  });

  it("can be switched off, and announces the change", () => {
    vi.stubGlobal("matchMedia", media({ "(hover: hover) and (pointer: fine)": true }));
    const changed = vi.fn();
    window.addEventListener(CURSOR_PREF_EVENT, changed);
    writeCursorPref("off");
    expect(readCursorPref()).toBe("off");
    expect(cursorStatus()).toBe("off");
    writeCursorPref("auto");
    expect(readCursorPref()).toBe("auto");
    expect(localStorage.getItem("noticepilot.cursor")).toBeNull();
    window.removeEventListener(CURSOR_PREF_EVENT, changed);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("stays out of automated browsers unless asked in", () => {
    vi.stubGlobal("matchMedia", media({ "(hover: hover) and (pointer: fine)": true }));
    Object.defineProperty(navigator, "webdriver", { value: true, configurable: true });
    expect(cursorStatus()).toBe("automated");
    writeCursorPref("on");
    expect(cursorStatus()).toBe("on");
  });
});
