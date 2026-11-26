import { NextResponse } from "next/server";

/**
 * Abuse protection for the routes that call the paid AI provider.
 *
 * Layers, cheapest first:
 *  1. Same-origin check: browsers send `Origin`; a request from another site is rejected.
 *  2. JSON-only bodies, so a cross-site "simple" form/text POST cannot reach the handler.
 *  3. Per-IP sliding-window (per minute) and fixed-window (per UTC day) request limits.
 *  4. A hard byte limit on the request body, enforced while streaming.
 *  5. Global caps on provider calls per UTC day (`AI_GLOBAL_DAILY_LIMIT`) and
 *     per minute (`AI_GLOBAL_PER_MINUTE_LIMIT`), checked after validation so
 *     invalid requests never consume them. Retries count as calls.
 *
 * Clients are identified by an address the caller cannot forge (see
 * `clientKey`), and arrays in the JSON body are capped while parsing.
 *
 * Every decision is logged as one structured line (no request content, no IPs).
 *
 * Limits are held in memory, i.e. per server instance. That is enough for a
 * single Node server or a demo deployment; on a platform that runs many
 * instances, back `consume()` with a shared store (Redis/Upstash/Vercel KV).
 */

export type AiRoute = "analyze" | "chat" | "compare";

export interface AiRoutePolicy {
  maxBodyBytes: number;
  perMinute: number;
  perDay: number;
}

export const AI_ROUTE_POLICIES: Record<AiRoute, AiRoutePolicy> = {
  // Analysis is the most expensive call (large prompt, possible repair retry).
  analyze: { maxBodyBytes: 1_000_000, perMinute: 6, perDay: 60 },
  // Chat carries only the retrieved excerpts and a few earlier messages.
  chat: { maxBodyBytes: 400_000, perMinute: 20, perDay: 300 },
  compare: { maxBodyBytes: 4_000_000, perMinute: 4, perDay: 40 },
};

const DEFAULT_GLOBAL_DAILY_LIMIT = 500;
/** Burst cap across all clients, so the daily budget can't be drained in a few minutes. */
const DEFAULT_GLOBAL_PER_MINUTE_LIMIT = 30;
const MAX_TRACKED_CLIENTS = 10_000;
/** Longest array accepted anywhere in a request body (60 chunks, 20 documents…). */
export const MAX_JSON_ARRAY_LENGTH = 200;

interface ClientWindow {
  minute: number[];
  day: string;
  dayCount: number;
}

const clients = new Map<string, ClientWindow>();
let globalWindow = { day: "", count: 0 };
let globalMinute: number[] = [];

function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

function secondsUntilNextUtcDay(now: number): number {
  const d = new Date(now);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now) / 1000));
}

function envLimit(name: string, fallback: number): number {
  const value = process.env[name];
  if (value === undefined || value.trim() === "") return fallback;
  const raw = Number(value);
  return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : fallback;
}

function globalDailyLimit(): number {
  return envLimit("AI_GLOBAL_DAILY_LIMIT", DEFAULT_GLOBAL_DAILY_LIMIT);
}

function globalPerMinuteLimit(): number {
  return envLimit("AI_GLOBAL_PER_MINUTE_LIMIT", DEFAULT_GLOBAL_PER_MINUTE_LIMIT);
}

/** Only for tests. */
export function resetAiGuardState(): void {
  clients.clear();
  globalWindow = { day: "", count: 0 };
  globalMinute = [];
}

function pruneClients(now: number): void {
  if (clients.size <= MAX_TRACKED_CLIENTS) return;
  const today = utcDay(now);
  for (const [key, w] of clients) {
    const idle = w.minute.every((t) => now - t >= 60_000);
    if (idle && w.day !== today) clients.delete(key);
  }
  // Still too many (e.g. a flood of distinct IPs today): drop the oldest entries.
  const excess = clients.size - MAX_TRACKED_CLIENTS;
  if (excess > 0) {
    let i = 0;
    for (const key of clients.keys()) {
      if (i++ >= excess) break;
      clients.delete(key);
    }
  }
}

export type LimitDecision = { ok: true } | { ok: false; retryAfterSec: number; scope: "minute" | "day" };

/** Count one request for `key` against `policy`. Exported for tests. */
export function consume(key: string, policy: AiRoutePolicy, now = Date.now()): LimitDecision {
  const today = utcDay(now);
  let w = clients.get(key);
  if (!w) {
    pruneClients(now);
    w = { minute: [], day: today, dayCount: 0 };
    clients.set(key, w);
  }
  if (w.day !== today) {
    w.day = today;
    w.dayCount = 0;
  }
  w.minute = w.minute.filter((t) => now - t < 60_000);

  if (w.dayCount >= policy.perDay) {
    return { ok: false, retryAfterSec: secondsUntilNextUtcDay(now), scope: "day" };
  }
  if (w.minute.length >= policy.perMinute) {
    const oldest = w.minute[0] ?? now;
    return {
      ok: false,
      retryAfterSec: Math.max(1, Math.ceil((60_000 - (now - oldest)) / 1000)),
      scope: "minute",
    };
  }
  w.minute.push(now);
  w.dayCount += 1;
  return { ok: true };
}

function firstHeaderValue(req: Request, name: string): string | null {
  return req.headers.get(name)?.split(",")[0]?.trim() || null;
}

/**
 * Client identity for rate limiting, taken only from values the caller cannot
 * forge:
 *
 *  - On Vercel, `x-real-ip` (set by the platform, which also overwrites any
 *    `X-Forwarded-For` sent by the client).
 *  - Behind Cloudflare, `cf-connecting-ip`, when `AI_TRUST_CF_CONNECTING_IP=1`.
 *  - Otherwise, behind ordinary reverse proxies, the entry that your own
 *    proxies appended to `X-Forwarded-For`. Each proxy appends the address it
 *    saw, so everything left of the last `AI_TRUSTED_PROXY_HOPS` entries
 *    (default 1) is whatever the client chose to send and is ignored. Reading
 *    the first entry, as before, let a caller pick a new identity per request.
 */
export function clientKey(
  req: Request,
  env: Record<string, string | undefined> = process.env,
): string {
  if (env.VERCEL) {
    const ip = firstHeaderValue(req, "x-real-ip") ?? firstHeaderValue(req, "x-vercel-forwarded-for");
    if (ip) return ip;
  }
  if (env.AI_TRUST_CF_CONNECTING_IP === "1") {
    const ip = firstHeaderValue(req, "cf-connecting-ip");
    if (ip) return ip;
  }
  const hops = Math.max(1, Math.floor(Number(env.AI_TRUSTED_PROXY_HOPS ?? "1")) || 1);
  const chain = (req.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (chain.length > 0) return chain[Math.max(0, chain.length - hops)]!;
  return firstHeaderValue(req, "x-real-ip") ?? "unknown";
}

function isCrossOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false; // Non-browser client; rate limits still apply.
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "")
    .split(",")[0]
    ?.trim();
  if (!host) return false;
  try {
    return new URL(origin).host !== host;
  } catch {
    return true; // e.g. "null" from sandboxed frames or file://
  }
}

class BodyTooLargeError extends Error {}

async function readBodyWithLimit(req: Request, maxBytes: number): Promise<string> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new BodyTooLargeError();
  if (!req.body) return "";

  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new BodyTooLargeError();
    }
    parts.push(value);
  }
  const all = new Uint8Array(received);
  let offset = 0;
  for (const p of parts) {
    all.set(p, offset);
    offset += p.byteLength;
  }
  return new TextDecoder().decode(all);
}

export type AiOutcome =
  | "ok"
  | "rejected_origin"
  | "rejected_content_type"
  | "rejected_rate_limit"
  | "rejected_body_size"
  | "rejected_invalid"
  | "rejected_global_cap"
  | "ai_unavailable"
  | "provider_error";

export function logAiEvent(
  route: AiRoute,
  outcome: AiOutcome,
  status: number,
  extra: Record<string, string | number> = {},
): void {
  if (process.env.NODE_ENV === "test") return;
  console.info(JSON.stringify({ event: "ai_request", route, outcome, status, ...extra }));
}

function reject(
  route: AiRoute,
  outcome: AiOutcome,
  status: number,
  message: string,
  headers?: Record<string, string>,
): NextResponse {
  logAiEvent(route, outcome, status);
  return NextResponse.json({ error: message }, { status, headers });
}

export type GuardResult = { ok: true; body: unknown } | { ok: false; response: NextResponse };

/**
 * Run origin, content-type, rate-limit and body-size checks, then parse JSON.
 * Call at the top of an AI route before doing any other work.
 */
export async function guardAiRequest(req: Request, route: AiRoute): Promise<GuardResult> {
  const policy = AI_ROUTE_POLICIES[route];

  if (isCrossOrigin(req)) {
    return { ok: false, response: reject(route, "rejected_origin", 403, "Cross-origin requests are not allowed.") };
  }

  const contentType = req.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(contentType)) {
    return {
      ok: false,
      response: reject(route, "rejected_content_type", 415, "Requests must be sent as application/json."),
    };
  }

  const decision = consume(`${route}:${clientKey(req)}`, policy);
  if (!decision.ok) {
    const message =
      decision.scope === "day"
        ? "You have reached today's limit for this AI feature. Try again tomorrow."
        : `Too many requests. Try again in ${decision.retryAfterSec} seconds.`;
    return {
      ok: false,
      response: reject(route, "rejected_rate_limit", 429, message, {
        "Retry-After": String(decision.retryAfterSec),
      }),
    };
  }

  let text: string;
  try {
    text = await readBodyWithLimit(req, policy.maxBodyBytes);
  } catch (err) {
    if (err instanceof BodyTooLargeError) {
      return { ok: false, response: reject(route, "rejected_body_size", 413, "The request is too large.") };
    }
    return { ok: false, response: reject(route, "rejected_invalid", 400, "The request body could not be read.") };
  }

  let body: unknown;
  try {
    // Reject oversized arrays while parsing, before schema validation runs:
    // validating a huge array element by element is a memory sink.
    body = JSON.parse(text, (_key, value: unknown) => {
      if (Array.isArray(value) && value.length > MAX_JSON_ARRAY_LENGTH) throw new ArrayTooLongError();
      return value;
    });
  } catch (err) {
    if (err instanceof ArrayTooLongError) {
      return { ok: false, response: reject(route, "rejected_invalid", 413, "The request contains too many items.") };
    }
    return { ok: false, response: reject(route, "rejected_invalid", 400, "The request body is not valid JSON.") };
  }
  return { ok: true, body };
}

class ArrayTooLongError extends Error {}

/**
 * Reserve one provider call against the global daily cap. Call after the
 * request has been validated, immediately before calling the AI provider.
 * Returns a response to send when the cap is exhausted, otherwise null.
 */
export function reserveProviderCall(route: AiRoute, now = Date.now()): NextResponse | null {
  const today = utcDay(now);
  if (globalWindow.day !== today) globalWindow = { day: today, count: 0 };
  if (globalWindow.count >= globalDailyLimit()) {
    const retry = secondsUntilNextUtcDay(now);
    return reject(
      route,
      "rejected_global_cap",
      503,
      "The AI service has reached its daily usage limit. Try again tomorrow.",
      { "Retry-After": String(retry) },
    );
  }
  globalMinute = globalMinute.filter((t) => now - t < 60_000);
  if (globalMinute.length >= globalPerMinuteLimit()) {
    const oldest = globalMinute[0] ?? now;
    const retry = Math.max(1, Math.ceil((60_000 - (now - oldest)) / 1000));
    return reject(
      route,
      "rejected_global_cap",
      503,
      `The AI service is busy. Try again in ${retry} seconds.`,
      { "Retry-After": String(retry) },
    );
  }
  globalWindow.count += 1;
  globalMinute.push(now);
  return null;
}

/**
 * Reserve an extra provider call during a request that is already running
 * (e.g. the analysis repair retry), so every call to the paid provider counts
 * against the global caps. Returns false when the caps are exhausted.
 */
export function reserveExtraProviderCall(route: AiRoute, now = Date.now()): boolean {
  return reserveProviderCall(route, now) === null;
}

/** Respond with a validation error and log it. */
export function invalidRequest(route: AiRoute, message: string, status = 400): NextResponse {
  return reject(route, "rejected_invalid", status, message);
}
