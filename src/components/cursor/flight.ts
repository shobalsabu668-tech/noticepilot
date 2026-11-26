/**
 * The paper-plane cursor's flight model: pure maths, with no DOM or WebGL, so it can be unit
 * tested on its own.
 *
 * Screen space throughout: x to the right and y down, in CSS pixels, with z pointing out of the
 * screen toward the viewer. The plane's own frame has its nose along +x, its right wing along +y
 * and its top along +z. At heading 0 it flies to the right with its right wing toward the bottom
 * of the screen, as a plane flying east would on a map.
 */

export const TAU = Math.PI * 2;

/** At rest the nose points up and a little to the left, like an ordinary mouse pointer. */
export const REST_HEADING = -Math.PI / 2 - 0.52;

/** Seconds of stillness before the plane settles into its pointer pose. */
export const REST_DELAY = 0.3;

/**
 * At rest it rolls onto its side and dips its nose a touch. Seen three-quarters on like this,
 * the fold and keel show and it reads as a paper plane; level and from above it's just a triangle.
 */
export const REST_BANK = -1.05;
export const REST_PITCH = -0.25;

/** Perspective for points on the plane itself, in px. Smaller is stronger. */
export const FOCAL = 190;

/** Perspective for altitude: a plane this many px up is drawn twice its size. */
export const ALT_SCALE = 170;

/** The light comes from the upper left and slightly in front, so shadows fall down and right. */
export const LIGHT: Vec3 = normalize([-0.45, -0.62, 0.64]);
export const SHADOW_DIR = { x: 0.38, y: 0.62 } as const;

/** A gentle three-quarter view, so the folds read as 3D even when the plane is level. */
export const VIEW_TILT = 0.22;

export type Tone = "light" | "dark";
export type CursorMode = "playful" | "calm";
export type Vec3 = readonly [number, number, number];
/** Row-major 3×3 matrix. */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export function wrapAngle(a: number): number {
  const r = (a + Math.PI) % TAU;
  return (r < 0 ? r + TAU : r) - Math.PI;
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
export function normalize(v: Vec3): Vec3 {
  const m = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / m, v[1] / m, v[2] / m];
}

/* ------------------------------------------------------------------------------------------
 * Springs.
 * ---------------------------------------------------------------------------------------- */

export interface Spring {
  x: number;
  v: number;
}
export const spring = (x = 0): Spring => ({ x, v: 0 });

/** One semi-implicit Euler step of a damped spring toward `target`. */
export function stepSpring(s: Spring, target: number, omega: number, zeta: number, h: number): void {
  s.v += (omega * omega * (target - s.x) - 2 * zeta * omega * s.v) * h;
  s.x += s.v * h;
}

const still = (s: Spring, target: number) => Math.abs(s.v) < 1e-3 && Math.abs(s.x - target) < 1e-3;

/* ------------------------------------------------------------------------------------------
 * Geometry: a dart folded from a notice, one unit long with its nose at +0.5.
 * ---------------------------------------------------------------------------------------- */

export const PLANE = {
  nose: [0.5, 0, 0],
  tail: [-0.5, 0, 0.02],
  keel: [-0.4, 0, -0.17],
  creaseL: [-0.5, -0.16, 0.045],
  tipL: [-0.5, -0.4, 0.14],
  creaseR: [-0.5, 0.16, 0.045],
  tipR: [-0.5, 0.4, 0.14],
} as const satisfies Record<string, Vec3>;
export type PlanePoint = keyof typeof PLANE;
export const PLANE_POINTS = Object.keys(PLANE) as PlanePoint[];

/** Outer edges get a full hairline; folds inside the plane get a lighter one. */
const EDGE = 1;
const FOLD = 0.32;

interface Face {
  points: readonly [PlanePoint, PlanePoint, PlanePoint];
  /** Line weight of the edge opposite each point. */
  edges: readonly [number, number, number];
}

/** The keel, then each wing as an inner and an outer panel either side of a crease. */
const FACES: readonly Face[] = [
  { points: ["nose", "tail", "keel"], edges: [EDGE, EDGE, FOLD] },
  { points: ["nose", "creaseL", "tail"], edges: [EDGE, FOLD, FOLD] },
  { points: ["nose", "tipL", "creaseL"], edges: [EDGE, FOLD, EDGE] },
  { points: ["nose", "tail", "creaseR"], edges: [EDGE, FOLD, FOLD] },
  { points: ["nose", "creaseR", "tipR"], edges: [EDGE, EDGE, FOLD] },
];

/**
 * Floats per vertex: position (3), top-side normal (3), paper coordinates (2), barycentric (3)
 * and the line weights of the triangle's three edges (3).
 */
export const PLANE_STRIDE = 14;

/**
 * Triangles for the plane. Paper coordinates are the sheet's own, turned so the printed lines
 * of the notice run diagonally across the wings as they would on a real folded page.
 */
export function buildPlaneMesh(): Float32Array {
  const out: number[] = [];
  const ca = Math.cos(0.55);
  const sa = Math.sin(0.55);
  for (const face of FACES) {
    const pts = face.points.map((k) => PLANE[k]) as unknown as [Vec3, Vec3, Vec3];
    let n = normalize(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
    // The "top" side faces up; the keel's printed side faces the right wing.
    if (n[2] < -1e-6 || (Math.abs(n[2]) <= 1e-6 && n[1] < 0)) n = [-n[0], -n[1], -n[2]];
    pts.forEach((p, i) => {
      out.push(
        p[0], p[1], p[2],
        n[0], n[1], n[2],
        p[0] * ca - p[1] * sa, p[0] * sa + p[1] * ca,
        i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0,
        ...face.edges,
      );
    });
  }
  return new Float32Array(out);
}

/** Rotation R = Rz(yaw) · Ry(pitch) · Rx(roll). Pitch > 0 lifts the nose toward the viewer. */
export function attitude(yaw: number, pitch: number, roll: number): Mat3 {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  return [
    cy * cp, -cy * sp * sr - sy * cr, -cy * sp * cr + sy * sr,
    sy * cp, -sy * sp * sr + cy * cr, -sy * sp * cr - cy * sr,
    sp, cp * sr, cp * cr,
  ];
}

/** The same rotation seen from slightly below the screen's bottom edge (the three-quarter view). */
export function tilted(m: Mat3, tilt: number): Mat3 {
  const c = Math.cos(tilt), s = Math.sin(tilt);
  return [
    m[0], m[1], m[2],
    c * m[3] - s * m[6], c * m[4] - s * m[7], c * m[5] - s * m[8],
    s * m[3] + c * m[6], s * m[4] + c * m[7], s * m[5] + c * m[8],
  ];
}

export function apply(m: Mat3, v: Vec3): Vec3 {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

/* ------------------------------------------------------------------------------------------
 * The flight model.
 * ---------------------------------------------------------------------------------------- */

const SUBSTEP = 1 / 240;
const NOSE_OMEGA = 20;
const NOSE_ZETA = 0.8;

export interface Pose {
  yaw: number;
  pitch: number;
  roll: number;
  /** Height above the page, in px. */
  alt: number;
  /** 1 normally, less while the button is held down. */
  squash: number;
  /** 0 hidden … 1 shown. */
  vis: number;
}

export class FlightModel {
  /** The pointer: the true hotspot. */
  tx = 0;
  ty = 0;
  present = false;
  /** The nose, which chases the pointer. */
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  heading = REST_HEADING;
  headingVel = 0;
  readonly bank = spring();
  readonly pitch = spring();
  readonly alt = spring(3);
  /** Barrel rolls and loops, on top of the banking and pitching that flight produces. */
  readonly roll = spring();
  readonly loop = spring();
  readonly press = spring();
  readonly vis = spring();
  /** 0 flying … 1 landed on a button (drawn a little smaller, so it covers less of the label). */
  readonly land = spring();
  rollTarget = 0;
  loopTarget = 0;
  pressed = false;
  /** Over a button or link: the plane lands. */
  locked = false;
  /** Over a text field: the plane steps aside for the text cursor. */
  hidden = false;
  time = 0;
  lastMove = -1e9;
  shake = 0;
  bob = 0;
  private targets = { bank: 0, alt: 3, pitch: 0, press: 0, vis: 0, land: 0 };

  get speed(): number {
    return Math.hypot(this.vx, this.vy);
  }

  get idle(): number {
    return this.time - this.lastMove;
  }

  /** The pointer appeared: swoop in toward it from `from` (just outside the window). */
  enter(x: number, y: number, from: { x: number; y: number }): void {
    this.present = true;
    this.tx = x;
    this.ty = y;
    this.x = from.x;
    this.y = from.y;
    const dx = x - from.x, dy = y - from.y, d = Math.hypot(dx, dy) || 1;
    this.vx = (dx / d) * 900;
    this.vy = (dy / d) * 900;
    this.heading = Math.atan2(dy, dx);
    this.headingVel = 0;
    this.lastMove = this.time;
  }

  moveTo(x: number, y: number): void {
    this.tx = x;
    this.ty = y;
    this.lastMove = this.time;
  }

  leave(): void {
    this.present = false;
  }

  barrelRoll(direction = 1): void {
    this.rollTarget += TAU * Math.sign(direction || 1);
  }

  loopTheLoop(): void {
    this.loopTarget += TAU;
  }

  /** A disabled control was clicked: a quick "no" waggle. */
  refuse(): void {
    this.shake = 0.5;
  }

  step(dt: number): void {
    const total = clamp(dt, 0, 0.1);
    const n = Math.max(1, Math.ceil(total / SUBSTEP - 1e-9));
    const h = total / n;
    for (let i = 0; i < n; i++) this.substep(h);

    this.shake = Math.max(0, this.shake - total);
    // A gentle hover while it waits, which then fades so drawing can stop.
    const wantBob = this.present && !this.hidden && this.idle > 0.8 && this.idle < 4 ? 1 : 0;
    this.bob += (wantBob - this.bob) * Math.min(1, total * (wantBob ? 1.5 : 2.5));
    if (!wantBob && this.bob < 0.01) this.bob = 0;

    // Finished rolls and loops fold back to zero, which looks the same, so numbers stay small.
    if (this.rollTarget !== 0 && still(this.roll, this.rollTarget)) {
      this.roll.x = this.roll.v = this.rollTarget = 0;
    }
    if (this.loopTarget !== 0 && still(this.loop, this.loopTarget)) {
      this.loop.x = this.loop.v = this.loopTarget = 0;
    }
  }

  private substep(h: number): void {
    // The nose chases the pointer on a slightly under-damped spring.
    const w = NOSE_OMEGA, z = NOSE_ZETA;
    this.vx += (w * w * (this.tx - this.x) - 2 * z * w * this.vx) * h;
    this.vy += (w * w * (this.ty - this.y) - 2 * z * w * this.vy) * h;
    this.x += this.vx * h;
    this.y += this.vy * h;
    const speed = Math.hypot(this.vx, this.vy);
    const idle = this.time - this.lastMove;

    // Point where it's going; when it stops, swing round into the pointer pose with a wobble.
    let desired = this.heading, wh = 15, zh = 0.72;
    const resting = speed <= 70 && idle > REST_DELAY;
    if (speed > 70) desired = Math.atan2(this.vy, this.vx);
    else if (resting) {
      desired = REST_HEADING;
      wh = 8.5;
      zh = 0.42;
    }
    this.headingVel += (wh * wh * wrapAngle(desired - this.heading) - 2 * zh * wh * this.headingVel) * h;
    this.heading = wrapAngle(this.heading + this.headingVel * h);

    // Bank into turns: the wing on the inside of the turn dips away from the viewer.
    const t = this.targets;
    t.bank = clamp(-this.headingVel * 0.2 + (resting ? REST_BANK : 0), -1.15, 1.15);
    stepSpring(this.bank, t.bank, 11, 0.7, h);
    // Climb with speed; land on whatever you're pointing at.
    t.alt = this.locked ? 0.5 : 3 + Math.min(speed, 2400) * 0.028;
    stepSpring(this.alt, t.alt, 5.5, 0.85, h);
    t.press = this.pressed ? 1 : 0;
    stepSpring(this.press, t.press, this.pressed ? 38 : 15, this.pressed ? 1 : 0.3, h);
    // Nose up while climbing, down while descending, and a dip while the button is held.
    t.pitch = clamp(this.alt.v * 0.006, -0.5, 0.5) - this.press.x * 0.45 + (resting ? REST_PITCH : 0);
    stepSpring(this.pitch, t.pitch, 13, 0.5, h);
    stepSpring(this.roll, this.rollTarget, 10, 0.9, h);
    stepSpring(this.loop, this.loopTarget, 7.5, 0.9, h);
    t.vis = this.present && !this.hidden ? 1 : 0;
    stepSpring(this.vis, t.vis, 16, 1, h);
    t.land = this.locked ? 1 : 0;
    stepSpring(this.land, t.land, 12, 0.75, h);
    this.time += h;
  }

  /** True once nothing will move until the next input, so drawing can stop. */
  get asleep(): boolean {
    const t = this.targets;
    const calm =
      Math.abs(this.tx - this.x) < 0.05 && Math.abs(this.ty - this.y) < 0.05 &&
      Math.abs(this.vx) < 0.05 && Math.abs(this.vy) < 0.05 &&
      Math.abs(this.headingVel) < 1e-3 && this.shake === 0 &&
      still(this.bank, t.bank) && still(this.alt, t.alt) && still(this.pitch, t.pitch) &&
      still(this.press, t.press) && still(this.vis, t.vis) && still(this.land, t.land) &&
      still(this.roll, this.rollTarget) && still(this.loop, this.loopTarget);
    if (!calm) return false;
    if (!this.present || this.hidden) return true;
    return this.idle > 4 && this.bob === 0;
  }

  pose(): Pose {
    const b = this.bob, t = this.time;
    const waggle = this.shake > 0 ? Math.sin(this.shake * 50) * 0.38 * (this.shake / 0.5) : 0;
    return {
      yaw: this.heading + waggle,
      pitch: this.pitch.x + this.loop.x + Math.sin(t * 1.9) * 0.05 * b,
      roll: this.bank.x + this.roll.x + Math.sin(t * 1.3) * 0.08 * b,
      alt: Math.max(0, this.alt.x + (1 + Math.sin(t * 2.3)) * 1.8 * b),
      squash: (1 - this.press.x * 0.16) * (1 - this.land.x * 0.12),
      vis: clamp(this.vis.x, 0, 1),
    };
  }
}

/* ------------------------------------------------------------------------------------------
 * Projection: where the plane's points land on screen. The renderer's vertex shader does the
 * same sums, so trails and shadows line up with what is drawn.
 * ---------------------------------------------------------------------------------------- */

export interface PlaneFrame {
  /** The nose on screen (the pivot for every rotation). */
  x: number;
  y: number;
  alt: number;
  /** px per model unit, altitude and squash included. */
  scale: number;
  /** Rotation in the world (for shadows) and as viewed (for drawing). */
  world: Mat3;
  view: Mat3;
}

export function frameFromPose(x: number, y: number, p: Pose, size: number, tilt = VIEW_TILT): PlaneFrame {
  const world = attitude(p.yaw, p.pitch, p.roll);
  return {
    x,
    y,
    alt: p.alt,
    scale: size * p.squash * (1 + p.alt / ALT_SCALE),
    world,
    view: tilted(world, tilt),
  };
}

export function planeFrame(model: FlightModel, size: number, tilt = VIEW_TILT): PlaneFrame {
  return frameFromPose(model.x, model.y, model.pose(), size, tilt);
}

export interface ScreenPoint {
  x: number;
  y: number;
  z: number;
}

/** A point on the plane (model units) as drawn on screen. */
export function project(frame: PlaneFrame, p: Vec3): ScreenPoint {
  const n = PLANE.nose, s = frame.scale;
  const [X, Y, Z] = apply(frame.view, [(p[0] - n[0]) * s, (p[1] - n[1]) * s, (p[2] - n[2]) * s]);
  const k = FOCAL / Math.max(FOCAL - Z, 1);
  return { x: frame.x + X * k, y: frame.y + Y * k, z: Z + frame.alt };
}

/** Where each point of the plane casts its shadow on the page. */
export function shadowPoints(frame: PlaneFrame): { x: number; y: number }[] {
  const n = PLANE.nose, s = frame.scale;
  return PLANE_POINTS.map((key) => {
    const p = PLANE[key];
    const [X, Y, Z] = apply(frame.world, [(p[0] - n[0]) * s, (p[1] - n[1]) * s, (p[2] - n[2]) * s]);
    const h = Math.max(0, frame.alt + Z);
    return { x: frame.x + X + h * SHADOW_DIR.x, y: frame.y + Y + h * SHADOW_DIR.y };
  });
}

/** Convex hull (Andrew's monotone chain), counter-clockwise on screen. */
export function convexHull(points: { x: number; y: number }[]): { x: number; y: number }[] {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const turn = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: { x: number; y: number }[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && turn(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: { x: number; y: number }[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!;
    while (upper.length >= 2 && turn(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/* ------------------------------------------------------------------------------------------
 * Trails: the dashed flight path on the page and the streaks off the wingtips.
 * ---------------------------------------------------------------------------------------- */

export interface TrailPoint {
  x: number;
  y: number;
  /** Distance along the trail, so dashes stay put on the page instead of crawling. */
  s: number;
  t: number;
}

export class Trail {
  readonly points: TrailPoint[] = [];
  private length = 0;

  constructor(
    public life: number,
    readonly max = 120,
  ) {}

  add(x: number, y: number, t: number, minStep = 3): boolean {
    const last = this.points[this.points.length - 1];
    if (last) {
      const d = Math.hypot(x - last.x, y - last.y);
      if (d < minStep) return false;
      this.length += d;
    }
    this.points.push({ x, y, s: this.length, t });
    if (this.points.length > this.max) this.points.shift();
    return true;
  }

  prune(t: number): void {
    let drop = 0;
    while (drop < this.points.length && t - this.points[drop]!.t > this.life) drop++;
    if (drop) this.points.splice(0, drop);
  }

  clear(): void {
    this.points.length = 0;
  }

  get empty(): boolean {
    return this.points.length === 0;
  }
}

/** Floats per ribbon vertex: x, y, distance along, age (0–1), offset from the centre line, half width. */
export const RIBBON_STRIDE = 6;

/**
 * Writes a trail as a triangle strip into `out` at `offset` (in vertices) and returns how many
 * vertices it wrote. With `taper`, the ribbon narrows to nothing as it ages.
 */
export function writeRibbon(
  trail: Trail,
  now: number,
  width: number,
  taper: boolean,
  out: Float32Array,
  offset: number,
): number {
  const pts = trail.points;
  if (pts.length < 2) return 0;
  const capacity = Math.floor(out.length / RIBBON_STRIDE) - offset;
  let written = 0;
  for (let i = 0; i < pts.length && written + 2 <= capacity; i++) {
    const p = pts[i]!;
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(pts.length - 1, i + 1)]!;
    let tx = b.x - a.x, ty = b.y - a.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    const age = clamp((now - p.t) / trail.life, 0, 1);
    const hw = (width / 2) * (taper ? 1 - age : 1);
    const reach = hw + 1;
    for (const side of [-1, 1]) {
      const o = (offset + written) * RIBBON_STRIDE;
      out[o] = p.x - ty * reach * side;
      out[o + 1] = p.y + tx * reach * side;
      out[o + 2] = p.s;
      out[o + 3] = age;
      out[o + 4] = reach * side;
      out[o + 5] = hw;
      written++;
    }
  }
  return written;
}

/* ------------------------------------------------------------------------------------------
 * Confetti: scraps of paper that tumble in 3D, and ripples on the page.
 * ---------------------------------------------------------------------------------------- */

export type RGB = readonly [number, number, number];

export const PALETTES: Record<Tone, readonly RGB[]> = {
  // On ink: paper, highlighter and pilot blue.
  dark: [[1, 0.992, 0.973], [1, 0.831, 0.231], [1, 0.894, 0.498], [0.576, 0.659, 0.98], [0.231, 0.357, 0.949]],
  // On paper: the same family, with ink for contrast and no white.
  light: [[1, 0.831, 0.231], [0.949, 0.718, 0.02], [0.231, 0.357, 0.949], [0.145, 0.278, 0.922], [0.082, 0.102, 0.157]],
};

export interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Orientation quaternion. */
  q: [number, number, number, number];
  /** Spin axis (unit) and rate (rad/s). */
  axis: Vec3;
  spin: number;
  w: number;
  h: number;
  color: RGB;
  age: number;
  life: number;
  phase: number;
}

/** Floats per confetti instance: position (3), quaternion (4), width, height, alpha, colour (3). */
export const CONFETTI_STRIDE = 13;

export class Confetti {
  readonly particles: Particle[] = [];

  constructor(readonly max = 240) {}

  burst(x: number, y: number, count: number, power: number, palette: readonly RGB[], rand: () => number = Math.random): void {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= this.max) this.particles.shift();
      const ang = rand() * TAU;
      const speed = (180 + rand() * 360) * power;
      const shape = rand();
      // Mostly scraps, some squares, a few long highlighter strokes.
      const [w, h]: [number, number] = shape < 0.6 ? [8, 5] : shape < 0.85 ? [6, 6] : [12, 3.2];
      const sizeK = 0.8 + rand() * 0.45;
      const axis = normalize([rand() - 0.5, rand() - 0.5, rand() - 0.5]);
      const half = rand() * Math.PI;
      const sh = Math.sin(half);
      this.particles.push({
        x,
        y,
        z: 0,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed - (90 + rand() * 220) * power,
        vz: (160 + rand() * 300) * power,
        q: [axis[0] * sh, axis[1] * sh, axis[2] * sh, Math.cos(half)],
        axis: normalize([rand() - 0.5, rand() - 0.5, rand() - 0.5]),
        spin: 6 + rand() * 12,
        w: w * sizeK,
        h: h * sizeK,
        color: palette[Math.floor(rand() * palette.length) % palette.length] ?? [1, 1, 1],
        age: 0,
        life: 0.95 + rand() * 0.6,
        phase: rand() * TAU,
      });
    }
  }

  step(dt: number): void {
    const drag = Math.exp(-2.3 * dt);
    const zdrag = Math.exp(-2.8 * dt);
    let keep = 0;
    for (const p of this.particles) {
      p.age += dt;
      if (p.age >= p.life) continue;
      // Paper falls with a flutter.
      p.vx = p.vx * drag + Math.sin(p.age * 9 + p.phase) * 160 * dt;
      p.vy = p.vy * drag + 880 * dt;
      p.vz = p.vz * zdrag - 560 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z = Math.max(-50, p.z + p.vz * dt);
      // Spin about a fixed axis: q ← q ⊗ exp(axis · spin · dt / 2).
      const half = (p.spin * dt) / 2, s = Math.sin(half), c = Math.cos(half);
      const [ax, ay, az] = p.axis;
      const [qx, qy, qz, qw] = p.q;
      const bx = ax * s, by = ay * s, bz = az * s;
      const nx = qw * bx + qx * c + qy * bz - qz * by;
      const ny = qw * by - qx * bz + qy * c + qz * bx;
      const nz = qw * bz + qx * by - qy * bx + qz * c;
      const nw = qw * c - qx * bx - qy * by - qz * bz;
      const m = Math.hypot(nx, ny, nz, nw) || 1;
      p.q = [nx / m, ny / m, nz / m, nw / m];
      p.spin *= Math.exp(-0.6 * dt);
      this.particles[keep++] = p;
    }
    this.particles.length = keep;
  }

  /** Writes live particles for the renderer and returns how many it wrote. */
  write(out: Float32Array): number {
    let n = 0;
    for (const p of this.particles) {
      if ((n + 1) * CONFETTI_STRIDE > out.length) break;
      const o = n * CONFETTI_STRIDE;
      const fade = p.age < p.life * 0.55 ? 1 : 1 - (p.age - p.life * 0.55) / (p.life * 0.45);
      out[o] = p.x;
      out[o + 1] = p.y;
      out[o + 2] = p.z;
      out[o + 3] = p.q[0];
      out[o + 4] = p.q[1];
      out[o + 5] = p.q[2];
      out[o + 6] = p.q[3];
      out[o + 7] = p.w;
      out[o + 8] = p.h;
      out[o + 9] = clamp(fade, 0, 1);
      out[o + 10] = p.color[0];
      out[o + 11] = p.color[1];
      out[o + 12] = p.color[2];
      n++;
    }
    return n;
  }

  get alive(): boolean {
    return this.particles.length > 0;
  }
}

export interface Ripple {
  x: number;
  y: number;
  age: number;
  life: number;
  radius: number;
  width: number;
  color: RGB;
  alpha: number;
}

/** Ripple radius and opacity at a moment in its life. */
export function rippleShape(r: Ripple): { radius: number; alpha: number; width: number } {
  const t = clamp(r.age / r.life, 0, 1);
  const ease = 1 - Math.pow(1 - t, 3);
  return { radius: 3 + r.radius * ease, alpha: r.alpha * Math.pow(1 - t, 2), width: r.width * (1 - 0.6 * t) };
}

/** Just outside the window edge nearest to (x, y): where the plane flies in from. */
export function entryPoint(x: number, y: number, width: number, height: number): { x: number; y: number } {
  const edges = [
    { d: x, p: { x: -70, y: y + 70 } },
    { d: width - x, p: { x: width + 70, y: y + 70 } },
    { d: y, p: { x: x - 90, y: -70 } },
    { d: height - y, p: { x: x - 90, y: height + 70 } },
  ];
  edges.sort((a, b) => a.d - b.d);
  return edges[0]!.p;
}
