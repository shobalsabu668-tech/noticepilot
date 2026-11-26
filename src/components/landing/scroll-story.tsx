"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowRight, FileText, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { PaperScene, type SceneState } from "./paper-scene";

/* ------------------------------------------------------------------------------------------
 * Content. Everything here is real text in the DOM (the canvas is decoration only), and the
 * extracted items are the app's own fictional sample notice, the same one "Explore Demo" opens.
 * ---------------------------------------------------------------------------------------- */

const STEPS = [
  {
    n: "01",
    title: "Upload your document",
    text: "Drop in a PDF, Word file or image. NoticePilot reads it locally in your browser.",
  },
  {
    n: "02",
    title: "AI understands it",
    text: "Dates, requirements, fees and instructions are extracted — with exact source references. Unclear dates are flagged for you to confirm, never guessed.",
  },
  {
    n: "03",
    title: "Get your action plan",
    text: "Receive a clear summary, deadlines and an actionable checklist you can approve and track.",
  },
] as const;

/** In page order, matching the highlights drawn on the notice. */
const CARDS = [
  { tag: "Exam", title: "IA examinations", date: "28 Nov – 5 Dec" },
  { tag: "Rule", title: "Minimum 75% attendance to sit the IA", date: "Eligibility" },
  { tag: "Deadline", title: "Complete IA registration on the portal", date: "24 Nov 2026" },
  { tag: "Fee", title: "Pay the ₹500 registration fee", date: "24 Nov 2026" },
  { tag: "Deadline", title: "Submit ML Assignment 3", date: "30 Nov 2026" },
  { tag: "Check", title: "Result declaration date", date: "Needs confirmation", confirm: true },
] as const;

/* ------------------------------------------------------------------------------------------
 * Timeline helpers.
 * ---------------------------------------------------------------------------------------- */

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

type Mode = "cinematic" | "static";

function prefersStatic(): boolean {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return true;
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  if (nav.connection?.saveData) return true;
  if (typeof nav.deviceMemory === "number" && nav.deviceMemory <= 2) return true;
  return false;
}

/* ------------------------------------------------------------------------------------------
 * The component.
 * ---------------------------------------------------------------------------------------- */

export function ScrollStory() {
  const [mode, setMode] = useState<Mode>("cinematic");

  useEffect(() => {
    if (prefersStatic()) setMode("static");
  }, []);

  const fallback = useCallback(() => setMode("static"), []);

  if (mode === "static") return <StaticStory />;
  return <CinematicStory onFallback={fallback} />;
}

function CinematicStory({ onFallback }: { onFallback: () => void }) {
  const rootRef = useRef<HTMLElement>(null);
  const stickyRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const heroRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);
  const colRef = useRef<HTMLDivElement>(null);
  const beamRef = useRef<HTMLDivElement>(null);
  const ctaRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const stepRefs = useRef<(HTMLDivElement | null)[]>([]);
  const cardSlotRefs = useRef<(HTMLLIElement | null)[]>([]);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const pathRefs = useRef<(SVGPathElement | null)[]>([]);
  const dotRefs = useRef<(SVGCircleElement | null)[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const root = rootRef.current;
    const sticky = stickyRef.current;
    const canvas = canvasRef.current;
    if (!root || !sticky || !canvas) return;

    const narrow = window.matchMedia("(max-width: 767px)").matches;
    let scene: PaperScene | null = null;
    let disposed = false;
    let raf = 0;
    let running = false;
    let visible = true;
    let target = 0;
    let current = 0;
    let last = performance.now();
    const t0 = last;
    const mouse = { x: 0, y: 0, sx: 0, sy: 0, active: 0 };
    let cardAnchors: { x: number; y: number }[] = [];

    const measure = () => {
      const r = root.getBoundingClientRect();
      const total = Math.max(1, r.height - window.innerHeight);
      target = clamp01(-r.top / total);
    };

    const measureCards = () => {
      const base = sticky.getBoundingClientRect();
      cardAnchors = cardSlotRefs.current.map((el) => {
        if (!el) return { x: 0, y: 0 };
        const r = el.getBoundingClientRect();
        return { x: r.left - base.left - 6, y: r.top - base.top + r.height / 2 };
      });
    };

    const resize = () => {
      if (!scene) return;
      const dpr = Math.min(window.devicePixelRatio || 1, narrow ? 1 : 1.5);
      scene.resize(sticky.clientWidth, sticky.clientHeight, dpr);
      measure();
      measureCards();
      kick();
    };

    const frame = (now: number) => {
      raf = 0;
      if (!scene || disposed) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      current += (target - current) * (1 - Math.exp(-dt * 7));
      if (Math.abs(target - current) < 0.0002) current = target;
      mouse.sx += (mouse.x - mouse.sx) * (1 - Math.exp(-dt * 4));
      mouse.sy += (mouse.y - mouse.sy) * (1 - Math.exp(-dt * 4));

      draw(scene, current, (now - t0) / 1000);

      if (visible && !document.hidden) {
        raf = requestAnimationFrame(frame);
      } else {
        running = false;
      }
    };

    const kick = () => {
      if (running || disposed) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };

    const draw = (s: PaperScene, p: number, time: number) => {
      const [halfW, halfH] = s.half;
      const desktop = s.aspect >= 1.15;

      // Beats.
      const heroT = easeInOut(smooth(0.1, 0.34, p));
      const recede = easeInOut(smooth(0.1, 0.36, p));
      const scanT = clamp01((p - 0.28) / (0.44 - 0.28));
      const hl = [0, 1, 2, 3, 4].map((i) => smooth(0.44 + i * 0.035, 0.5 + i * 0.035, p));
      const amber = smooth(0.61, 0.67, p);
      const cardsT = smooth(0.66, 0.72, p);

      // The sample notice: from somewhere in the storm to a reading position.
      const fromPos: [number, number, number] = [halfW * 0.62, -halfH * 0.28, -4];
      const scaleRead = desktop ? Math.min(2.02, halfW * 0.72) : (halfH * 0.78) / 1.414;
      let readPos: [number, number, number] = desktop
        ? [-halfW * 0.42, -halfH * 0.07, 0]
        : [0, halfH * 0.36, 0];
      let readScale = scaleRead;
      if (!desktop) {
        // Make room for the checklist under the page on narrow screens.
        readPos = [0, lerp(halfH * 0.36, halfH * 0.56, cardsT), 0];
        readScale = lerp(scaleRead, scaleRead * 0.72, cardsT);
      }
      const sway = Math.sin(time * 0.5) * 0.04 * (1 - heroT);
      const readRotY = desktop ? lerp(0.3, 0.16, smooth(0.34, 0.95, p)) : 0.06;
      const state: SceneState = {
        time,
        heroPos: [
          lerp(fromPos[0], readPos[0], heroT),
          lerp(fromPos[1], readPos[1], heroT) + Math.sin(Math.PI * heroT) * 0.5,
          lerp(fromPos[2], readPos[2], heroT),
        ],
        heroRot: [
          lerp(0.9, -0.05, heroT) + sway,
          lerp(-1.1, readRotY, heroT),
          lerp(0.5, desktop ? 0.025 : 0, heroT) + sway,
        ],
        heroScale: lerp(0.9, readScale, heroT),
        heroCurl: lerp(0.16, 0.012, heroT),
        heroBright: heroT * 0.6,
        recede,
        dim: recede,
        scan: scanT > 0 && scanT < 1 ? scanT * 1.04 - 0.02 : -1,
        scanned: scanT * 1.04 - 0.02,
        hl,
        amber,
        mouse: [mouse.sx * halfW, mouse.sy * halfH],
        mouseAmt: mouse.active * (1 - recede),
        camera: [mouse.sx * 0.18 * (1 - recede * 0.6), mouse.sy * 0.12 * (1 - recede * 0.6)],
      };
      s.render(state);

      // Headline and scroll hint.
      const heroOut = smooth(0.04, 0.13, p);
      setLayer(heroRef.current, 1 - heroOut, -60 * smooth(0, 0.16, p));
      setLayer(hintRef.current, 1 - smooth(0.0, 0.05, p), 0);

      // The story column.
      const col = colRef.current;
      if (col) {
        const a = smooth(0.15, 0.21, p);
        col.style.opacity = a.toFixed(3);
        col.style.visibility = a < 0.01 ? "hidden" : "visible";
      }
      const stepAlpha = [
        smooth(0.17, 0.22, p) * (1 - smooth(0.42, 0.46, p)),
        smooth(0.44, 0.48, p) * (1 - smooth(0.64, 0.68, p)),
        smooth(0.66, 0.7, p),
      ];
      stepRefs.current.forEach((el, i) => {
        const a = stepAlpha[i] ?? 0;
        if (!el) return;
        el.style.opacity = a.toFixed(3);
        el.style.transform = `translate3d(0, ${((1 - a) * 12).toFixed(1)}px, 0)`;
      });

      // Scan light across the page.
      const beam = beamRef.current;
      if (beam) {
        const on = state.scan >= 0 ? Math.sin(Math.PI * scanT) : 0;
        if (on > 0.001) {
          const [x0, y0] = s.projectHero(-0.04, state.scan);
          const [x1, y1] = s.projectHero(1.04, state.scan);
          const len = Math.hypot(x1 - x0, y1 - y0);
          const ang = Math.atan2(y1 - y0, x1 - x0);
          beam.style.opacity = on.toFixed(3);
          beam.style.width = `${len.toFixed(1)}px`;
          beam.style.transform = `translate3d(${x0.toFixed(1)}px, ${y0.toFixed(1)}px, 0) rotate(${ang.toFixed(4)}rad)`;
        } else {
          beam.style.opacity = "0";
        }
      }

      // Extracted items and the threads that tie each one to its sentence.
      CARDS.forEach((card, i) => {
        const c = smooth(0.68 + i * 0.03, 0.74 + i * 0.03, p);
        const inner = cardRefs.current[i];
        if (inner) {
          inner.style.opacity = c.toFixed(3);
          inner.style.transform = `translate3d(${((1 - c) * 28).toFixed(1)}px, 0, 0)`;
        }
        const path = pathRefs.current[i];
        const dot = dotRefs.current[i];
        const rect = s.highlights[i]?.rect;
        const anchor = cardAnchors[i];
        if (!path || !dot || !rect || !anchor || !desktop) {
          path?.setAttribute("opacity", "0");
          dot?.setAttribute("opacity", "0");
          return;
        }
        const [ax, ay] = s.projectHero(rect[2] + 0.004, (rect[1] + rect[3]) / 2);
        const bx = anchor.x;
        const by = anchor.y;
        const dx = Math.max(40, (bx - ax) * 0.5);
        path.setAttribute(
          "d",
          `M${ax.toFixed(1)},${ay.toFixed(1)} C${(ax + dx).toFixed(1)},${ay.toFixed(1)} ${(bx - dx).toFixed(1)},${by.toFixed(1)} ${bx.toFixed(1)},${by.toFixed(1)}`,
        );
        if ("confirm" in card) {
          path.setAttribute("opacity", (c * 0.9).toFixed(3));
        } else {
          path.setAttribute("opacity", "0.85");
          path.style.strokeDashoffset = (1 - c).toFixed(3);
        }
        dot.setAttribute("cx", ax.toFixed(1));
        dot.setAttribute("cy", ay.toFixed(1));
        dot.setAttribute("opacity", c.toFixed(3));
      });

      // On narrow screens the column sits under the page: keep the step text low until the
      // checklist arrives (the switch happens while the captions cross-fade, so nothing jumps).
      const list = listRef.current;
      if (list) list.style.display = desktop || cardsT > 0.001 ? "" : "none";
      const cta = ctaRef.current;
      if (cta) {
        const a = smooth(0.88, 0.94, p);
        cta.style.display = desktop || a > 0.001 ? "" : "none";
        cta.style.opacity = a.toFixed(3);
        cta.style.transform = `translate3d(0, ${((1 - a) * 10).toFixed(1)}px, 0)`;
        cta.style.visibility = a < 0.01 ? "hidden" : "visible";
      }
    };

    try {
      scene = new PaperScene(canvas, narrow ? 18 : 44);
    } catch (err) {
      console.warn("[NoticePilot] 3D scene unavailable, showing the static story.", err);
      onFallback();
      return;
    }

    const onLost = (e: Event) => {
      e.preventDefault();
      onFallback();
    };
    canvas.addEventListener("webglcontextlost", onLost);

    const onScroll = () => {
      measure();
      kick();
    };
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const r = sticky.getBoundingClientRect();
      mouse.x = ((e.clientX - r.left) / r.width) * 2 - 1;
      mouse.y = -(((e.clientY - r.top) / r.height) * 2 - 1);
      mouse.active = 1;
      kick();
    };
    const onLeave = () => {
      mouse.active = 0;
    };
    const onVisibility = () => {
      if (!document.hidden) kick();
    };

    const ro = new ResizeObserver(resize);
    ro.observe(sticky);
    const io = new IntersectionObserver(
      (entries) => {
        visible = entries.some((e) => e.isIntersecting);
        if (visible) kick();
      },
      { rootMargin: "100px" },
    );
    io.observe(root);
    window.addEventListener("scroll", onScroll, { passive: true });
    sticky.addEventListener("pointermove", onPointer);
    sticky.addEventListener("pointerleave", onLeave);
    document.addEventListener("visibilitychange", onVisibility);
    void document.fonts?.ready.then(() => {
      if (!disposed) {
        measureCards();
        kick();
      }
    });

    resize();
    setReady(true);

    return () => {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("scroll", onScroll);
      sticky.removeEventListener("pointermove", onPointer);
      sticky.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("webglcontextlost", onLost);
      scene?.dispose();
    };
  }, [onFallback]);

  return (
    <section
      ref={rootRef}
      className="relative h-[460vh] bg-ink-950 text-paper"
      aria-label="How NoticePilot works"
    >
      <div ref={stickyRef} className="on-ink sticky top-0 h-[100vh] overflow-hidden supports-[height:100svh]:h-[100svh]">
        {/* Atmosphere behind the canvas. */}
        <div
          aria-hidden
          className="absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_0%,#1A2340_0%,#0E1426_45%,#0A0E1A_80%)]"
        />
        <div
          aria-hidden
          className="absolute -left-1/4 top-[-30%] h-[90%] w-[70%] rotate-[-18deg] bg-[radial-gradient(closest-side,rgba(255,212,59,0.10),transparent)] blur-2xl"
        />
        <canvas
          ref={canvasRef}
          aria-hidden
          className={cn(
            "absolute inset-0 h-full w-full transition-opacity duration-1000 ease-ink",
            ready ? "opacity-100" : "opacity-0",
          )}
        />
        {/* Vignette keeps text readable over moving paper. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_70%_at_50%_45%,transparent_40%,rgba(10,14,26,0.75)_100%)]"
        />
        <div
          ref={beamRef}
          aria-hidden
          className="pointer-events-none absolute left-0 top-0 h-[2px] origin-left rounded-full bg-gradient-to-r from-transparent via-[#BFD6FF] to-transparent opacity-0 shadow-[0_0_28px_8px_rgba(120,170,255,0.35)]"
        />
        <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full">
          {CARDS.map((card, i) => (
            <g key={card.title}>
              <path
                ref={(el) => {
                  pathRefs.current[i] = el;
                }}
                fill="none"
                stroke={"confirm" in card ? "#E0A040" : "#FFD43B"}
                strokeWidth={1.25}
                pathLength={1}
                strokeDasharray={"confirm" in card ? "0.012 0.012" : "1 1"}
                strokeDashoffset={"confirm" in card ? 0 : 1}
                opacity={0}
              />
              <circle
                ref={(el) => {
                  dotRefs.current[i] = el;
                }}
                r={3}
                fill={"confirm" in card ? "#E0A040" : "#FFD43B"}
                opacity={0}
              />
            </g>
          ))}
        </svg>

        {/* 1 — The pile: headline over the paper storm. */}
        <div
          ref={heroRef}
          className="absolute inset-0 flex items-center justify-center px-5 pt-16 will-change-transform"
        >
          <div className="relative mx-auto max-w-4xl text-center">
            <div
              aria-hidden
              className="absolute inset-[-12%] -z-10 bg-[radial-gradient(closest-side,rgba(10,14,26,0.85),rgba(10,14,26,0.4)_60%,transparent)]"
            />
            <p className="mb-7 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-3.5 py-1.5 font-mono text-[11px] uppercase tracking-[0.16em] text-paper/80 backdrop-blur-sm">
              <Sparkles className="h-3.5 w-3.5 text-hl" aria-hidden />
              AI-powered academic command centre
            </p>
            <h1 className="font-display text-[clamp(2.9rem,8.2vw,7rem)] font-normal leading-[0.95] tracking-[-0.02em] text-paper">
              Your academic documents.
              <br />
              <span className="hl-mark hl-mark-sweep italic">Finally under control.</span>
            </h1>
            <p className="mx-auto mt-7 max-w-xl text-[17px] leading-relaxed text-paper/70">
              Upload college notices, syllabuses and assignment instructions. Let AI turn
              complicated documents into clear answers, important deadlines and actionable
              tasks.
            </p>
            <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Link
                href="/app/start"
                data-magnetic
                className="group inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-hl px-7 text-[15px] font-semibold text-ink-950 shadow-[0_10px_30px_-10px_rgba(255,212,59,0.6)] transition-transform duration-200 ease-ink hover:-translate-y-0.5 sm:w-auto"
              >
                Get Started
                <ArrowRight className="h-4 w-4 transition-transform duration-200 ease-ink group-hover:translate-x-0.5" aria-hidden />
              </Link>
              <Link
                href="/app/demo"
                data-magnetic
                className="inline-flex h-12 w-full items-center justify-center rounded-xl border border-white/20 bg-white/[0.03] px-7 text-[15px] font-medium text-paper backdrop-blur-sm transition-colors duration-200 hover:border-white/50 hover:bg-white/[0.07] sm:w-auto"
              >
                Explore Demo
              </Link>
            </div>
          </div>
        </div>

        <div
          ref={hintRef}
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-6 flex flex-col items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.2em] text-paper/50"
        >
          Scroll — watch a notice become a plan
          <ArrowDown className="h-4 w-4 animate-pulse" />
        </div>

        {/* 2–5 — The story column. */}
        <div
          ref={colRef}
          className={cn(
            "invisible absolute inset-x-5 bottom-5 flex flex-col opacity-0",
            // Side column once the screen is wider than tall (matches the scene's layout switch).
            "[@media(min-aspect-ratio:23/20)]:inset-x-auto [@media(min-aspect-ratio:23/20)]:bottom-[7%] [@media(min-aspect-ratio:23/20)]:left-[54%] [@media(min-aspect-ratio:23/20)]:right-[5%] [@media(min-aspect-ratio:23/20)]:top-[11%] [@media(min-aspect-ratio:23/20)]:justify-center",
          )}
        >
          <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-hl/90">
            How it works · Three steps to clarity
          </p>
          <div className="mt-3 grid">
            {STEPS.map((step, i) => (
              <div
                key={step.n}
                ref={(el) => {
                  stepRefs.current[i] = el;
                }}
                className="[grid-area:1/1] opacity-0"
              >
                <div className="flex items-baseline gap-3">
                  <span className="font-mono text-[13px] text-paper/40">{step.n}</span>
                  <h2 className="font-display text-[clamp(1.9rem,3.4vw,3rem)] font-normal leading-[1.02] tracking-tight text-paper">
                    {step.title}
                  </h2>
                </div>
                <p
                  className={cn(
                    "mt-2.5 max-w-md text-[14.5px] leading-relaxed text-paper/65 md:text-[15.5px]",
                    // Narrow screens: the checklist itself carries step 3.
                    i === 2 && "[@media(max-aspect-ratio:23/20)]:hidden",
                  )}
                >
                  {step.text}
                </p>
              </div>
            ))}
          </div>

          <ol ref={listRef} className="mt-5 space-y-1.5 md:mt-7 md:space-y-2" aria-label="Extracted from the sample notice">
            {CARDS.map((card, i) => (
              <li
                key={card.title}
                ref={(el) => {
                  cardSlotRefs.current[i] = el;
                }}
              >
                <div
                  ref={(el) => {
                    cardRefs.current[i] = el;
                  }}
                  className={cn(
                    "flex items-center gap-3 rounded-lg border px-3 py-2 opacity-0 backdrop-blur-sm md:py-2.5",
                    "confirm" in card
                      ? "border-dashed border-[#E0A040]/70 bg-[#E0A040]/[0.08]"
                      : "border-white/[0.12] bg-white/[0.05]",
                  )}
                >
                  <span
                    className={cn(
                      "w-[62px] shrink-0 rounded px-1.5 py-0.5 text-center font-mono text-[9.5px] uppercase tracking-[0.12em]",
                      "confirm" in card ? "bg-[#E0A040]/20 text-[#F3C27A]" : "bg-hl/15 text-hl",
                    )}
                  >
                    {card.tag}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-paper md:text-[14px]">
                    {card.title}
                  </span>
                  <span
                    className={cn(
                      "hidden shrink-0 font-mono text-[11px] sm:inline",
                      "confirm" in card ? "text-[#F3C27A]" : "text-paper/60",
                    )}
                  >
                    {card.date}
                  </span>
                  <span className="hidden shrink-0 items-center gap-1 rounded border border-white/10 px-1.5 py-0.5 font-mono text-[10px] text-paper/50 lg:inline-flex">
                    <FileText className="h-3 w-3" aria-hidden /> p.1
                  </span>
                </div>
              </li>
            ))}
          </ol>

          <div ref={ctaRef} className="invisible mt-4 flex flex-wrap gap-3 opacity-0 md:mt-6">
            <Link
              href="/app/demo"
              data-magnetic
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-hl px-5 text-sm font-semibold text-ink-950 transition-transform duration-200 ease-ink hover:-translate-y-0.5"
            >
              Open this notice in the app <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <Link
              href="/app/start"
              data-magnetic
              className="hidden h-11 items-center rounded-xl border border-white/20 px-5 text-sm font-medium text-paper transition-colors hover:border-white/50 sm:inline-flex"
            >
              Upload your own
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

function setLayer(el: HTMLElement | null, opacity: number, y: number) {
  if (!el) return;
  el.style.opacity = opacity.toFixed(3);
  el.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`;
  el.style.visibility = opacity < 0.02 ? "hidden" : "visible";
}

/* ------------------------------------------------------------------------------------------
 * Static story: for reduced motion, low-memory devices, or when WebGL isn't available.
 * Same content, told as a page instead of a scene.
 * ---------------------------------------------------------------------------------------- */

function StaticStory() {
  return (
    <>
      <section className="on-ink relative overflow-hidden bg-ink-950 px-5 pb-24 pt-36 text-paper">
        <div
          aria-hidden
          className="absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_0%,#1A2340_0%,#0E1426_45%,#0A0E1A_80%)]"
        />
        <div className="relative mx-auto max-w-4xl text-center">
          <p className="mb-7 inline-flex items-center gap-2 rounded-full border border-white/15 px-3.5 py-1.5 font-mono text-[11px] uppercase tracking-[0.16em] text-paper/80">
            <Sparkles className="h-3.5 w-3.5 text-hl" aria-hidden />
            AI-powered academic command centre
          </p>
          <h1 className="font-display text-[clamp(2.9rem,8.2vw,7rem)] font-normal leading-[0.95] tracking-[-0.02em]">
            Your academic documents.
            <br />
            <span className="hl-mark italic">Finally under control.</span>
          </h1>
          <p className="mx-auto mt-7 max-w-xl text-[17px] leading-relaxed text-paper/70">
            Upload college notices, syllabuses and assignment instructions. Let AI turn
            complicated documents into clear answers, important deadlines and actionable tasks.
          </p>
          <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              href="/app/start"
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-hl px-7 text-[15px] font-semibold text-ink-950 sm:w-auto"
            >
              Get Started <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <Link
              href="/app/demo"
              className="inline-flex h-12 w-full items-center justify-center rounded-xl border border-white/20 px-7 text-[15px] font-medium text-paper sm:w-auto"
            >
              Explore Demo
            </Link>
          </div>
        </div>
      </section>

      <section className="on-ink bg-ink-950 px-5 pb-24 text-paper" aria-label="How NoticePilot works">
        <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[1fr_1fr] lg:items-start">
          <figure className="rotate-[-1.2deg] rounded-md bg-[#F6F1E6] p-7 text-ink-900 shadow-[0_30px_60px_-30px_rgba(0,0,0,0.8)] sm:p-9">
            <p className="text-center text-[11px] font-semibold tracking-[0.14em] text-ink-600">
              HOLY CROSS INSTITUTE OF TECHNOLOGY
            </p>
            <p className="text-center font-display text-xl italic">Department of Computer Applications</p>
            <hr className="my-3 border-ink-900" />
            <p className="text-center font-display text-lg font-semibold">
              Internal Assessment Announcement — Semester V
            </p>
            <div className="mt-4 space-y-3 font-display text-[16px] leading-relaxed">
              <p>
                The Internal Assessment examinations will be held{" "}
                <mark className="hl-mark">from 28 November 2026 to 5 December 2026</mark>.
              </p>
              <p>
                A student must have a <mark className="hl-mark">minimum of 75% attendance</mark> in each
                subject to be eligible to appear for the IA.
              </p>
              <p>
                All students must complete their IA registration on the student portal{" "}
                <mark className="hl-mark">before 24 November 2026</mark>.{" "}
                <mark className="hl-mark">The registration fee is &#8377;500</mark>, payable online.
              </p>
              <p>
                Submit the Machine Learning assignment{" "}
                <mark className="hl-mark">on or before 30 November 2026</mark>.
              </p>
              <p>
                The IA results will be declared{" "}
                <span className="confirm-outline rounded-sm px-0.5">within seven working days</span>{" "}
                after the examinations.
              </p>
            </div>
            <figcaption className="mt-5 font-mono text-[11px] text-ink-500">
              Sample notice (fictional) · the same one the demo opens
            </figcaption>
          </figure>

          <div>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-hl/90">
              How it works · Three steps to clarity
            </p>
            <ol className="mt-4 space-y-6">
              {STEPS.map((step) => (
                <li key={step.n} className="flex gap-4">
                  <span className="pt-2 font-mono text-[13px] text-paper/40">{step.n}</span>
                  <div>
                    <h2 className="font-display text-[34px] font-normal leading-tight">{step.title}</h2>
                    <p className="mt-1.5 text-[15px] leading-relaxed text-paper/65">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
            <ol className="mt-8 space-y-2" aria-label="Extracted from the sample notice">
              {CARDS.map((card) => (
                <li
                  key={card.title}
                  className={cn(
                    "flex items-center gap-3 rounded-lg border px-3 py-2.5",
                    "confirm" in card
                      ? "border-dashed border-[#E0A040]/70 bg-[#E0A040]/[0.08]"
                      : "border-white/[0.12] bg-white/[0.05]",
                  )}
                >
                  <span className="w-[62px] shrink-0 rounded bg-hl/15 px-1.5 py-0.5 text-center font-mono text-[9.5px] uppercase tracking-[0.12em] text-hl">
                    {card.tag}
                  </span>
                  <span className="min-w-0 flex-1 text-[14px] font-medium">{card.title}</span>
                  <span className="shrink-0 font-mono text-[11px] text-paper/60">{card.date}</span>
                </li>
              ))}
            </ol>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href="/app/demo"
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-hl px-5 text-sm font-semibold text-ink-950"
              >
                Open this notice in the app <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
