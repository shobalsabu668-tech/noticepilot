import { describe, expect, it } from "vitest";
import {
  Confetti,
  FlightModel,
  PALETTES,
  PLANE,
  PLANE_STRIDE,
  REST_HEADING,
  RIBBON_STRIDE,
  Trail,
  apply,
  attitude,
  buildPlaneMesh,
  convexHull,
  entryPoint,
  frameFromPose,
  project,
  shadowPoints,
  wrapAngle,
  writeRibbon,
  type Pose,
} from "@/components/cursor/flight";

const DT = 1 / 60;

/** Runs the model for `seconds`, calling `each` before every frame. */
function fly(m: FlightModel, seconds: number, each?: () => void) {
  for (let t = 0; t < seconds; t += DT) {
    each?.();
    m.step(DT);
  }
}

function settled(x = 400, y = 300): FlightModel {
  const m = new FlightModel();
  m.enter(x, y, { x: -70, y: y + 70 });
  fly(m, 2.5);
  return m;
}

/** A deterministic random source, so confetti tests always see the same burst. */
function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("flight model", () => {
  it("brings the nose to the pointer and settles into the pointer pose", () => {
    const m = settled(400, 300);
    expect(Math.hypot(m.x - 400, m.y - 300)).toBeLessThan(0.5);
    expect(Math.abs(wrapAngle(m.heading - REST_HEADING))).toBeLessThan(0.02);
  });

  it("keeps real time on a slow machine (10 frames a second)", () => {
    const run = (dt: number) => {
      const m = settled(100, 300);
      m.moveTo(700, 300);
      for (let t = 0; t < 0.3 - 1e-9; t += dt) m.step(dt);
      return m.x;
    };
    const smooth = run(1 / 60), choppy = run(0.1);
    expect(smooth).toBeGreaterThan(500);
    expect(Math.abs(choppy - smooth)).toBeLessThan(20);
  });

  it("points where it flies", () => {
    const m = settled(100, 300);
    let x = 100;
    fly(m, 0.6, () => {
      x += 12; // 720 px/s to the right
      m.moveTo(x, 300);
    });
    expect(Math.abs(wrapAngle(m.heading))).toBeLessThan(0.1);
  });

  it("banks into turns, dipping the inside wing away from the viewer", () => {
    const m = settled(550, 300);
    let a = 0;
    fly(m, 1.2, () => {
      a += 0.06; // a circle around (400, 300), clockwise on screen
      m.moveTo(400 + 150 * Math.cos(a), 300 + 150 * Math.sin(a));
    });
    const p = m.pose();
    const R = attitude(p.yaw, p.pitch, p.roll);
    const tip = (key: "tipL" | "tipR") => {
      const n = PLANE.nose, t = PLANE[key];
      const [x, y, z] = apply(R, [(t[0] - n[0]) * 44, (t[1] - n[1]) * 44, (t[2] - n[2]) * 44]);
      return { x: m.x + x, y: m.y + y, z };
    };
    const [inner, outer] = [tip("tipL"), tip("tipR")].sort(
      (u, v) => Math.hypot(u.x - 400, u.y - 300) - Math.hypot(v.x - 400, v.y - 300),
    );
    expect(Math.abs(m.bank.x)).toBeGreaterThan(0.15);
    expect(inner!.z).toBeLessThan(outer!.z);
  });

  it("climbs when flying fast and lands on whatever it points at", () => {
    const m = settled(100, 300);
    const cruising = m.alt.x;
    let x = 100;
    fly(m, 0.5, () => {
      x += 25; // 1500 px/s
      m.moveTo(x, 300);
    });
    expect(m.alt.x).toBeGreaterThan(cruising + 15);
    m.locked = true;
    fly(m, 2);
    expect(m.alt.x).toBeLessThan(1);
    expect(m.pose().squash).toBeLessThan(0.95);
  });

  it("spins a full barrel roll on a click and comes back level", () => {
    const m = settled();
    m.barrelRoll();
    fly(m, 0.25);
    expect(m.roll.x).toBeGreaterThan(1);
    fly(m, 2.5);
    expect(m.roll.x).toBe(0);
    expect(m.rollTarget).toBe(0);
  });

  it("loops the loop to celebrate", () => {
    const m = settled();
    m.loopTheLoop();
    fly(m, 0.3);
    expect(m.loop.x).toBeGreaterThan(1);
    fly(m, 3);
    expect(m.loop.x).toBe(0);
  });

  it("waggles 'no' at a disabled control, then stops", () => {
    const m = settled();
    m.refuse();
    fly(m, 0.05);
    expect(Math.abs(wrapAngle(m.pose().yaw - m.heading))).toBeGreaterThan(0.01);
    fly(m, 0.6);
    expect(m.shake).toBe(0);
    expect(m.pose().yaw).toBe(m.heading);
  });

  it("dips its nose while the button is held", () => {
    const m = settled();
    const resting = m.pitch.x;
    m.pressed = true;
    fly(m, 0.2);
    expect(m.pitch.x).toBeLessThan(resting - 0.2);
    expect(m.pose().squash).toBeLessThan(0.9);
    m.pressed = false;
    fly(m, 1.5);
    expect(m.pitch.x).toBeCloseTo(resting, 1);
  });

  it("sleeps a few seconds after the pointer stops, and wakes on the next move", () => {
    const m = settled();
    expect(m.asleep).toBe(false); // still bobbing gently
    fly(m, 4.5);
    expect(m.asleep).toBe(true);
    m.moveTo(500, 320);
    m.step(DT);
    expect(m.asleep).toBe(false);
  });

  it("fades out over text fields and when the pointer leaves", () => {
    const m = settled();
    m.hidden = true;
    fly(m, 0.6);
    expect(m.pose().vis).toBeLessThan(0.01);
    fly(m, 1);
    expect(m.asleep).toBe(true);
    m.hidden = false;
    fly(m, 0.6);
    expect(m.pose().vis).toBeGreaterThan(0.99);
    m.leave();
    fly(m, 0.6);
    expect(m.pose().vis).toBeLessThan(0.01);
  });
});

describe("projection", () => {
  const poses: Pose[] = [
    { yaw: 0, pitch: 0, roll: 0, alt: 0, squash: 1, vis: 1 },
    { yaw: REST_HEADING, pitch: -0.25, roll: -1.05, alt: 4, squash: 1, vis: 1 },
    { yaw: 2.5, pitch: 1.2, roll: 3, alt: 60, squash: 0.8, vis: 1 },
  ];

  it("keeps the nose exactly on the hotspot in any attitude", () => {
    for (const pose of poses) {
      const nose = project(frameFromPose(300, 200, pose, 44), PLANE.nose);
      expect(nose.x).toBeCloseTo(300, 6);
      expect(nose.y).toBeCloseTo(200, 6);
    }
  });

  it("draws a higher plane bigger, with its shadow further down and to the right", () => {
    const level: Pose = { yaw: 0, pitch: 0, roll: 0, alt: 0, squash: 1, vis: 1 };
    const low = frameFromPose(300, 200, level, 44);
    const high = frameFromPose(300, 200, { ...level, alt: 60 }, 44);
    expect(high.scale).toBeGreaterThan(low.scale * 1.2);
    const centre = (pts: { x: number; y: number }[]) => ({
      x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
      y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
    });
    /** How far the shadow falls from the plane drawn above it. */
    const drop = (frame: typeof low) => {
      const plane = centre(Object.values(PLANE).map((p) => project(frame, p)));
      const shadow = centre(shadowPoints(frame));
      return { x: shadow.x - plane.x, y: shadow.y - plane.y };
    };
    const near = drop(low), far = drop(high);
    expect(far.x).toBeGreaterThan(near.x + 15);
    expect(far.y).toBeGreaterThan(near.y + 25);
    expect(far.x).toBeGreaterThan(0);
    expect(far.y).toBeGreaterThan(0);
  });

  it("wraps the shadow in a convex outline", () => {
    const hull = convexHull([
      { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 5, y: 5 }, { x: 4, y: 6 },
    ]);
    expect(hull).toHaveLength(4);
    expect(hull).not.toContainEqual({ x: 5, y: 5 });
  });

  it("builds five lit, double-sided triangles folded from one sheet", () => {
    const mesh = buildPlaneMesh();
    expect(mesh.length).toBe(15 * PLANE_STRIDE);
    for (let v = 0; v < 15; v++) {
      const o = v * PLANE_STRIDE;
      const n = [mesh[o + 3]!, mesh[o + 4]!, mesh[o + 5]!];
      expect(Math.hypot(n[0]!, n[1]!, n[2]!)).toBeCloseTo(1, 5);
      expect(n[2]!).toBeGreaterThanOrEqual(-1e-6);
    }
  });

  it("swoops in from just outside the nearest edge", () => {
    expect(entryPoint(20, 400, 1280, 800).x).toBeLessThan(0);
    expect(entryPoint(1260, 400, 1280, 800).x).toBeGreaterThan(1280);
    expect(entryPoint(640, 10, 1280, 800).y).toBeLessThan(0);
    expect(entryPoint(640, 790, 1280, 800).y).toBeGreaterThan(800);
  });
});

describe("trails and confetti", () => {
  it("lays a dashed path that remembers distance travelled and forgets old points", () => {
    const trail = new Trail(0.5);
    expect(trail.add(0, 0, 0)).toBe(true);
    expect(trail.add(2, 0, 0.01)).toBe(false); // too close to the last point
    trail.add(10, 0, 0.2);
    trail.add(20, 0, 0.4);
    expect(trail.points.map((p) => p.s)).toEqual([0, 10, 20]);
    trail.prune(0.65);
    expect(trail.points.map((p) => p.x)).toEqual([10, 20]);
    const out = new Float32Array(64 * RIBBON_STRIDE);
    const n = writeRibbon(trail, 0.65, 2, false, out, 0);
    expect(n).toBe(4);
    expect(Math.abs(out[4]!)).toBeCloseTo(2, 5); // half width plus a pixel for anti-aliasing
    expect(out[3]!).toBeGreaterThan(0.8); // the oldest point is nearly faded
    trail.prune(2);
    expect(trail.empty).toBe(true);
  });

  it("bursts confetti that flies up, falls with gravity and clears away", () => {
    const confetti = new Confetti(64);
    confetti.burst(200, 200, 30, 1, PALETTES.dark, seeded(7));
    expect(confetti.particles).toHaveLength(30);
    for (let i = 0; i < 6; i++) confetti.step(DT);
    const early = confetti.particles.reduce((s, p) => s + p.vy, 0) / confetti.particles.length;
    for (let i = 0; i < 30; i++) confetti.step(DT);
    const later = confetti.particles.reduce((s, p) => s + p.vy, 0) / confetti.particles.length;
    expect(later).toBeGreaterThan(early);
    const out = new Float32Array(64 * 13);
    const count = confetti.write(out);
    expect(count).toBe(confetti.particles.length);
    for (let i = 0; i < 3; i++) confetti.step(1);
    expect(confetti.alive).toBe(false);
  });

  it("never holds more confetti than its pool", () => {
    const confetti = new Confetti(40);
    for (let i = 0; i < 5; i++) confetti.burst(0, 0, 20, 1, PALETTES.light, seeded(i));
    expect(confetti.particles).toHaveLength(40);
  });
});
