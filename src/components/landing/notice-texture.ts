/**
 * Draws the sheets the landing scene is made of onto one canvas atlas:
 *  - slot 0: the sample circular (the same fictional notice the app ships as its demo),
 *  - slot 1: a generic, unreadable page for the paper storm.
 * It also returns where each extracted phrase sits on the notice, in page UV space
 * (u to the right, v downward, both 0..1), so the shader can highlight exactly those words.
 */

export const PAGE_W = 1024;
export const PAGE_H = 1448; // A4 ratio (1 : 1.414)

export interface HighlightRect {
  /** u0, v0, u1, v1 in page UV space. */
  rect: [number, number, number, number];
}

export interface NoticeAtlas {
  canvas: HTMLCanvasElement;
  /** In page order: exams, attendance, registration, fee, assignment, ambiguous result date. */
  highlights: HighlightRect[];
}

type Run = { text: string; mark?: number };
type Line =
  | { kind: "text"; runs: Run[]; font: string; color?: string; align?: "left" | "center" | "right"; gapAfter?: number }
  | { kind: "rule"; gapAfter?: number }
  | { kind: "space"; size: number };

const SERIF = '"Times New Roman", Times, Georgia, serif';
const MONO = 'Consolas, "Courier New", monospace';
const SANS = '"Segoe UI", Arial, Helvetica, sans-serif';

function t(text: string, mark?: number): Run {
  return { text, mark };
}

function body(...runs: Run[]): Line {
  return { kind: "text", runs, font: `25px ${SERIF}` };
}

function heading(text: string): Line {
  return { kind: "text", runs: [t(text)], font: `bold 25px ${SERIF}`, gapAfter: 4 };
}

/** The notice text, broken by hand so that every highlighted phrase stays on one line. */
const NOTICE: Line[] = [
  { kind: "space", size: 18 },
  { kind: "text", runs: [t("HOLY CROSS INSTITUTE OF TECHNOLOGY")], font: `600 20px ${SANS}`, align: "center", color: "#4A5162", gapAfter: 8 },
  { kind: "text", runs: [t("Department of Computer Applications")], font: `italic 32px ${SERIF}`, align: "center", gapAfter: 18 },
  { kind: "rule", gapAfter: 16 },
  { kind: "text", runs: [t("Circular No: DCA/IA/2026-17")], font: `19px ${MONO}`, color: "#4A5162", gapAfter: 2 },
  { kind: "text", runs: [t("Date of Issue: 12 November 2026")], font: `19px ${MONO}`, color: "#4A5162", gapAfter: 22 },
  { kind: "text", runs: [t("Internal Assessment Announcement — Semester V")], font: `bold 31px ${SERIF}`, align: "center", gapAfter: 22 },
  body(t("To all students of BCA Semester V,")),
  { kind: "space", size: 14 },
  heading("1. IA Examination Schedule"),
  body(t("The Internal Assessment examinations will be held")),
  body(t("from 28 November 2026 to 5 December 2026", 0), t(" as per the")),
  body(t("timetable displayed on the department notice board.")),
  { kind: "space", size: 14 },
  heading("2. Eligibility and Attendance"),
  body(t("A student must have a "), t("minimum of 75% attendance", 1), t(" in")),
  body(t("each subject to be eligible to appear for the IA.")),
  { kind: "space", size: 14 },
  heading("3. Registration"),
  body(t("All students must complete their IA registration on")),
  body(t("the student portal "), t("before 24 November 2026", 2), t(".")),
  body(t("The registration fee is ₹500", 3), t(", payable online.")),
  { kind: "space", size: 14 },
  heading("4. Assignment Submission"),
  body(t("Submit the Machine Learning assignment (Assignment 3)")),
  body(t("on or before 30 November 2026", 4), t(" as a printed report")),
  body(t("with a soft copy uploaded to the LMS.")),
  { kind: "space", size: 14 },
  heading("5. Required Documents"),
  body(t("Student identity card, IA hall ticket and one")),
  body(t("passport-sized photograph.")),
  { kind: "space", size: 14 },
  heading("6. Result Declaration"),
  body(t("The IA results will be declared")),
  body(t("within seven working days", 5), t(" after the examinations.")),
  { kind: "space", size: 34 },
  { kind: "text", runs: [t("Head of Department")], font: `italic 24px ${SERIF}`, align: "right", gapAfter: 2 },
  { kind: "text", runs: [t("Department of Computer Applications")], font: `19px ${SERIF}`, align: "right", color: "#4A5162" },
];

const MARGIN_X = 92;
const LINE_H = 37;

function drawPaper(ctx: CanvasRenderingContext2D, x: number, w: number, h: number, tone: string) {
  ctx.fillStyle = tone;
  ctx.fillRect(x, 0, w, h);
  // Soft light falloff toward the edges, like a real sheet under a lamp.
  const g = ctx.createRadialGradient(x + w * 0.45, h * 0.35, w * 0.1, x + w * 0.5, h * 0.5, w * 0.95);
  g.addColorStop(0, "rgba(255,255,255,0.18)");
  g.addColorStop(1, "rgba(120,104,80,0.10)");
  ctx.fillStyle = g;
  ctx.fillRect(x, 0, w, h);
}

function drawNotice(ctx: CanvasRenderingContext2D): HighlightRect[] {
  drawPaper(ctx, 0, PAGE_W, PAGE_H, "#F6F1E6");
  const maxW = PAGE_W - MARGIN_X * 2;
  const marks: HighlightRect[] = [];
  let y = 64;

  for (const line of NOTICE) {
    if (line.kind === "space") {
      y += line.size;
      continue;
    }
    if (line.kind === "rule") {
      ctx.fillStyle = "#1D2130";
      ctx.fillRect(MARGIN_X, y, maxW, 2);
      ctx.fillRect(MARGIN_X, y + 5, maxW, 1);
      y += 6 + (line.gapAfter ?? 0);
      continue;
    }

    ctx.font = line.font;
    ctx.textBaseline = "alphabetic";
    const full = line.runs.map((r) => r.text).join("");
    let width = ctx.measureText(full).width;
    // Never overflow the page: shrink this one line if a system font runs wide.
    let scale = 1;
    if (width > maxW) {
      scale = maxW / width;
      width = maxW;
    }
    const align = line.align ?? "left";
    let x = align === "center" ? (PAGE_W - width) / 2 : align === "right" ? PAGE_W - MARGIN_X - width : MARGIN_X;
    const baseline = y + 26;

    ctx.save();
    ctx.translate(x, 0);
    ctx.scale(scale, 1);
    let cursor = 0;
    for (const run of line.runs) {
      const w = ctx.measureText(run.text).width;
      if (run.mark !== undefined) {
        const u0 = (x + cursor * scale - 5) / PAGE_W;
        const u1 = (x + (cursor + w) * scale + 5) / PAGE_W;
        const v0 = (baseline - 25) / PAGE_H;
        const v1 = (baseline + 8) / PAGE_H;
        marks[run.mark] = { rect: [u0, v0, u1, v1] };
      }
      ctx.fillStyle = line.color ?? "#1D2130";
      ctx.fillText(run.text, cursor, baseline);
      cursor += w;
    }
    ctx.restore();
    x = 0;
    y += LINE_H + (line.gapAfter ?? 0);
  }

  // A faint official stamp, bottom left.
  ctx.save();
  ctx.translate(MARGIN_X + 70, PAGE_H - 170);
  ctx.rotate(-0.18);
  ctx.strokeStyle = "rgba(37,71,235,0.28)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 58, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 47, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "rgba(37,71,235,0.30)";
  ctx.font = `600 13px ${SANS}`;
  ctx.textAlign = "center";
  ctx.fillText("DCA · HCIT", 0, 5);
  ctx.restore();

  return marks;
}

/** Deterministic pseudo-random numbers so every visit draws the same pages. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let r = Math.imul(a ^ (a >>> 15), 1 | a);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function drawGenericPage(ctx: CanvasRenderingContext2D, x0: number) {
  drawPaper(ctx, x0, PAGE_W, PAGE_H, "#EFE9DC");
  const rand = mulberry32(7);
  const left = x0 + MARGIN_X;
  const maxW = PAGE_W - MARGIN_X * 2;
  ctx.fillStyle = "#2A3040";
  ctx.fillRect(x0 + PAGE_W / 2 - 170, 90, 340, 18);
  ctx.fillStyle = "#8C8576";
  ctx.fillRect(x0 + PAGE_W / 2 - 230, 128, 460, 11);
  ctx.fillStyle = "#2A3040";
  ctx.fillRect(left, 175, maxW, 3);
  let y = 230;
  while (y < PAGE_H - 140) {
    const isHead = rand() < 0.12;
    if (isHead) {
      y += 18;
      ctx.fillStyle = "#3C4252";
      ctx.fillRect(left, y, 180 + rand() * 180, 13);
      y += 36;
      continue;
    }
    const lines = 2 + Math.floor(rand() * 4);
    for (let i = 0; i < lines && y < PAGE_H - 140; i++) {
      const last = i === lines - 1;
      const w = last ? maxW * (0.35 + rand() * 0.45) : maxW * (0.9 + rand() * 0.1);
      ctx.fillStyle = "#A39C8C";
      ctx.fillRect(left, y, w, 9);
      y += 30;
    }
    y += 16;
  }
}

export function buildNoticeAtlas(): NoticeAtlas {
  const canvas = document.createElement("canvas");
  canvas.width = PAGE_W * 2;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  const highlights = drawNotice(ctx);
  drawGenericPage(ctx, PAGE_W);
  return { canvas, highlights };
}
