import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AI_ROUTE_POLICIES,
  clientKey,
  consume,
  guardAiRequest,
  MAX_JSON_ARRAY_LENGTH,
  reserveExtraProviderCall,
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

describe("global per-minute cap", () => {
  const original = process.env.AI_GLOBAL_PER_MINUTE_LIMIT;
  beforeEach(() => {
    resetAiGuardState();
    process.env.AI_GLOBAL_PER_MINUTE_LIMIT = "2";
  });
  afterEach(() => {
    if (original === undefined) delete process.env.AI_GLOBAL_PER_MINUTE_LIMIT;
    else process.env.AI_GLOBAL_PER_MINUTE_LIMIT = original;
  });

  it("limits bursts across all clients and frees up after a minute", () => {
    const now = Date.UTC(2026, 10, 25, 12);
    expect(reserveProviderCall("chat", now)).toBeNull();
    expect(reserveExtraProviderCall("analyze", now + 1)).toBe(true);
    const busy = reserveProviderCall("chat", now + 2);
    expect(busy?.status).toBe(503);
    expect(busy?.headers.get("Retry-After")).toBe("60");
    expect(reserveProviderCall("chat", now + 60_001)).toBeNull();
  });
});

describe("clientKey", () => {
  const withHeaders = (headers: Record<string, string>) =>
    new Request("http://localhost/api/chat", { method: "POST", headers });

  it("ignores the client-chosen part of X-Forwarded-For", () => {
    const spoofed = withHeaders({ "x-forwarded-for": "1.1.1.1, 2.2.2.2, 198.51.100.9" });
    expect(clientKey(spoofed, {})).toBe("198.51.100.9");
    const again = withHeaders({ "x-forwarded-for": "9.9.9.9, 198.51.100.9" });
    expect(clientKey(again, {})).toBe("198.51.100.9");
  });

  it("honours more trusted proxy hops", () => {
    const req = withHeaders({ "x-forwarded-for": "6.6.6.6, 198.51.100.9, 10.0.0.2" });
    expect(clientKey(req, { AI_TRUSTED_PROXY_HOPS: "2" })).toBe("198.51.100.9");
  });

  it("uses the platform address on Vercel", () => {
    const req = withHeaders({ "x-forwarded-for": "6.6.6.6", "x-real-ip": "203.0.113.50" });
    expect(clientKey(req, { VERCEL: "1" })).toBe("203.0.113.50");
  });

  it("uses cf-connecting-ip only when told to trust it", () => {
    const req = withHeaders({ "cf-connecting-ip": "203.0.113.77", "x-forwarded-for": "10.0.0.1" });
    expect(clientKey(req, {})).toBe("10.0.0.1");
    expect(clientKey(req, { AI_TRUST_CF_CONNECTING_IP: "1" })).toBe("203.0.113.77");
  });
});

describe("JSON array cap", () => {
  beforeEach(() => resetAiGuardState());

  it("rejects an oversized array before schema validation", async () => {
    const body = JSON.stringify({ chunks: Array.from({ length: MAX_JSON_ARRAY_LENGTH + 1 }, () => 0) });
    const res = await guardAiRequest(request(body), "chat");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(413);
  });
});
