/**
 * Draws the paper-plane cursor with WebGL2 and no libraries, like the landing page's paper
 * scene. The plane's folds are lit and the notice it was folded from shows on its wings. Its
 * shadow, flight path, ripples and confetti share one transparent canvas over the page.
 */
import {
  CONFETTI_STRIDE,
  FOCAL,
  LIGHT,
  PLANE,
  PLANE_STRIDE,
  RIBBON_STRIDE,
  buildPlaneMesh,
  type Mat3,
  type PlaneFrame,
  type RGB,
} from "./flight";

export interface RibbonDraw {
  first: number;
  count: number;
  color: RGB;
  alpha: number;
  /** Dash and gap lengths in px; [0, 0] for a solid line. */
  dash: readonly [number, number];
}

export interface FrameInput {
  /** Canvas size in CSS px. */
  width: number;
  height: number;
  plane: { frame: PlaneFrame; alpha: number; edge: RGB; edgeAlpha: number; glow: number } | null;
  shadow: { points: { x: number; y: number }[]; soft: number; alpha: number } | null;
  ribbons: { data: Float32Array; vertices: number; draws: RibbonDraw[] };
  confetti: { data: Float32Array; count: number };
  rings: { x: number; y: number; radius: number; width: number; alpha: number; color: RGB }[];
}

/** Most ribbon vertices and confetti pieces one frame can hold. */
export const MAX_RIBBON_VERTICES = 1600;
export const MAX_CONFETTI = 240;

const HEADER = `#version 300 es
precision highp float;
`;

/** Shared: CSS px to clip space, and depth with "nearer the viewer" in front. */
const TO_CLIP = `
uniform vec2 u_view;
vec4 toClip(vec2 p, float z) {
  return vec4(p.x / u_view.x * 2.0 - 1.0, 1.0 - p.y / u_view.y * 2.0, clamp(-z / 4000.0, -1.0, 1.0), 1.0);
}
`;

const PLANE_VS = `${HEADER}${TO_CLIP}
layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec3 a_nrm;
layout(location = 2) in vec2 a_uv;
layout(location = 3) in vec3 a_bary;
layout(location = 4) in vec3 a_edges;
uniform vec2 u_anchor;
uniform vec3 u_nose;
uniform mat3 u_m;
uniform float u_scale;
uniform float u_alt;
uniform float u_focal;
out vec3 v_nrm;
out vec2 v_uv;
out vec3 v_bary;
out vec3 v_edges;
void main() {
  vec3 p = u_m * ((a_pos - u_nose) * u_scale);
  float k = u_focal / max(u_focal - p.z, 1.0);
  v_nrm = u_m * a_nrm;
  v_uv = a_uv;
  v_bary = a_bary;
  v_edges = a_edges;
  gl_Position = toClip(u_anchor + p.xy * k, p.z + u_alt);
}`;

const PLANE_FS = `${HEADER}
in vec3 v_nrm;
in vec2 v_uv;
in vec3 v_bary;
in vec3 v_edges;
uniform vec3 u_light;
uniform float u_alpha;
uniform vec3 u_edge;
uniform float u_edgeAlpha;
uniform float u_glow;
out vec4 o;

float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }

void main() {
  vec3 n = normalize(v_nrm);
  bool top = n.z >= 0.0;
  if (!top) n = -n;
  float diff = max(dot(n, u_light), 0.0);
  vec3 base = top ? vec3(1.0, 0.992, 0.973) : vec3(0.93, 0.905, 0.85);
  vec3 col = base * (0.6 + 0.46 * diff);
  vec3 h = normalize(u_light + vec3(0.0, 0.0, 1.0));
  col += vec3(0.22) * pow(max(dot(n, h), 0.0), 36.0);

  if (top) {
    // The notice it was folded from: rows of text, one of them highlighted.
    float row = v_uv.y * 7.0 + 0.5;
    float ri = floor(row);
    float f = fract(row);
    float start = -0.62 + 0.25 * hash(ri + 3.0);
    float len = 0.3 + 0.55 * hash(ri + 11.0);
    float inRow = step(start, v_uv.x) * step(v_uv.x, start + len);
    // Gaps between words.
    float word = step(0.24, fract(v_uv.x * 7.0 + hash(ri + 5.0) * 3.0));
    float ink = smoothstep(0.36, 0.44, f) * (1.0 - smoothstep(0.56, 0.64, f)) * inRow * word;
    col = mix(col, col * vec3(0.7, 0.72, 0.79), ink * 0.45);
    float marked = 1.0 - step(0.5, abs(ri - 1.0));
    float band = smoothstep(0.18, 0.26, f) * (1.0 - smoothstep(0.74, 0.82, f)) * inRow * marked;
    col = mix(col, col * vec3(1.0, 0.85, 0.28), band * 0.9);
  }

  // Outer edges get a full hairline and folds a fainter one, constant in width at any size.
  vec3 w = fwidth(v_bary);
  vec3 near = 1.0 - smoothstep(vec3(0.0), w * 1.35, v_bary);
  float edge = max(max(near.x * v_edges.x, near.y * v_edges.y), near.z * v_edges.z);
  vec3 edgeCol = mix(u_edge, vec3(0.95, 0.72, 0.02), u_glow);
  col = mix(col, edgeCol, edge * mix(u_edgeAlpha, 0.95, u_glow));
  o = vec4(col * u_alpha, u_alpha);
}`;

const RIBBON_VS = `${HEADER}${TO_CLIP}
layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec4 a_attr;
out vec4 v_attr;
void main() {
  v_attr = a_attr;
  gl_Position = toClip(a_pos, 0.0);
}`;

const RIBBON_FS = `${HEADER}
in vec4 v_attr;
uniform vec3 u_color;
uniform float u_alpha;
uniform vec2 u_dash;
out vec4 o;
void main() {
  float age = clamp(v_attr.y, 0.0, 1.0);
  float cover = clamp(v_attr.w + 0.5 - abs(v_attr.z), 0.0, 1.0);
  float a = cover * pow(1.0 - age, 1.5) * u_alpha;
  if (u_dash.x > 0.0) {
    float m = mod(v_attr.x, u_dash.x + u_dash.y);
    a *= clamp(min(m, u_dash.x - m) + 0.5, 0.0, 1.0);
  }
  o = vec4(u_color * a, a);
}`;

const QUAD_VS = `${HEADER}${TO_CLIP}
layout(location = 0) in vec2 a_corner;
uniform vec4 u_rect;
out vec2 v_p;
void main() {
  v_p = u_rect.xy + a_corner * u_rect.zw;
  gl_Position = toClip(v_p, 0.0);
}`;

const QUAD_FS = `${HEADER}
in vec2 v_p;
uniform int u_mode;
uniform vec2 u_poly[8];
uniform int u_count;
uniform float u_soft;
uniform vec4 u_color;
uniform vec3 u_ring;
uniform float u_width;
out vec4 o;

// Signed distance to a polygon (after Inigo Quilez).
float sdPoly(vec2 p) {
  float d = 1e9;
  float s = 1.0;
  for (int i = 0; i < 8; i++) {
    if (i >= u_count) break;
    int j = i == 0 ? u_count - 1 : i - 1;
    vec2 a = u_poly[i];
    vec2 b = u_poly[j];
    vec2 e = b - a;
    vec2 w = p - a;
    vec2 q = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-6), 0.0, 1.0);
    d = min(d, dot(q, q));
    bvec3 c = bvec3(p.y >= a.y, p.y < b.y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s = -s;
  }
  return s * sqrt(d);
}

void main() {
  float a;
  if (u_mode == 0) {
    a = 1.0 - smoothstep(-u_soft, u_soft, sdPoly(v_p));
  } else {
    float d = abs(length(v_p - u_ring.xy) - u_ring.z);
    a = clamp(u_width * 0.5 + 0.5 - d, 0.0, 1.0);
  }
  a *= u_color.a;
  o = vec4(u_color.rgb * a, a);
}`;

const CONFETTI_VS = `${HEADER}${TO_CLIP}
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec3 i_pos;
layout(location = 2) in vec4 i_quat;
layout(location = 3) in vec3 i_size;
layout(location = 4) in vec3 i_color;
uniform float u_focal;
out vec3 v_nrm;
out vec3 v_col;
out float v_a;
vec3 qrot(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vec3 p = qrot(i_quat, vec3(a_corner * i_size.xy, 0.0));
  float z = i_pos.z + p.z;
  float k = u_focal / max(u_focal - z, 1.0);
  v_nrm = qrot(i_quat, vec3(0.0, 0.0, 1.0));
  v_col = i_color;
  v_a = i_size.z;
  gl_Position = toClip(i_pos.xy + p.xy * k, z);
}`;

const CONFETTI_FS = `${HEADER}
in vec3 v_nrm;
in vec3 v_col;
in float v_a;
uniform vec3 u_light;
out vec4 o;
void main() {
  vec3 n = normalize(v_nrm);
  bool front = n.z >= 0.0;
  if (!front) n = -n;
  float diff = max(dot(n, u_light), 0.0);
  float glint = pow(max(dot(n, normalize(u_light + vec3(0.0, 0.0, 1.0))), 0.0), 28.0);
  vec3 col = v_col * (front ? 1.0 : 0.8) * (0.55 + 0.5 * diff) + vec3(glint * 0.45);
  o = vec4(col * v_a, v_a);
}`;

type Uniforms = Record<string, WebGLUniformLocation | null>;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error("shader");
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`Cursor shader failed: ${log}`);
  }
  return sh;
}

function program(gl: WebGL2RenderingContext, vs: string, fs: string, names: string[]): { prog: WebGLProgram; u: Uniforms } {
  const prog = gl.createProgram();
  if (!prog) throw new Error("program");
  const v = compile(gl, gl.VERTEX_SHADER, vs);
  const f = compile(gl, gl.FRAGMENT_SHADER, fs);
  gl.attachShader(prog, v);
  gl.attachShader(prog, f);
  gl.linkProgram(prog);
  gl.deleteShader(v);
  gl.deleteShader(f);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(`Cursor program failed: ${gl.getProgramInfoLog(prog)}`);
  }
  const u: Uniforms = {};
  for (const name of names) u[name] = gl.getUniformLocation(prog, name);
  return { prog, u };
}

/** Row-major (as flight.ts builds it) to the column-major order GLSL expects. */
function columnMajor(m: Mat3, out: Float32Array): Float32Array {
  out.set([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
  return out;
}

export class PilotRenderer {
  private gl: WebGL2RenderingContext;
  private plane: { prog: WebGLProgram; u: Uniforms; vao: WebGLVertexArrayObject; count: number };
  private ribbon: { prog: WebGLProgram; u: Uniforms; vao: WebGLVertexArrayObject; buf: WebGLBuffer };
  private quad: { prog: WebGLProgram; u: Uniforms; vao: WebGLVertexArrayObject };
  private confetti: { prog: WebGLProgram; u: Uniforms; vao: WebGLVertexArrayObject; buf: WebGLBuffer };
  private buffers: WebGLBuffer[] = [];
  private poly = new Float32Array(16);
  private mat = new Float32Array(9);
  private width = 1;
  private height = 1;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: true,
      depth: true,
      stencil: false,
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error("WebGL2 unavailable");
    this.gl = gl;

    // The plane.
    {
      const { prog, u } = program(gl, PLANE_VS, PLANE_FS, [
        "u_view", "u_anchor", "u_nose", "u_m", "u_scale", "u_alt", "u_focal",
        "u_light", "u_alpha", "u_edge", "u_edgeAlpha", "u_glow",
      ]);
      const mesh = buildPlaneMesh();
      const vao = this.vao();
      this.buffer(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW);
      const stride = PLANE_STRIDE * 4;
      this.attrib(0, 3, stride, 0);
      this.attrib(1, 3, stride, 12);
      this.attrib(2, 2, stride, 24);
      this.attrib(3, 3, stride, 32);
      this.attrib(4, 3, stride, 44);
      gl.bindVertexArray(null);
      this.plane = { prog, u, vao, count: mesh.length / PLANE_STRIDE };
    }

    // Ribbons: the flight path and wingtip streaks.
    {
      const { prog, u } = program(gl, RIBBON_VS, RIBBON_FS, ["u_view", "u_color", "u_alpha", "u_dash"]);
      const vao = this.vao();
      const buf = this.buffer(gl.ARRAY_BUFFER, new Float32Array(MAX_RIBBON_VERTICES * RIBBON_STRIDE), gl.DYNAMIC_DRAW);
      const stride = RIBBON_STRIDE * 4;
      this.attrib(0, 2, stride, 0);
      this.attrib(1, 4, stride, 8);
      gl.bindVertexArray(null);
      this.ribbon = { prog, u, vao, buf };
    }

    // Quads: the soft shadow and the ripples.
    {
      const { prog, u } = program(gl, QUAD_VS, QUAD_FS, [
        "u_view", "u_rect", "u_mode", "u_poly", "u_count", "u_soft", "u_color", "u_ring", "u_width",
      ]);
      const vao = this.vao();
      this.buffer(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      this.attrib(0, 2, 8, 0);
      gl.bindVertexArray(null);
      this.quad = { prog, u, vao };
    }

    // Confetti: one instanced card per scrap of paper.
    {
      const { prog, u } = program(gl, CONFETTI_VS, CONFETTI_FS, ["u_view", "u_focal", "u_light"]);
      const vao = this.vao();
      this.buffer(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW);
      this.attrib(0, 2, 8, 0);
      const buf = this.buffer(gl.ARRAY_BUFFER, new Float32Array(MAX_CONFETTI * CONFETTI_STRIDE), gl.DYNAMIC_DRAW);
      const stride = CONFETTI_STRIDE * 4;
      this.attrib(1, 3, stride, 0, 1);
      this.attrib(2, 4, stride, 12, 1);
      this.attrib(3, 3, stride, 28, 1);
      this.attrib(4, 3, stride, 40, 1);
      gl.bindVertexArray(null);
      this.confetti = { prog, u, vao, buf };
    }

    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
  }

  private vao(): WebGLVertexArrayObject {
    const vao = this.gl.createVertexArray();
    if (!vao) throw new Error("vao");
    this.gl.bindVertexArray(vao);
    return vao;
  }

  private buffer(target: number, data: Float32Array, usage: number): WebGLBuffer {
    const gl = this.gl;
    const b = gl.createBuffer();
    if (!b) throw new Error("buffer");
    gl.bindBuffer(target, b);
    gl.bufferData(target, data, usage);
    this.buffers.push(b);
    return b;
  }

  private attrib(index: number, size: number, stride: number, offset: number, divisor = 0): void {
    const gl = this.gl;
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index, size, gl.FLOAT, false, stride, offset);
    if (divisor) gl.vertexAttribDivisor(index, divisor);
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    const canvas = this.gl.canvas as HTMLCanvasElement;
    this.width = Math.max(1, cssWidth);
    this.height = Math.max(1, cssHeight);
    canvas.width = Math.max(1, Math.round(this.width * dpr));
    canvas.height = Math.max(1, Math.round(this.height * dpr));
    canvas.style.width = `${this.width}px`;
    canvas.style.height = `${this.height}px`;
  }

  get lost(): boolean {
    return this.gl.isContextLost();
  }

  render(f: FrameInput): void {
    const gl = this.gl;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);
    const view: [number, number] = [this.width, this.height];

    // On the page: the plane's shadow and the ripples.
    if ((f.shadow && f.shadow.points.length >= 3 && f.shadow.alpha > 0.002) || f.rings.length) {
      const { prog, u, vao } = this.quad;
      gl.useProgram(prog);
      gl.bindVertexArray(vao);
      gl.uniform2f(u.u_view ?? null, ...view);
      const s = f.shadow;
      if (s && s.points.length >= 3 && s.alpha > 0.002) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        this.poly.fill(0);
        s.points.slice(0, 8).forEach((p, i) => {
          this.poly[i * 2] = p.x;
          this.poly[i * 2 + 1] = p.y;
          x0 = Math.min(x0, p.x);
          y0 = Math.min(y0, p.y);
          x1 = Math.max(x1, p.x);
          y1 = Math.max(y1, p.y);
        });
        const pad = s.soft * 2 + 2;
        gl.uniform1i(u.u_mode ?? null, 0);
        gl.uniform2fv(u.u_poly ?? null, this.poly);
        gl.uniform1i(u.u_count ?? null, Math.min(8, s.points.length));
        gl.uniform1f(u.u_soft ?? null, s.soft);
        gl.uniform4f(u.u_color ?? null, 0.02, 0.03, 0.06, s.alpha);
        gl.uniform4f(u.u_rect ?? null, x0 - pad, y0 - pad, x1 - x0 + pad * 2, y1 - y0 + pad * 2);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.uniform1i(u.u_mode ?? null, 1);
      for (const r of f.rings) {
        if (r.alpha <= 0.002) continue;
        const reach = r.radius + r.width + 2;
        gl.uniform3f(u.u_ring ?? null, r.x, r.y, r.radius);
        gl.uniform1f(u.u_width ?? null, r.width);
        gl.uniform4f(u.u_color ?? null, r.color[0], r.color[1], r.color[2], r.alpha);
        gl.uniform4f(u.u_rect ?? null, r.x - reach, r.y - reach, reach * 2, reach * 2);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }

    // The flight path and wingtip streaks.
    if (f.ribbons.vertices > 0 && f.ribbons.draws.length) {
      const { prog, u, vao, buf } = this.ribbon;
      gl.useProgram(prog);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, f.ribbons.data, 0, f.ribbons.vertices * RIBBON_STRIDE);
      gl.uniform2f(u.u_view ?? null, ...view);
      for (const d of f.ribbons.draws) {
        if (d.count < 4 || d.alpha <= 0.002) continue;
        gl.uniform3f(u.u_color ?? null, d.color[0], d.color[1], d.color[2]);
        gl.uniform1f(u.u_alpha ?? null, d.alpha);
        gl.uniform2f(u.u_dash ?? null, d.dash[0], d.dash[1]);
        gl.drawArrays(gl.TRIANGLE_STRIP, d.first, d.count);
      }
    }

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);

    // The plane.
    if (f.plane && f.plane.alpha > 0.002) {
      const { prog, u, vao, count } = this.plane;
      const p = f.plane;
      gl.useProgram(prog);
      gl.bindVertexArray(vao);
      gl.uniform2f(u.u_view ?? null, ...view);
      gl.uniform2f(u.u_anchor ?? null, p.frame.x, p.frame.y);
      gl.uniform3f(u.u_nose ?? null, PLANE.nose[0], PLANE.nose[1], PLANE.nose[2]);
      gl.uniformMatrix3fv(u.u_m ?? null, false, columnMajor(p.frame.view, this.mat));
      gl.uniform1f(u.u_scale ?? null, p.frame.scale);
      gl.uniform1f(u.u_alt ?? null, p.frame.alt);
      gl.uniform1f(u.u_focal ?? null, FOCAL);
      gl.uniform3f(u.u_light ?? null, LIGHT[0], LIGHT[1], LIGHT[2]);
      gl.uniform1f(u.u_alpha ?? null, p.alpha);
      gl.uniform3f(u.u_edge ?? null, p.edge[0], p.edge[1], p.edge[2]);
      gl.uniform1f(u.u_edgeAlpha ?? null, p.edgeAlpha);
      gl.uniform1f(u.u_glow ?? null, p.glow);
      gl.drawArrays(gl.TRIANGLES, 0, count);
    }

    // Confetti, depth-tested against the plane but not against each other.
    if (f.confetti.count > 0) {
      const { prog, u, vao, buf } = this.confetti;
      gl.depthMask(false);
      gl.useProgram(prog);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, f.confetti.data, 0, f.confetti.count * CONFETTI_STRIDE);
      gl.uniform2f(u.u_view ?? null, ...view);
      gl.uniform1f(u.u_focal ?? null, 600);
      gl.uniform3f(u.u_light ?? null, LIGHT[0], LIGHT[1], LIGHT[2]);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, f.confetti.count);
      gl.depthMask(true);
    }
    gl.bindVertexArray(null);
  }

  /** Clears the canvas, e.g. when the cursor is switched off. */
  clear(): void {
    const gl = this.gl;
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  dispose(): void {
    const gl = this.gl;
    for (const b of this.buffers) gl.deleteBuffer(b);
    for (const p of [this.plane, this.ribbon, this.quad, this.confetti]) {
      gl.deleteVertexArray(p.vao);
      gl.deleteProgram(p.prog);
    }
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
