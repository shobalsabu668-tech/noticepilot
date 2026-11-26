/**
 * The paper-plane cursor at runtime. It has three parts:
 * - one transparent WebGL canvas over the page;
 * - a dot at the true pointer position;
 * - four corner brackets that lock onto whatever you can press.
 *
 * It's all decorative (aria-hidden, pointer-events: none), and the page works the same without
 * it. Nothing is drawn while nothing moves, so an idle cursor costs nothing.
 */
import { CELEBRATE_EVENT, type CelebrateDetail } from "@/lib/fx/celebrate";
import { classifyTarget, toneAt, type CursorTarget } from "./context";
import {
  CONFETTI_STRIDE,
  Confetti,
  FlightModel,
  PALETTES,
  PLANE,
  RIBBON_STRIDE,
  Trail,
  clamp,
  convexHull,
  entryPoint,
  frameFromPose,
  project,
  rippleShape,
  shadowPoints,
  spring,
  stepSpring,
  writeRibbon,
  type CursorMode,
  type PlaneFrame,
  type RGB,
  type Ripple,
  type Spring,
  type Tone,
} from "./flight";
import { MAX_CONFETTI, MAX_RIBBON_VERTICES, PilotRenderer, type RibbonDraw } from "./renderer";

interface ModeConfig {
  /** Plane length in px. */
  size: number;
  /** How long the dashed flight path lingers, in seconds. */
  routeLife: number;
  /** Throw confetti on ordinary clicks (always on for celebrations). */
  burstOnClick: boolean;
  /** Let buttons marked data-magnetic lean toward the pointer. */
  magnetic: boolean;
}

/** "playful" on the landing page; "calm" inside the app, where people are getting work done. */
const MODES: Record<CursorMode, ModeConfig> = {
  playful: { size: 44, routeLife: 0.75, burstOnClick: true, magnetic: true },
  calm: { size: 36, routeLife: 0.5, burstOnClick: false, magnetic: false },
};

const INK: RGB = [0.082, 0.102, 0.157];
const INK_EDGE: RGB = [0.137, 0.161, 0.22];
const HL: RGB = [1, 0.831, 0.231];
const PAPER: RGB = [1, 0.992, 0.973];
const BLUE: RGB = [0.231, 0.357, 0.949];
const ROSE: RGB = [0.882, 0.114, 0.282];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

type Handler = (event: Event) => void;

export class PilotEngine {
  /** Returns null (and the page keeps its normal pointer) when WebGL2 isn't available. */
  static create(mode: CursorMode): PilotEngine | null {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    try {
      return new PilotEngine(canvas, new PilotRenderer(canvas), mode);
    } catch (err) {
      console.warn("[NoticePilot] Paper-plane cursor unavailable; keeping the standard pointer.", err);
      return null;
    }
  }

  private readonly model = new FlightModel();
  private readonly route = new Trail(0.75);
  private readonly tipL = new Trail(0.26, 48);
  private readonly tipR = new Trail(0.26, 48);
  private readonly confetti = new Confetti(MAX_CONFETTI);
  private ripples: Ripple[] = [];
  private readonly ribbonData = new Float32Array(MAX_RIBBON_VERTICES * RIBBON_STRIDE);
  private readonly confettiData = new Float32Array(MAX_CONFETTI * CONFETTI_STRIDE);
  private readonly dot: HTMLDivElement;
  private readonly reticle: HTMLDivElement;
  private readonly corners: HTMLElement[];
  private readonly ret = { x: spring(), y: spring(), w: spring(), h: spring(), a: spring() };
  private readonly magnets = new Map<HTMLElement, { x: Spring; y: Spring }>();
  private target: CursorTarget = { kind: "none", element: null, magnetic: false };
  private surface: Tone = "light";
  /** 0 on paper … 1 on ink, eased so colours never snap. */
  private toneMix = 0;
  private glow = 0;
  private cfg: ModeConfig;
  private raf = 0;
  private last = 0;
  private armed = false;
  private dragging = false;
  private needsHitTest = false;
  private destroyed = false;
  private width = 1;
  private height = 1;
  private readonly cleanup: (() => void)[] = [];

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly renderer: PilotRenderer,
    mode: CursorMode,
  ) {
    this.cfg = MODES[mode];
    this.route.life = this.cfg.routeLife;

    canvas.className = "np-pilot-canvas";
    canvas.setAttribute("aria-hidden", "true");
    canvas.dataset.pilotCursor = "";
    canvas.dataset.mode = mode;
    canvas.dataset.state = "none";
    canvas.dataset.tone = "light";

    this.reticle = document.createElement("div");
    this.reticle.className = "np-reticle";
    this.reticle.setAttribute("aria-hidden", "true");
    this.corners = [0, 1, 2, 3].map(() => {
      const corner = document.createElement("i");
      this.reticle.append(corner);
      return corner;
    });
    this.dot = document.createElement("div");
    this.dot.className = "np-cursor-dot";
    this.dot.setAttribute("aria-hidden", "true");
    document.body.append(this.reticle, canvas, this.dot);

    this.resize();
    this.listen(window, "pointermove", this.onPointerMove, { passive: true });
    this.listen(window, "pointerdown", this.onPointerDown, { passive: true });
    this.listen(window, "pointerup", this.onPointerUp, { passive: true });
    this.listen(window, "pointercancel", this.onPointerUp, { passive: true });
    this.listen(document, "pointerover", this.onPointerOver, { passive: true });
    this.listen(document.documentElement, "mouseleave", this.onLeave);
    this.listen(window, "scroll", this.onScroll, { passive: true, capture: true });
    this.listen(window, "resize", this.resize);
    this.listen(document, "visibilitychange", this.onVisibility);
    this.listen(document, "dragstart", this.onDragStart);
    this.listen(document, "dragenter", this.onDragStart);
    this.listen(document, "drop", this.onDragEnd);
    this.listen(document, "dragend", this.onDragEnd);
    this.listen(window, CELEBRATE_EVENT, this.onCelebrate);
    this.listen(canvas, "webglcontextlost", this.onContextLost);
  }

  setMode(mode: CursorMode): void {
    this.cfg = MODES[mode];
    this.route.life = this.cfg.routeLife;
    this.canvas.dataset.mode = mode;
    this.wake();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stop();
    for (const off of this.cleanup) off();
    for (const el of this.magnets.keys()) el.style.removeProperty("translate");
    this.magnets.clear();
    delete document.documentElement.dataset.pilotCursor;
    this.renderer.dispose();
    this.canvas.remove();
    this.dot.remove();
    this.reticle.remove();
  }

  /* ---------------------------------------------------------------------------------------
   * Input.
   * ------------------------------------------------------------------------------------- */

  private listen(target: EventTarget, type: string, fn: Handler, options?: AddEventListenerOptions): void {
    target.addEventListener(type, fn, options);
    this.cleanup.push(() => target.removeEventListener(type, fn, options));
  }

  private onPointerMove: Handler = (event) => {
    const e = event as PointerEvent;
    if (e.pointerType && e.pointerType !== "mouse") {
      // Touch or pen: they bring their own feedback, so the plane waits for the mouse.
      if (this.model.present) this.onLeave(event);
      this.disarm();
      return;
    }
    const x = e.clientX, y = e.clientY;
    this.dragging = false;
    if (!this.model.present) {
      this.model.enter(x, y, entryPoint(x, y, this.width, this.height));
      this.route.clear();
      this.tipL.clear();
      this.tipR.clear();
      this.setTarget(e.target);
    } else {
      this.model.moveTo(x, y);
    }
    this.dot.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    this.syncVisibility();
    if (!this.armed) {
      // Only now, with a position to draw at, does the system pointer go away.
      this.armed = true;
      document.documentElement.dataset.pilotCursor = "on";
    }
    this.wake();
  };

  private onPointerOver: Handler = (event) => {
    this.setTarget(event.target);
  };

  private onPointerDown: Handler = (event) => {
    const e = event as PointerEvent;
    if (e.pointerType && e.pointerType !== "mouse") {
      this.onLeave(event);
      this.disarm();
      return;
    }
    const m = this.model;
    m.pressed = true;
    const x = e.clientX, y = e.clientY;
    const { kind } = this.target;
    const dark = this.surface === "dark";
    if (kind === "blocked") {
      m.refuse();
      this.addRipple(x, y, 20, 1.6, ROSE, 0.7);
    } else if (kind !== "text" && kind !== "native") {
      this.addRipple(x, y, kind === "press" ? 30 : 42, 1.8, dark ? HL : INK, dark ? 0.75 : 0.45);
      if (e.button === 0 && (kind === "press" || this.cfg.burstOnClick)) {
        m.barrelRoll(m.bank.x < 0 ? -1 : 1);
        if (this.cfg.burstOnClick) {
          this.confetti.burst(x, y, kind === "press" ? 8 : 20, kind === "press" ? 0.75 : 1, PALETTES[this.surface]);
        }
      }
    }
    this.wake();
  };

  private onPointerUp: Handler = () => {
    this.model.pressed = false;
    this.wake();
  };

  private onLeave: Handler = () => {
    this.model.leave();
    this.model.pressed = false;
    this.syncVisibility();
    this.wake();
  };

  private onScroll: Handler = () => {
    if (!this.model.present) return;
    this.needsHitTest = true;
    this.wake();
  };

  private onDragStart: Handler = () => {
    this.dragging = true;
    this.syncVisibility();
    this.wake();
  };

  private onDragEnd: Handler = () => {
    this.dragging = false;
    this.syncVisibility();
    this.wake();
  };

  private onVisibility: Handler = () => {
    if (document.hidden) this.stop();
    else this.wake();
  };

  private onContextLost: Handler = (event) => {
    event.preventDefault();
    this.destroy();
  };

  private onCelebrate: Handler = (event) => {
    const d: CelebrateDetail = (event as CustomEvent<CelebrateDetail>).detail ?? {};
    const hasPoint = typeof d.x === "number" && typeof d.y === "number";
    if (!hasPoint && !this.model.present) return;
    const x = hasPoint ? d.x! : this.model.tx;
    const y = hasPoint ? d.y! : this.model.ty;
    const big = d.size === "big";
    const tone = toneAt(document.elementFromPoint(x, y));
    // A visible count, so tests (which can't read WebGL pixels) can tell a celebration landed.
    this.canvas.dataset.celebrations = String((Number(this.canvas.dataset.celebrations) || 0) + 1);
    this.model.loopTheLoop();
    this.confetti.burst(x, y, big ? 72 : 38, big ? 1.35 : 1.05, PALETTES[tone]);
    this.addRipple(x, y, big ? 96 : 60, 2.2, tone === "dark" ? HL : INK, 0.6);
    this.wake();
  };

  private resize = (): void => {
    this.width = document.documentElement.clientWidth || window.innerWidth;
    this.height = window.innerHeight;
    this.renderer.resize(this.width, this.height, Math.min(window.devicePixelRatio || 1, 2));
    this.wake();
  };

  private setTarget(node: EventTarget | null): void {
    const t = classifyTarget(node);
    const el = node instanceof Element ? node : null;
    this.target = t;
    this.surface = toneAt(el);
    // The brackets sit just outside the control, so they take the colour around it.
    const frameTone = t.element ? toneAt(t.element.parentElement) : this.surface;
    this.model.locked = t.kind === "press";
    this.canvas.dataset.state = t.kind;
    this.canvas.dataset.tone = this.surface;
    this.dot.dataset.tone = this.surface;
    this.reticle.dataset.tone = frameTone;
    this.reticle.dataset.blocked = t.kind === "blocked" ? "1" : "0";
    this.syncVisibility();
    this.wake();
  }

  /** Hands the pointer back to the system (a pen needs its own cursor) until the mouse returns. */
  private disarm(): void {
    if (!this.armed) return;
    this.armed = false;
    delete document.documentElement.dataset.pilotCursor;
  }

  private syncVisibility(): void {
    const kind = this.target.kind;
    this.model.hidden = this.dragging || kind === "text" || kind === "native";
    this.dot.dataset.show = this.model.present && !this.model.hidden ? "1" : "0";
  }

  private addRipple(x: number, y: number, radius: number, width: number, color: RGB, alpha: number): void {
    this.ripples.push({ x, y, age: 0, life: 0.55, radius, width, color, alpha });
    if (this.ripples.length > 12) this.ripples.shift();
  }

  /* ---------------------------------------------------------------------------------------
   * The frame loop: runs only while something is moving.
   * ------------------------------------------------------------------------------------- */

  private wake(): void {
    if (this.destroyed || this.raf || document.hidden) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private stop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private frame = (now: number): void => {
    this.raf = 0;
    if (this.destroyed) return;
    // Real time down to 10 fps (springs sub-step), so slow machines don't see slow motion.
    const dt = clamp((now - this.last) / 1000, 0, 0.1);
    this.last = now;
    const m = this.model;

    const el = this.target.element;
    if (this.needsHitTest || (el && !el.isConnected)) {
      this.needsHitTest = false;
      if (m.present) this.setTarget(document.elementFromPoint(m.tx, m.ty));
    }

    m.step(dt);
    const pose = m.pose();
    const frame = frameFromPose(m.x, m.y, pose, this.cfg.size);
    const t = m.time;

    // The dashed path behind the tail, and streaks off the wingtips when flying fast.
    const flying = m.present && !m.hidden;
    if (flying && m.speed > 40) {
      const tail = project(frame, PLANE.tail);
      this.route.add(tail.x, tail.y, t, 3);
    }
    if (flying && m.speed > 650) {
      const l = project(frame, PLANE.tipL), r = project(frame, PLANE.tipR);
      this.tipL.add(l.x, l.y, t, 2);
      this.tipR.add(r.x, r.y, t, 2);
    }
    this.route.prune(t);
    this.tipL.prune(t);
    this.tipR.prune(t);
    this.confetti.step(dt);
    this.ripples = this.ripples.filter((r) => (r.age += dt) < r.life);

    const toneTarget = this.surface === "dark" ? 1 : 0;
    this.toneMix += (toneTarget - this.toneMix) * Math.min(1, dt * 10);
    if (Math.abs(toneTarget - this.toneMix) < 0.003) this.toneMix = toneTarget;
    const glowTarget = m.locked && flying ? 1 : 0;
    this.glow += (glowTarget - this.glow) * Math.min(1, dt * 12);
    if (Math.abs(glowTarget - this.glow) < 0.003) this.glow = glowTarget;

    const reticleBusy = this.updateReticle(dt);
    const magnetsBusy = this.updateMagnets(dt);
    this.draw(frame, pose.vis);

    const busy =
      !m.asleep || !this.route.empty || !this.tipL.empty || !this.tipR.empty ||
      this.confetti.alive || this.ripples.length > 0 || reticleBusy || magnetsBusy ||
      this.toneMix !== toneTarget || this.glow !== glowTarget;
    if (busy) this.raf = requestAnimationFrame(this.frame);
  };

  private draw(frame: PlaneFrame, vis: number): void {
    const dark = this.toneMix;
    const t = this.model.time;

    let vertices = 0;
    const draws: RibbonDraw[] = [];
    const route = writeRibbon(this.route, t, 2, false, this.ribbonData, vertices);
    if (route) {
      draws.push({ first: vertices, count: route, color: mix(INK, HL, dark), alpha: lerp(0.5, 0.8, dark), dash: [7, 6] });
      vertices += route;
    }
    for (const trail of [this.tipL, this.tipR]) {
      const n = writeRibbon(trail, t, 1.6, true, this.ribbonData, vertices);
      if (!n) continue;
      draws.push({ first: vertices, count: n, color: mix(BLUE, PAPER, dark), alpha: lerp(0.4, 0.6, dark), dash: [0, 0] });
      vertices += n;
    }

    const alt = frame.alt;
    const shadow =
      vis > 0.01
        ? {
            points: convexHull(shadowPoints(frame)),
            soft: 1.2 + alt * 0.1,
            alpha: vis * lerp(0.26, 0.5, dark) * (1 - clamp(alt / 220, 0, 0.6)),
          }
        : null;

    const rings = this.ripples.map((r) => ({ x: r.x, y: r.y, color: r.color, ...rippleShape(r) }));
    const count = this.confetti.write(this.confettiData);

    this.renderer.render({
      width: this.width,
      height: this.height,
      plane: vis > 0.002 ? { frame, alpha: vis, edge: INK_EDGE, edgeAlpha: lerp(0.78, 0.5, dark), glow: this.glow } : null,
      shadow,
      ribbons: { data: this.ribbonData, vertices, draws },
      confetti: { data: this.confettiData, count },
      rings,
    });
  }

  /** Corner brackets: they fly out of the pointer and frame the control it's over. */
  private updateReticle(dt: number): boolean {
    const m = this.model, r = this.ret;
    const kind = this.target.kind;
    const el = kind === "press" || kind === "blocked" ? this.target.element : null;
    let tx: number, ty: number, tw: number, th: number, ta: number;
    if (el && m.present && !m.hidden) {
      const b = el.getBoundingClientRect();
      // Cards and wrapped links are too big to frame: lock on around the pointer instead.
      const big = b.width > 440 || b.height > 150 || b.width < 2 || b.height < 2 || el.getClientRects().length > 1;
      if (big) {
        tw = th = 34;
        tx = m.tx - 17;
        ty = m.ty - 17;
      } else {
        const pad = 5;
        tx = b.left - pad;
        ty = b.top - pad;
        tw = b.width + pad * 2;
        th = b.height + pad * 2;
      }
      ta = kind === "blocked" ? 0.55 : 1;
    } else {
      tw = th = 10;
      tx = m.tx - 5;
      ty = m.ty - 5;
      ta = 0;
    }
    if (r.a.x < 0.02 && ta > 0) {
      // Locking on from nothing: start at the pointer so the brackets burst out of it.
      r.x.x = m.tx - 5;
      r.y.x = m.ty - 5;
      r.w.x = r.h.x = 10;
      r.x.v = r.y.v = r.w.v = r.h.v = 0;
    }
    const steps = Math.max(1, Math.ceil(dt * 120));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      stepSpring(r.x, tx, 26, 0.72, h);
      stepSpring(r.y, ty, 26, 0.72, h);
      stepSpring(r.w, tw, 26, 0.72, h);
      stepSpring(r.h, th, 26, 0.72, h);
      stepSpring(r.a, ta, 22, 1, h);
    }
    const a = clamp(r.a.x, 0, 1);
    this.reticle.style.opacity = a.toFixed(3);
    if (a > 0.003) {
      const x = r.x.x, y = r.y.x, w = Math.max(r.w.x, 6), hh = Math.max(r.h.x, 6);
      const c = clamp(Math.min(w, hh) * 0.3, 5, 12);
      const spots: [number, number][] = [[x, y], [x + w - c, y], [x + w - c, y + hh - c], [x, y + hh - c]];
      this.corners.forEach((corner, i) => {
        const [px, py] = spots[i] ?? [x, y];
        corner.style.width = corner.style.height = `${c.toFixed(1)}px`;
        corner.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
      });
    }
    const settled = (s: Spring, target: number) => Math.abs(s.v) < 0.01 && Math.abs(s.x - target) < 0.05;
    return !(settled(r.x, tx) && settled(r.y, ty) && settled(r.w, tw) && settled(r.h, th) && settled(r.a, ta));
  }

  /** Buttons marked data-magnetic lean toward the pointer and spring back when it leaves. */
  private updateMagnets(dt: number): boolean {
    const m = this.model;
    const active =
      this.cfg.magnetic && this.target.magnetic && m.present && !m.hidden && this.target.element instanceof HTMLElement
        ? this.target.element
        : null;
    if (active && !this.magnets.has(active)) this.magnets.set(active, { x: spring(), y: spring() });
    let busy = false;
    const steps = Math.max(1, Math.ceil(dt * 120));
    const h = dt / steps;
    for (const [el, s] of this.magnets) {
      const holding = el === active && el.isConnected;
      let gx = 0, gy = 0;
      if (holding) {
        const b = el.getBoundingClientRect();
        const cx = b.left + b.width / 2 - s.x.x;
        const cy = b.top + b.height / 2 - s.y.x;
        gx = clamp((m.tx - cx) * 0.22, -10, 10);
        gy = clamp((m.ty - cy) * 0.3, -7, 7);
      }
      for (let i = 0; i < steps; i++) {
        stepSpring(s.x, gx, holding ? 14 : 9, holding ? 0.8 : 0.35, h);
        stepSpring(s.y, gy, holding ? 14 : 9, holding ? 0.8 : 0.35, h);
      }
      const resting = Math.abs(s.x.x - gx) < 0.05 && Math.abs(s.y.x - gy) < 0.05 && Math.abs(s.x.v) < 0.05 && Math.abs(s.y.v) < 0.05;
      if (!el.isConnected || (!holding && resting)) {
        el.style.removeProperty("translate");
        this.magnets.delete(el);
        continue;
      }
      el.style.translate = `${s.x.x.toFixed(2)}px ${s.y.x.toFixed(2)}px`;
      if (!resting) busy = true;
    }
    return busy;
  }
}
