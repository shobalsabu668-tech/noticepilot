import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AI_ROUTE_POLICIES,
  consume,
  guardAiRequest,
  reserveProviderCall,
  resetAiGuardState,
} from "@/lib/api/aiGuard";

function request(body: string, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost:3000/api/chat", {
    method: "POST",
    headers: {
      host: "localhost:3000",
      "content-type": "application/json",
      "x-forwarded-for": "203.0.113.7",
      ...headers,
    },
    body,
  });
}

describe("guardAiRequest", () => {
  beforeEach(() => resetAiGuardState());

  it("passes a same-origin JSON request and returns the parsed body", async () => {
    const r = await guardAiRequest(request('{"a":1}', { origin: "http://localhost:3000" }), "chat");
    expect(r.ok).toBe(true);
    expect(r.ok && r.body).toEqual({ a: 1 });
  });

  it("rejects a cross-origin browser request", async () => {
    const r = await guardAiRequest(request("{}", { origin: "https://evil.example" }), "chat");
    expect(!r.ok && r.response.status).toBe(403);
  });

  it("rejects an opaque 'null' origin", async () => {
    const r = await guardAiRequest(request("{}", { origin: "null" }), "chat");
    expect(!r.ok && r.response.status).toBe(403);
  });

  it("rejects non-JSON content types", async () => {
    const r = await guardAiRequest(request("{}", { "content-type": "text/plain" }), "chat");
    expect(!r.ok && r.response.status).toBe(415);
  });

  it("rejects bodies over the route's byte limit", async () => {
    const big = JSON.stringify({ text: "x".repeat(AI_ROUTE_POLICIES.analyze.maxBodyBytes) });
    const r = await guardAiRequest(request(big), "analyze");
    expect(!r.ok && r.response.status).toBe(413);
  });

  it("rejects invalid JSON", async () => {
    const r = await guardAiRequest(request("{not json"), "chat");
    expect(!r.ok && r.response.status).toBe(400);
  });

  it("rate-limits a single client per minute and sets Retry-After", async () => {
    const limit = AI_ROUTE_POLICIES.compare.perMinute;
    for (let i = 0; i < limit; i++) {
      expect((await guardAiRequest(request("{}"), "compare")).ok).toBe(true);
    }
    const r = await guardAiRequest(request("{}"), "compare");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.response.status).toBe(429);
    expect(Number(r.response.headers.get("Retry-After"))).toBeGreaterThan(0);

    // A different client is unaffected.
    const other = await guardAiRequest(request("{}", { "x-forwarded-for": "198.51.100.2" }), "compare");
    expect(other.ok).toBe(true);
  });
});

describe("consume", () => {
  beforeEach(() => resetAiGuardState());
  const policy = { maxBodyBytes: 1, perMinute: 2, perDay: 3 };

  it("frees minute slots after 60 seconds", () => {
    const t0 = Date.UTC(2026, 10, 25, 10, 0, 0);
    expect(consume("k", policy, t0).ok).toBe(true);
    expect(consume("k", policy, t0 + 1).ok).toBe(true);
    expect(consume("k", policy, t0 + 2).ok).toBe(false);
    expect(consume("k", policy, t0 + 60_001).ok).toBe(true);
  });

  it("enforces the daily limit until the next UTC day", () => {
    const t0 = Date.UTC(2026, 10, 25, 10, 0, 0);
    for (let i = 0; i < 3; i++) expect(consume("k", policy, t0 + i * 61_000).ok).toBe(true);
    const blocked = consume("k", policy, t0 + 10 * 61_000);
    expect(blocked.ok).toBe(false);
    expect(!blocked.ok && blocked.scope).toBe("day");
    expect(consume("k", policy, Date.UTC(2026, 10, 26, 0, 0, 1)).ok).toBe(true);
  });
});

describe("reserveProviderCall", () => {
  const original = process.env.AI_GLOBAL_DAILY_LIMIT;
  beforeEach(() => {
    resetAiGuardState();
    process.env.AI_GLOBAL_DAILY_LIMIT = "2";
  });
  afterEach(() => {
    if (original === undefined) delete process.env.AI_GLOBAL_DAILY_LIMIT;
    else process.env.AI_GLOBAL_DAILY_LIMIT = original;
  });

  it("stops provider calls once the global daily cap is reached", () => {
    const now = Date.UTC(2026, 10, 25, 12);
    expect(reserveProviderCall("chat", now)).toBeNull();
    expect(reserveProviderCall("analyze", now)).toBeNull();
    expect(reserveProviderCall("chat", now)?.status).toBe(503);
    expect(reserveProviderCall("chat", Date.UTC(2026, 10, 26, 0, 0, 1))).toBeNull();
  });
});
