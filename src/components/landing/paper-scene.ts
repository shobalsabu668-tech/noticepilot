/**
 * "Paper to Plan" — the landing page's WebGL2 scene, written without libraries.
 *
 * One instanced draw renders the drifting storm of circulars; a second draw renders
 * the sample notice, whose pose, scan light and highlights are driven by scroll.
 */
import { buildNoticeAtlas, mulberry32, type HighlightRect } from "./notice-texture";
import { compose, lookAt, perspective, transform, type Mat4 } from "./mat4";

const VERT = `#version 300 es
precision highp float;
layout(location=0) in vec2 a_uv;
layout(location=1) in vec4 a_seed;
layout(location=2) in vec3 a_npos;
uniform mat4 u_proj;
uniform mat4 u_view;
uniform mat4 u_hero;
uniform float u_isHero;
uniform float u_time;
uniform vec2 u_half;
uniform vec2 u_mouse;
uniform float u_mouseAmt;
uniform float u_recede;
uniform float u_heroCurl;
out vec2 v_uv;
out vec3 v_view;
out float v_seed;
const float SHEET_H = 1.41421;

mat3 rotX(float a){ float c = cos(a), s = sin(a); return mat3(1.0,0.0,0.0, 0.0,c,s, 0.0,-s,c); }
mat3 rotY(float a){ float c = cos(a), s = sin(a); return mat3(c,0.0,-s, 0.0,1.0,0.0, s,0.0,c); }
mat3 rotZ(float a){ float c = cos(a), s = sin(a); return mat3(c,s,0.0, -s,c,0.0, 0.0,0.0,1.0); }

void main() {
  float lx = a_uv.x - 0.5;
  float ly = (0.5 - a_uv.y) * SHEET_H;
  vec4 world;
  if (u_isHero > 0.5) {
    float lz = u_heroCurl * (lx * lx * 1.6 - 0.1) + u_heroCurl * 0.22 * sin(ly * 2.2 + u_time * 0.8);
    world = u_hero * vec4(lx, ly, lz, 1.0);
    v_seed = 0.0;
  } else {
    float t = u_time;
    float curl = (a_seed.x - 0.5) * 0.6;
    float lz = curl * lx * lx * 1.4 + 0.05 * sin(t * (0.6 + a_seed.y) + a_seed.z * 12.0 + ly * 2.5 + lx * 1.5);
    vec3 p = vec3(lx, ly, lz);
    p = rotZ(a_seed.z * 6.2831 + t * 0.05 * (a_seed.w - 0.5))
      * rotX(a_seed.x * 6.2831 + t * 0.16 * (a_seed.y - 0.5))
      * rotY(a_seed.y * 6.2831 + t * 0.22 * (a_seed.z - 0.5)) * p;
    p *= 0.62 + a_seed.w * 0.38;
    float z = a_npos.z - u_recede * (4.5 + a_seed.x * 3.0);
    float depthK = (7.0 - z) / 7.0;
    vec2 xy = a_npos.xy * u_half * depthK * (1.0 + u_recede * 0.25);
    xy += vec2(sin(t * 0.11 * (0.5 + a_seed.y) + a_seed.x * 6.28) * 0.45,
               cos(t * 0.09 * (0.5 + a_seed.z) + a_seed.w * 6.28) * 0.35);
    vec2 d = xy / depthK - u_mouse;
    float nearCam = smoothstep(-6.0, 0.0, z);
    xy += normalize(d + vec2(1e-4)) * u_mouseAmt * 0.9 * exp(-dot(d, d) / 0.9) * nearCam * depthK;
    world = vec4(p + vec3(xy, z), 1.0);
    v_seed = a_seed.w;
  }
  vec4 viewPos = u_view * world;
  v_view = viewPos.xyz;
  v_uv = a_uv;
  gl_Position = u_proj * viewPos;
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
in vec3 v_view;
in float v_seed;
uniform sampler2D u_tex;
uniform float u_isHero;
uniform float u_dim;
uniform float u_heroBright;
uniform float u_scan;
uniform float u_scanned;
uniform vec4 u_hl[6];
uniform float u_hlp[6];
uniform float u_amber;
out vec4 outColor;

void main() {
  vec3 n = normalize(cross(dFdx(v_view), dFdy(v_view)));
  vec3 l = normalize(vec3(-0.35, 0.55, 0.75));
  float light = 0.5 + 0.5 * abs(dot(n, l));
  vec2 uv = v_uv;
  float slot = u_isHero > 0.5 ? 0.0 : 1.0;
  if (u_isHero < 0.5 && v_seed > 0.5) uv.x = 1.0 - uv.x;
  vec3 col = gl_FrontFacing
    ? texture(u_tex, vec2((slot + uv.x) * 0.5, uv.y)).rgb
    : vec3(0.88, 0.86, 0.81);

  if (u_isHero > 0.5 && gl_FrontFacing) {
    for (int i = 0; i < 5; i++) {
      vec4 r = u_hl[i];
      float reveal = mix(r.x, r.z, u_hlp[i]);
      float wob = 0.0016 * sin(uv.x * 90.0 + float(i) * 1.7);
      float fx = smoothstep(r.x - 0.002, r.x + 0.002, uv.x) * (1.0 - smoothstep(reveal - 0.004, reveal, uv.x));
      float fy = smoothstep(r.y - 0.002 + wob, r.y + 0.002 + wob, uv.y)
               * (1.0 - smoothstep(r.w - 0.002 - wob, r.w + 0.002 - wob, uv.y));
      float m = fx * fy * step(0.001, u_hlp[i]);
      col = mix(col, min(col, vec3(1.0, 0.84, 0.24)), m * 0.95);
    }
    vec4 a = u_hl[5];
    float px = 0.006, py = 0.004;
    float outer = step(a.x - px, uv.x) * step(uv.x, a.z + px) * step(a.y - py, uv.y) * step(uv.y, a.w + py);
    float inner = step(a.x - px + 0.0028, uv.x) * step(uv.x, a.z + px - 0.0028)
                * step(a.y - py + 0.002, uv.y) * step(uv.y, a.w + py - 0.002);
    float dash = step(0.45, fract((uv.x + uv.y * 0.707) * 70.0));
    col = mix(col, col * vec3(1.0, 0.94, 0.82), outer * u_amber * 0.6);
    col = mix(col, vec3(0.80, 0.46, 0.05), (outer - inner) * dash * u_amber);

    float scanned = smoothstep(u_scanned + 0.015, u_scanned - 0.015, uv.y);
    col *= mix(0.80, 1.0, scanned);
    if (u_scan >= 0.0) {
      float d = uv.y - u_scan;
      col += vec3(0.55, 0.72, 1.0) * (exp(-d * d / 0.00006) * 0.55 + exp(-d * d / 0.004) * 0.12);
    }
    light = mix(light, 1.0, u_heroBright);
  }

  col *= light;
  float depth = -v_view.z;
  float alpha = 1.0 - smoothstep(10.0, 19.0, depth);
  if (u_isHero < 0.5) {
    col *= 0.84 * (1.0 - 0.72 * u_dim);
    alpha *= 1.0 - 0.35 * u_dim;
  }
  outColor = vec4(col * alpha, alpha);
}`;

export interface SceneState {
  time: number;
  /** World-space position of the hero (sample) notice and its rotation (radians) and scale. */
  heroPos: [number, number, number];
  heroRot: [number, number, number];
  heroScale: number;
  heroCurl: number;
  heroBright: number;
  recede: number;
  dim: number;
  /** Scan band position on the notice (0 top → 1 bottom), or -1 when off. */
  scan: number;
  scanned: number;
  /** Reveal progress of the five highlights (page order) and the dashed "needs confirmation" box. */
  hl: number[];
  amber: number;
  mouse: [number, number];
  mouseAmt: number;
  camera: [number, number];
}

const FOV = (32 * Math.PI) / 180;
const CAM_Z = 7;
const GRID_X = 14;
const GRID_Y = 20;

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const sh = gl.createShader(type);
  if (!sh) throw new Error("shader");
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`Shader compile failed: ${log}`);
  }
  return sh;
}

export class PaperScene {
  readonly highlights: HighlightRect[];
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private tex: WebGLTexture;
  private buffers: WebGLBuffer[] = [];
  private indexCount: number;
  private instanceCount: number;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private width = 1;
  private height = 1;
  private proj: Mat4 = perspective(FOV, 1, 0.1, 60);
  private view: Mat4 = lookAt([0, 0, CAM_Z], [0, 0, 0]);
  private heroModel: Mat4 = compose([0, 0, 0], [0, 0, 0], 1);
  private hlFlat: Float32Array;

  constructor(canvas: HTMLCanvasElement, sheets: number) {
    const gl = canvas.getContext("webgl2", {
      antialias: true,
      alpha: true,
      premultipliedAlpha: true,
      powerPreference: "high-performance",
    });
    if (!gl) throw new Error("WebGL2 unavailable");
    this.gl = gl;

    const prog = gl.createProgram();
    if (!prog) throw new Error("program");
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(`Program link failed: ${gl.getProgramInfoLog(prog)}`);
    }
    this.prog = prog;
    for (const name of [
      "u_proj", "u_view", "u_hero", "u_isHero", "u_time", "u_half", "u_mouse", "u_mouseAmt",
      "u_recede", "u_heroCurl", "u_tex", "u_dim", "u_heroBright", "u_scan", "u_scanned",
      "u_hl", "u_hlp", "u_amber",
    ]) {
      this.u[name] = gl.getUniformLocation(prog, name);
    }

    // Sheet geometry: a subdivided plane so it can curl.
    const verts: number[] = [];
    for (let y = 0; y <= GRID_Y; y++) {
      for (let x = 0; x <= GRID_X; x++) verts.push(x / GRID_X, y / GRID_Y);
    }
    const idx: number[] = [];
    for (let y = 0; y < GRID_Y; y++) {
      for (let x = 0; x < GRID_X; x++) {
        const i = y * (GRID_X + 1) + x;
        idx.push(i, i + GRID_X + 1, i + 1, i + 1, i + GRID_X + 1, i + GRID_X + 2);
      }
    }
    this.indexCount = idx.length;

    // Storm instances: seeds + normalized positions, kept clear of the headline.
    const rand = mulberry32(2026);
    const inst: number[] = [];
    for (let i = 0; i < sheets; i++) {
      let nx = (rand() * 2 - 1) * 1.25;
      let ny = (rand() * 2 - 1) * 1.15;
      let z = -9 + rand() * 10.5;
      if (z > -2 && Math.abs(nx) < 0.55 && Math.abs(ny) < 0.6) {
        z = -3.5 - rand() * 4;
        nx += Math.sign(nx || 1) * 0.35;
      }
      inst.push(rand(), rand(), rand(), rand(), nx, ny, z);
    }
    this.instanceCount = sheets;

    const vao = gl.createVertexArray();
    if (!vao) throw new Error("vao");
    this.vao = vao;
    gl.bindVertexArray(vao);

    const vbo = this.buffer(gl.ARRAY_BUFFER, new Float32Array(verts));
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const ibo = this.buffer(gl.ARRAY_BUFFER, new Float32Array(inst));
    gl.bindBuffer(gl.ARRAY_BUFFER, ibo);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 28, 16);
    gl.vertexAttribDivisor(2, 1);

    this.buffer(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx));
    gl.bindVertexArray(null);

    // Texture atlas drawn on a 2D canvas: the sample notice + a generic page.
    const atlas = buildNoticeAtlas();
    this.highlights = atlas.highlights;
    this.hlFlat = new Float32Array(24);
    atlas.highlights.forEach((h, i) => this.hlFlat.set(h.rect, i * 4));

    const tex = gl.createTexture();
    if (!tex) throw new Error("texture");
    this.tex = tex;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    if (aniso) {
      const max = gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number;
      gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, max));
    }

    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.clearColor(0, 0, 0, 0);
  }

  private buffer(target: number, data: ArrayBufferView) {
    const gl = this.gl;
    const b = gl.createBuffer();
    if (!b) throw new Error("buffer");
    gl.bindBuffer(target, b);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    this.buffers.push(b);
    return b;
  }

  /** Half extents of the visible area on the z = 0 plane. */
  get half(): [number, number] {
    const h = Math.tan(FOV / 2) * CAM_Z;
    return [h * (this.width / this.height), h];
  }

  get aspect() {
    return this.width / this.height;
  }

  resize(cssWidth: number, cssHeight: number, dpr: number) {
    const canvas = this.gl.canvas as HTMLCanvasElement;
    this.width = Math.max(1, cssWidth);
    this.height = Math.max(1, cssHeight);
    canvas.width = Math.round(this.width * dpr);
    canvas.height = Math.round(this.height * dpr);
    this.gl.viewport(0, 0, canvas.width, canvas.height);
    this.proj = perspective(FOV, this.width / this.height, 0.1, 60);
  }

  /** Screen position (CSS px, relative to the canvas) of a point on the sample notice. */
  projectHero(u: number, v: number): [number, number] {
    const lx = u - 0.5;
    const ly = (0.5 - v) * 1.41421;
    const world = transform(this.heroModel, lx, ly, 0);
    const viewPos = transform(this.view, world[0], world[1], world[2]);
    const clip = transform(this.proj, viewPos[0], viewPos[1], viewPos[2]);
    const w = clip[3] || 1;
    return [((clip[0] / w + 1) / 2) * this.width, ((1 - clip[1] / w) / 2) * this.height];
  }

  render(s: SceneState) {
    const gl = this.gl;
    this.view = lookAt([s.camera[0], s.camera[1], CAM_Z], [0, 0, 0]);
    this.heroModel = compose(s.heroPos, s.heroRot, s.heroScale);
    const [hx, hy] = this.half;

    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    const u = this.u;
    gl.uniform1i(u.u_tex ?? null, 0);
    gl.uniformMatrix4fv(u.u_proj ?? null, false, this.proj);
    gl.uniformMatrix4fv(u.u_view ?? null, false, this.view);
    gl.uniformMatrix4fv(u.u_hero ?? null, false, this.heroModel);
    gl.uniform1f(u.u_time ?? null, s.time);
    gl.uniform2f(u.u_half ?? null, hx, hy);
    gl.uniform2f(u.u_mouse ?? null, s.mouse[0], s.mouse[1]);
    gl.uniform1f(u.u_mouseAmt ?? null, s.mouseAmt);
    gl.uniform1f(u.u_recede ?? null, s.recede);
    gl.uniform1f(u.u_heroCurl ?? null, s.heroCurl);
    gl.uniform1f(u.u_dim ?? null, s.dim);
    gl.uniform1f(u.u_heroBright ?? null, s.heroBright);
    gl.uniform1f(u.u_scan ?? null, s.scan);
    gl.uniform1f(u.u_scanned ?? null, s.scanned);
    gl.uniform4fv(u.u_hl ?? null, this.hlFlat);
    gl.uniform1fv(u.u_hlp ?? null, new Float32Array([...s.hl.slice(0, 5), 0]));
    gl.uniform1f(u.u_amber ?? null, s.amber);

    gl.uniform1f(u.u_isHero ?? null, 0);
    gl.drawElementsInstanced(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0, this.instanceCount);
    gl.uniform1f(u.u_isHero ?? null, 1);
    gl.drawElementsInstanced(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0, 1);
    gl.bindVertexArray(null);
  }

  get lost() {
    return this.gl.isContextLost();
  }

  dispose() {
    const gl = this.gl;
    for (const b of this.buffers) gl.deleteBuffer(b);
    gl.deleteTexture(this.tex);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.prog);
  }
}
