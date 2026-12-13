import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, schema } from "../src/server/db/client";
import { assignRole } from "../src/server/permissions";
import { estimateIntent, toRow } from "../src/server/providers/plugins/live-suggest";
import { call, resetProviders, resetStoreBetweenTests, signUp } from "./helpers";

resetStoreBetweenTests();

/** Stands in for the upstream suggestion service so tests never touch the network. */
let upstreamCalls: string[] = [];
function stubUpstream(mode: "ok" | "throttled" | "empty") {
  upstreamCalls = [];
  vi.stubGlobal("fetch", async (url: string | URL) => {
    const u = new URL(String(url));
    upstreamCalls.push(u.toString());
    if (mode === "throttled") return new Response("slow down", { status: 429 });
    const q = u.searchParams.get("q")!.trim();
    const list = mode === "empty" ? [] : [q, `${q} for beginners`, `best ${q}`, `how to choose ${q}`, `${q} price`, `${q} FOR Beginners`];
    return new Response(JSON.stringify([q, list]), { status: 200, headers: { "content-type": "application/json" } });
  });
}
beforeEach(async () => {
  await resetProviders();
});
afterEach(() => vi.unstubAllGlobals());

const ideas = (cookie: string, qs: string) => call("GET", `/keywords/ideas/dataset?${qs}`, { cookie });
const requests = () => db().select({ status: schema.providerRequests.status, isFallback: schema.providerRequests.isFallback, provider: schema.providers.identifier, userId: schema.providerRequests.userId }).from(schema.providerRequests).leftJoin(schema.providers, eq(schema.providers.id, schema.providerRequests.providerId));

describe("live suggestions plugin", () => {
  it("maps a suggestion to the normalized row with unknown metrics left null", () => {
    const r = toRow("how to choose trail shoes", "trail shoes", "US", "2026-12-08T00:00:00.000Z");
    expect(r).toMatchObject({ volume: null, difficulty: null, cpc: null, trendChange: null, trend: [], wordCount: 5, isQuestion: true, intent: "informational" });
    expect(r.categories).toEqual(expect.arrayContaining(["all", "questions", "long_tail", "phrase", "autocomplete"]));
    expect(r.terms).toEqual(["how", "to", "choose"]);
    expect(toRow("trail shoes", "trail shoes", "US", "x").id).not.toBe(toRow("trail shoes", "trail shoes", "IN", "x").id);
  });
  it("estimates intent from wording", () => {
    expect(estimateIntent("buy trail shoes")).toBe("transactional");
    expect(estimateIntent("best trail shoes")).toBe("commercial");
    expect(estimateIntent("nike login")).toBe("navigational");
    expect(estimateIntent("trail shoes history")).toBe("informational");
  });
});

describe("keyword ideas through the provider pipeline", () => {
  it("returns live rows, de-duplicated, without revealing the upstream service", async () => {
    stubUpstream("ok");
    const u = await signUp();
    const r = await ideas(u.cookie, "q=Trail%20Shoes&country=in");
    expect(r.status).toBe(200);
    expect(r.meta.source).toMatchObject({ providerId: "live-suggest", isMock: false });
    expect(r.meta).toMatchObject({ seed: "trail shoes", country: "IN", cached: false });
    const kws = r.data.map((x: any) => x.keyword);
    expect(kws).toContain("trail shoes for beginners");
    expect(new Set(kws).size).toBe(kws.length);
    expect(r.data.every((x: any) => x.volume === null && x.difficulty === null && x.cpc === null)).toBe(true);
    expect(upstreamCalls.length).toBeGreaterThan(20);
    expect(upstreamCalls.every((c) => c.includes("gl=in"))).toBe(true);
    expect(r.raw.toLowerCase()).not.toMatch(/google|suggestqueries|https?:\/\//);
  });

  it("serves a repeat search from cache and tracks both searches", async () => {
    stubUpstream("ok");
    const u = await signUp();
    await ideas(u.cookie, "q=cache%20probe%20one");
    const callsAfterFirst = upstreamCalls.length;
    const again = await ideas(u.cookie, "q=cache%20probe%20one");
    expect(again.meta.cached).toBe(true);
    expect(upstreamCalls.length).toBe(callsAfterFirst);
    const mine = (await requests()).filter((x) => x.userId === u.userId);
    expect(mine.map((x) => x.status).sort()).toEqual(["cache_hit", "success"]);
    const history = await db().select().from(schema.searchHistory).where(eq(schema.searchHistory.userId, u.userId));
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({ keyword: "cache probe one", country: "US" });
    const list = await call("GET", "/keywords/history", { cookie: u.cookie });
    expect(list.data).toEqual([expect.objectContaining({ keyword: "cache probe one", country: "US", times: 2 })]);
    expect((await call("DELETE", "/keywords/history", { cookie: u.cookie })).status).toBe(200);
    expect((await call("GET", "/keywords/history", { cookie: u.cookie })).data).toEqual([]);
  });

  it("falls back to the next provider when the live one is throttled, and says the data is mock", async () => {
    stubUpstream("throttled");
    const u = await signUp();
    const r = await ideas(u.cookie, "q=fallback%20probe");
    expect(r.status).toBe(200);
    expect(r.meta.source.isMock).toBe(true);
    const mine = (await requests()).filter((x) => x.userId === u.userId);
    expect(mine).toEqual(expect.arrayContaining([
      expect.objectContaining({ provider: "live-suggest", status: "rate_limited", isFallback: false }),
      expect.objectContaining({ provider: "mock", status: "success", isFallback: true }),
    ]));
  });

  it("treats an empty live answer as a real answer: no fallback to sample data and no provider fault", async () => {
    stubUpstream("empty");
    const u = await signUp();
    for (const q of ["empty%20one", "empty%20two", "empty%20three", "empty%20four"]) {
      const r = await ideas(u.cookie, `q=${q}`);
      expect(r.status).toBe(200);
      expect(r.meta.source.isMock).toBe(false);
      expect(r.data).toEqual([]);
    }
    // Four empty answers in a row would have opened the circuit if they counted as faults.
    const mine = (await requests()).filter((x) => x.userId === u.userId);
    expect(mine.every((x) => x.provider === "live-suggest" && x.status === "success")).toBe(true);
  });

  it("stops calling a provider that keeps failing (circuit breaker)", async () => {
    stubUpstream("throttled");
    const u = await signUp();
    for (const q of ["breaker one", "breaker two", "breaker three"]) await ideas(u.cookie, `q=${encodeURIComponent(q)}`);
    const before = upstreamCalls.length;
    const r = await ideas(u.cookie, "q=breaker%20four");
    expect(r.meta.source.isMock).toBe(true);
    expect(upstreamCalls.length).toBe(before);
    const [health] = await db().select().from(schema.providerHealth);
    expect(health.state).toBe("open");
  });

  it("answers 503 with a plain message when no provider is enabled", async () => {
    stubUpstream("ok");
    await db().update(schema.providers).set({ enabled: false });
    const u = await signUp();
    const r = await ideas(u.cookie, "q=nothing%20enabled");
    expect(r.status).toBe(503);
    expect(r.error!.code).toBe("provider_unavailable");
  });

  it("filters, sorts and paginates on the server", async () => {
    stubUpstream("ok");
    const u = await signUp();
    const r = await call("GET", "/keywords/ideas?q=trail%20shoes&questionsOnly=true&pageSize=5&sort=wordCount:desc,keyword:asc", { cookie: u.cookie });
    expect(r.status).toBe(200);
    expect(r.data.length).toBeGreaterThan(0);
    expect(r.data.length).toBeLessThanOrEqual(5);
    expect(r.data.every((x: any) => x.isQuestion)).toBe(true);
    expect(r.meta.total).toBeGreaterThanOrEqual(r.data.length);
    expect(r.meta.categoryCounts.questions).toBe(r.meta.total);
    const words = r.data.map((x: any) => x.wordCount);
    expect(words).toEqual([...words].sort((a, b) => b - a));
    const inc = await call("GET", "/keywords/ideas?q=trail%20shoes&include=price&pageSize=100", { cookie: u.cookie });
    expect(inc.data.length).toBeGreaterThan(0);
    expect(inc.data.every((x: any) => x.keyword.includes("price"))).toBe(true);
  });

  it("validates input and requires a signed-in user", async () => {
    stubUpstream("ok");
    const u = await signUp();
    expect((await call("GET", "/keywords/ideas/dataset?q=shoes")).status).toBe(401);
    expect((await ideas(u.cookie, "q=%20")).status).toBe(422);
    expect((await ideas(u.cookie, "q=!!!")).status).toBe(422);
    expect((await ideas(u.cookie, "q=shoes&country=ZZ")).status).toBe(422);
    expect((await ideas(u.cookie, `q=${"a".repeat(120)}`)).status).toBe(422);
    expect((await call("GET", "/keywords/ideas?q=shoes&sort=password:desc", { cookie: u.cookie })).status).toBe(422);
    expect(upstreamCalls).toHaveLength(0);
  });
});

describe("tracking visible to administrators only", () => {
  it("lists searches, provider calls and providers by permission, and audits provider changes", async () => {
    stubUpstream("ok");
    const u = await signUp();
    await ideas(u.cookie, "q=admin%20probe");
    for (const path of ["/admin/searches", "/admin/provider-requests", "/admin/providers"]) expect((await call("GET", path, { cookie: u.cookie })).status).toBe(403);
    expect((await call("PATCH", "/admin/providers/live-suggest", { cookie: u.cookie, body: { enabled: false } })).status).toBe(403);

    const admin = await signUp();
    await assignRole(admin.userId, "admin");
    const searches = await call("GET", "/admin/searches", { cookie: admin.cookie });
    expect(searches.data[0]).toMatchObject({ keyword: "admin probe", email: u.email });
    expect(searches.data[0].params.provider).toBe("live-suggest");
    const reqs = await call("GET", "/admin/provider-requests?status=success", { cookie: admin.cookie });
    expect(reqs.data.some((x: any) => x.provider === "live-suggest" && x.userId === u.userId)).toBe(true);
    const provs = await call("GET", "/admin/providers", { cookie: admin.cookie });
    expect(provs.data.map((p: any) => p.identifier)).toEqual(["live-suggest", "sim-alpha", "sim-beta", "mock"]);

    const off = await call("PATCH", "/admin/providers/live-suggest", { cookie: admin.cookie, body: { enabled: false } });
    expect(off.data).toMatchObject({ identifier: "live-suggest", enabled: false });
    expect((await ideas(u.cookie, "q=after%20disable")).meta.source.isMock).toBe(true);
    const logs = await db().select().from(schema.auditLogs).where(eq(schema.auditLogs.action, "provider.updated"));
    expect(logs.some((l) => l.actorId === admin.userId && l.targetId === "live-suggest")).toBe(true);
    expect((await call("PATCH", "/admin/providers/nope", { cookie: admin.cookie, body: { enabled: true } })).status).toBe(404);
  });
});
