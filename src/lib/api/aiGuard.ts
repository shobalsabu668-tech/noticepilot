import { NextResponse } from "next/server";

/**
 * Abuse protection for the routes that call the paid AI provider.
 *
 * Layers, cheapest first:
 *  1. Same-origin check: browsers send `Origin`; a request from another site is rejected.
 *  2. JSON-only bodies, so a cross-site "simple" form/text POST cannot reach the handler.
 *  3. Per-IP sliding-window (per minute) and fixed-window (per UTC day) request limits.
 *  4. A hard byte limit on the request body, enforced while streaming.
 *  5. A global daily cap on provider calls (`AI_GLOBAL_DAILY_LIMIT`), checked
 *     after validation so invalid requests never consume it.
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
  chat: { maxBodyBytes: 4_000_000, perMinute: 20, perDay: 300 },
  compare: { maxBodyBytes: 4_000_000, perMinute: 4, perDay: 40 },
};

const DEFAULT_GLOBAL_DAILY_LIMIT = 500;
const MAX_TRACKED_CLIENTS = 10_000;

interface ClientWindow {
  minute: number[];
  day: string;
  dayCount: number;
}

const clients = new Map<string, ClientWindow>();
let globalWindow = { day: "", count: 0 };

function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

function secondsUntilNextUtcDay(now: number): number {
  const d = new Date(now);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now) / 1000));
}

function globalDailyLimit(): number {
  const raw = Number(process.env.AI_GLOBAL_DAILY_LIMIT);
  return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : DEFAULT_GLOBAL_DAILY_LIMIT;
}

/** Only for tests. */
export function resetAiGuardState(): void {
  clients.clear();
  globalWindow = { day: "", count: 0 };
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

/** Client identity for rate limiting. Behind Vercel/most proxies the first X-Forwarded-For hop is the client. */
export function clientKey(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  return first || req.headers.get("x-real-ip")?.trim() || "unknown";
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

  try {
    return { ok: true, body: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, response: reject(route, "rejected_invalid", 400, "The request body is not valid JSON.") };
  }
}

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
  globalWindow.count += 1;
  return null;
}

/** Respond with a validation error and log it. */
export function invalidRequest(route: AiRoute, message: string, status = 400): NextResponse {
  return reject(route, "rejected_invalid", status, message);
}
