import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, schema } from "../src/server/db/client";
import { assignRole } from "../src/server/permissions";
import { orderCandidates, type Candidate, type Routing } from "../src/server/providers/manager";
import { simulate } from "../src/server/providers/plugins/simulation";
import { ProviderError } from "../src/server/providers/types";
import { call, resetProviders, resetStoreBetweenTests, signUp } from "./helpers";

resetStoreBetweenTests();

let upstream = 0;
function stubUpstream(mode: "ok" | "throttled" | "down" = "ok") {
  upstream = 0;
  vi.stubGlobal("fetch", async (url: string | URL) => {
    upstream++;
    if (mode === "throttled") return new Response("slow down", { status: 429 });
    if (mode === "down") return new Response("oops", { status: 500 });
    const q = new URL(String(url)).searchParams.get("q")!.trim();
    return new Response(JSON.stringify([q, [q, `${q} guide`, `best ${q}`]]), { status: 200 });
  });
}
beforeEach(resetProviders);
afterEach(() => vi.unstubAllGlobals());

async function admin() {
  const u = await signUp();
  await assignRole(u.userId, "super_admin");
  // Staff are not limited by the starter plan in these tests.
  const [def] = await db().select().from(schema.limitDefinitions).where(eq(schema.limitDefinitions.key, "keyword.searches"));
  await db().insert(schema.userLimitOverrides).values({ userId: u.userId, limitId: def.id, value: null });
  return u;
}
let n = 0;
const search = (cookie: string, country = "US") => call("GET", `/keywords/ideas/dataset?q=${encodeURIComponent(`routing seed ${Date.now()} ${++n}`)}&country=${country}`, { cookie });
const patch = (cookie: string, id: string, body: unknown) => call("PATCH", `/admin/providers/${id}`, { cookie, body });
const detail = async (cookie: string, id: string) => (await call("GET", `/admin/providers/${id}`, { cookie })).data;
const attempts = () => db().select({ provider: schema.providers.identifier, status: schema.providerRequests.status, code: schema.providerRequests.errorCode, attempt: schema.providerRequests.attempt, isFallback: schema.providerRequests.isFallback, tool: schema.providerRequests.tool })
  .from(schema.providerRequests).leftJoin(schema.providers, eq(schema.providers.id, schema.providerRequests.providerId)).orderBy(schema.providerRequests.createdAt, schema.providerRequests.attempt);
/** Only the three sample-data providers are in play, so no test here depends on the stubbed network. */
async function sampleOnly(cookie: string) {
  await patch(cookie, "live-suggest", { enabled: false });
  await patch(cookie, "sim-alpha", { enabled: true });
  await patch(cookie, "sim-beta", { enabled: true });
  const a = await detail(cookie, "sim-alpha");
  await call("PATCH", `/admin/providers/sim-alpha/accounts/${a.accounts[0].id}`, { cookie, body: { credentials: { apiKey: "sim_valid_key_123" } } });
}

describe("simulated providers", () => {
  it("are installed switched off and always labelled as sample data", async () => {
    const a = await admin();
    const list = (await call("GET", "/admin/providers", { cookie: a.cookie })).data;
    const sims = list.filter((p: any) => p.identifier.startsWith("sim-"));
    expect(sims).toHaveLength(2);
    expect(sims.every((p: any) => p.enabled === false && p.simulated === true)).toBe(true);
    expect(list.find((p: any) => p.identifier === "sim-alpha")).toMatchObject({ authMethod: "api_key", needsCredentials: true });
    await sampleOnly(a.cookie);
    const r = await search(a.cookie);
    expect(r.meta.source).toMatchObject({ providerId: "sim-alpha", isMock: true });
  });
  it("simulate delay and each kind of failure on demand", async () => {
    const ctx = (settings: Record<string, unknown>, ms = 1000) => ({ settings, credentials: {}, signal: AbortSignal.timeout(ms) });
    await expect(simulate(ctx({ failureRate: 100, failureMode: "rate_limited" }))).rejects.toMatchObject({ code: "rate_limited" });
    await expect(simulate(ctx({ failureRate: 100, failureMode: "nonsense" }))).rejects.toMatchObject({ code: "upstream_error" });
    await expect(simulate(ctx({ failureRate: 50 }), () => 0.49)).rejects.toBeInstanceOf(ProviderError);
    await expect(simulate(ctx({ failureRate: 50 }), () => 0.5)).resolves.toBeUndefined();
    await expect(simulate(ctx({ latencyMs: 500 }, 20))).rejects.toMatchObject({ code: "timeout" });
    const t = Date.now();
    await simulate(ctx({ latencyMs: 60 }));
    expect(Date.now() - t).toBeGreaterThanOrEqual(55);
  });
});

describe("credentials", () => {
  it("are encrypted at rest, never returned, and never written to the audit log", async () => {
    const a = await admin();
    const secret = "sim_super_secret_value_42";
    const created = await call("POST", "/admin/providers/sim-alpha/accounts", { cookie: a.cookie, body: { label: "Team key", credentials: { apiKey: secret }, dailyQuota: 100 } });
    expect(created.status).toBe(201);
    expect(created.data).toMatchObject({ label: "Team key", hasCredentials: true, credentialFields: ["apiKey"], dailyQuota: 100 });
    expect(created.raw).not.toContain(secret);
    const [row] = await db().select().from(schema.providerAccounts).where(eq(schema.providerAccounts.id, created.data.id));
    expect(row.credentialsEnc).toMatch(/^v1\./);
    expect(row.credentialsEnc).not.toContain(secret);
    expect((await call("GET", "/admin/providers/sim-alpha", { cookie: a.cookie })).raw).not.toContain(secret);
    expect((await call("GET", "/admin/providers", { cookie: a.cookie })).raw).not.toContain(secret);
    const logs = await db().select().from(schema.auditLogs).where(eq(schema.auditLogs.action, "provider.account_created"));
    expect(JSON.stringify(logs)).not.toContain(secret);
    expect(logs.at(-1)!.meta).toMatchObject({ keyChange: "replaced" });
    // Removing credentials, and rules about which fields exist.
    expect((await call("PATCH", `/admin/providers/sim-alpha/accounts/${created.data.id}`, { cookie: a.cookie, body: { credentials: null } })).data.hasCredentials).toBe(false);
    expect((await call("POST", "/admin/providers/sim-alpha/accounts", { cookie: a.cookie, body: { label: "Bad", credentials: { password: "x" } } })).status).toBe(422);
    expect((await call("POST", "/admin/providers/mock/accounts", { cookie: a.cookie, body: { label: "Bad", credentials: { apiKey: "x" } } })).status).toBe(422);
    expect((await call("DELETE", `/admin/providers/sim-alpha/accounts/${created.data.id}`, { cookie: a.cookie })).status).toBe(200);
    const last = (await detail(a.cookie, "sim-alpha")).accounts;
    expect(last).toHaveLength(1);
    expect((await call("DELETE", `/admin/providers/sim-alpha/accounts/${last[0].id}`, { cookie: a.cookie })).status).toBe(409);
  });
  it("a missing or refused key fails over at once and opens that account's circuit", async () => {
    const a = await admin();
    await patch(a.cookie, "live-suggest", { enabled: false });
    await patch(a.cookie, "sim-alpha", { enabled: true });
    const r = await search(a.cookie);
    expect(r.meta.source.providerId).toBe("mock");
    expect(await attempts()).toEqual([
      expect.objectContaining({ provider: "sim-alpha", status: "error", code: "auth_failed", isFallback: false }),
      expect.objectContaining({ provider: "mock", status: "success", isFallback: true }),
    ]);
    expect(await detail(a.cookie, "sim-alpha")).toMatchObject({ state: "open" });
    // While the circuit is open the provider is not called at all.
    await search(a.cookie);
    expect((await attempts()).filter((x) => x.provider === "sim-alpha")).toHaveLength(1);
    // A wrong key is refused the same way; a right key works, and saving it closes the circuit.
    const acc = (await detail(a.cookie, "sim-alpha")).accounts[0];
    await call("PATCH", `/admin/providers/sim-alpha/accounts/${acc.id}`, { cookie: a.cookie, body: { credentials: { apiKey: "wrong" } } });
    expect((await search(a.cookie)).meta.source.providerId).toBe("mock");
    await call("PATCH", `/admin/providers/sim-alpha/accounts/${acc.id}`, { cookie: a.cookie, body: { credentials: { apiKey: "sim_ok" } } });
    expect((await search(a.cookie)).meta.source.providerId).toBe("sim-alpha");
  });
});

describe("failover", () => {
  it("retries a transient fault once on the same provider, then falls back", async () => {
    stubUpstream("down");
    const a = await admin();
    const r = await search(a.cookie);
    expect(r.meta.source.providerId).toBe("mock");
    const rows = await attempts();
    expect(rows.map((x) => [x.provider, x.status, x.attempt])).toEqual([["live-suggest", "error", 1], ["live-suggest", "error", 2], ["mock", "success", 3]]);
  });
  it("does not retry a rate limit on the same provider", async () => {
    stubUpstream("throttled");
    const a = await admin();
    await search(a.cookie);
    expect((await attempts()).map((x) => [x.provider, x.status])).toEqual([["live-suggest", "rate_limited"], ["mock", "success"]]);
  });
  it("stops after the configured number of providers", async () => {
    const a = await admin();
    await sampleOnly(a.cookie);
    for (const id of ["sim-alpha", "sim-beta"]) await patch(a.cookie, id, { settings: { failureRate: 100, failureMode: "rate_limited" } });
    expect((await call("PUT", "/admin/routing/keyword_ideas", { cookie: a.cookie, body: { strategy: "priority", maxAttempts: 2 } })).status).toBe(200);
    const r = await search(a.cookie);
    expect(r.status).toBe(503);
    expect((await attempts()).map((x) => x.provider)).toEqual(["sim-alpha", "sim-beta"]); // mock was never reached
    await call("PUT", "/admin/routing/keyword_ideas", { cookie: a.cookie, body: { strategy: "priority", maxAttempts: 3 } });
    expect((await search(a.cookie)).meta.source.providerId).toBe("mock");
  });
  it("opens the circuit after repeated failures, lets one trial through after the cooldown, and closes on success", async () => {
    const a = await admin();
    await sampleOnly(a.cookie);
    await patch(a.cookie, "sim-alpha", { settings: { failureRate: 100, failureMode: "rate_limited" } });
    for (let i = 0; i < 3; i++) await search(a.cookie);
    expect(await detail(a.cookie, "sim-alpha")).toMatchObject({ state: "open", consecutiveFailures: 3 });
    await search(a.cookie);
    expect((await attempts()).filter((x) => x.provider === "sim-alpha")).toHaveLength(3);
    // Cooldown over: the state reads half-open and the next call is a trial.
    await db().update(schema.providerHealth).set({ cooldownUntil: new Date(Date.now() - 1000) });
    expect((await detail(a.cookie, "sim-alpha")).state).toBe("half_open");
    await search(a.cookie); // trial fails: open again
    expect((await detail(a.cookie, "sim-alpha")).state).toBe("open");
    await db().update(schema.providerHealth).set({ cooldownUntil: new Date(Date.now() - 1000) });
    await patch(a.cookie, "sim-alpha", { settings: { failureRate: 0 } });
    expect((await search(a.cookie)).meta.source.providerId).toBe("sim-alpha");
    expect(await detail(a.cookie, "sim-alpha")).toMatchObject({ state: "closed", consecutiveFailures: 0 });
  });
  it("an admin can close an open circuit by hand", async () => {
    const a = await admin();
    await sampleOnly(a.cookie);
    await patch(a.cookie, "sim-alpha", { settings: { failureRate: 100, failureMode: "quota_exhausted" } });
    await search(a.cookie);
    expect((await detail(a.cookie, "sim-alpha")).state).toBe("open"); // quota faults open at once
    await patch(a.cookie, "sim-alpha", { settings: { failureRate: 0 } });
    expect((await call("POST", "/admin/providers/sim-alpha/reset-circuit", { cookie: a.cookie })).status).toBe(200);
    expect((await search(a.cookie)).meta.source.providerId).toBe("sim-alpha");
  });
  it("skips a provider that does not cover the country without marking it unhealthy", async () => {
    const a = await admin();
    await sampleOnly(a.cookie);
    await call("PUT", "/admin/routing/keyword_ideas", { cookie: a.cookie, body: { strategy: "manual", maxAttempts: 3, manualProvider: "sim-beta" } });
    expect((await search(a.cookie, "US")).meta.source.providerId).toBe("sim-beta");
    expect((await search(a.cookie, "DE")).meta.source.providerId).toBe("sim-alpha"); // sim-beta covers US, GB, IN only
    expect((await attempts()).filter((x) => x.status !== "success")).toHaveLength(0);
    expect((await patch(a.cookie, "sim-beta", { countries: ["de", "US"] })).status).toBe(200);
    expect((await search(a.cookie, "DE")).meta.source.providerId).toBe("sim-beta");
    expect((await patch(a.cookie, "sim-beta", { countries: ["Germany"] })).status).toBe(422);
  });
});

describe("account limits", () => {
  it("moves to the next account when one reaches its daily quota, then to the next provider", async () => {
    const a = await admin();
    await sampleOnly(a.cookie);
    const first = (await detail(a.cookie, "sim-alpha")).accounts[0];
    await call("PATCH", `/admin/providers/sim-alpha/accounts/${first.id}`, { cookie: a.cookie, body: { dailyQuota: 1, priority: 1 } });
    const second = await call("POST", "/admin/providers/sim-alpha/accounts", { cookie: a.cookie, body: { label: "Second", priority: 2, dailyQuota: 1, credentials: { apiKey: "sim_second" } } });
    const used = async () => (await detail(a.cookie, "sim-alpha")).accounts.map((x: any) => [x.label, x.usedToday]);
    expect((await search(a.cookie)).meta.source.providerId).toBe("sim-alpha");
    expect(await used()).toEqual([["default", 1], ["Second", 0]]);
    expect((await search(a.cookie)).meta.source.providerId).toBe("sim-alpha");
    expect(await used()).toEqual([["default", 1], ["Second", 1]]);
    expect((await search(a.cookie)).meta.source.providerId).toBe("sim-beta");
    // Reaching a quota we set ourselves is not a fault of the provider.
    expect((await detail(a.cookie, "sim-alpha")).state).toBe("closed");
    expect((await attempts()).every((x) => x.status === "success")).toBe(true);
    expect(second.status).toBe(201);
  });
  it("respects a per-minute rate limit, a paused account and an expired account", async () => {
    const a = await admin();
    await sampleOnly(a.cookie);
    const acc = (await detail(a.cookie, "sim-alpha")).accounts[0];
    await call("PATCH", `/admin/providers/sim-alpha/accounts/${acc.id}`, { cookie: a.cookie, body: { rateLimitPerMin: 2 } });
    const got = [];
    for (let i = 0; i < 3; i++) got.push((await search(a.cookie)).meta.source.providerId);
    expect(got).toEqual(["sim-alpha", "sim-alpha", "sim-beta"]);
    await call("PATCH", `/admin/providers/sim-alpha/accounts/${acc.id}`, { cookie: a.cookie, body: { rateLimitPerMin: null, status: "paused" } });
    expect((await search(a.cookie)).meta.source.providerId).toBe("sim-beta");
    await call("PATCH", `/admin/providers/sim-alpha/accounts/${acc.id}`, { cookie: a.cookie, body: { status: "active" } });
    await db().update(schema.providerAccounts).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.providerAccounts.id, acc.id));
    expect((await search(a.cookie)).meta.source.providerId).toBe("sim-beta");
    expect((await call("PATCH", `/admin/providers/sim-alpha/accounts/${acc.id}`, { cookie: a.cookie, body: { expiresAt: null } })).status).toBe(200);
    expect((await search(a.cookie)).meta.source.providerId).toBe("sim-alpha");
  });
});

describe("routing strategies", () => {
  const cand = (id: string, o: { priority?: number; weight?: number; cost?: string; latency?: number | null; quota?: number | null } = {}): Candidate => ({
    provider: { id, identifier: id, priority: o.priority ?? 100, weight: o.weight ?? 1, costPerRequest: o.cost ?? "0" } as Candidate["provider"],
    account: { id: `${id}-acct`, dailyQuota: o.quota === undefined ? null : o.quota } as Candidate["account"],
    health: o.latency == null ? null : ({ avgLatencyMs: o.latency } as Candidate["health"]),
  });
  const ids = async (list: Candidate[], routing: Partial<Routing>, random?: () => number) =>
    (await orderCandidates(list, { strategy: "priority", maxAttempts: 3, manualProviderId: null, ...routing }, "keyword_ideas", random)).map((c) => c.provider.id);
  const list = [cand("a", { priority: 1, weight: 1, cost: "0.5", latency: 300 }), cand("b", { priority: 2, weight: 8, cost: "0.1", latency: 50 }), cand("c", { priority: 3, weight: 1, cost: "0.3", latency: null })];

  it("orders by priority, cost, speed and manual choice", async () => {
    expect(await ids(list, { strategy: "priority" })).toEqual(["a", "b", "c"]);
    expect(await ids(list, { strategy: "lowest_cost" })).toEqual(["b", "c", "a"]);
    expect(await ids(list, { strategy: "fastest" })).toEqual(["b", "a", "c"]); // never-measured goes last
    expect(await ids(list, { strategy: "manual", manualProviderId: "c" })).toEqual(["c", "a", "b"]);
    expect(await ids(list, { strategy: "manual", manualProviderId: "gone" })).toEqual(["a", "b", "c"]);
  });
  it("rotates the starting provider with round robin", async () => {
    const seen = [];
    for (let i = 0; i < 4; i++) seen.push((await ids(list, { strategy: "round_robin" }))[0]);
    expect(seen).toEqual(["a", "b", "c", "a"]);
    expect(await ids(list, { strategy: "round_robin" })).toEqual(["b", "c", "a"]);
  });
  it("picks by weight", async () => {
    // Weights 1, 8, 1: the middle 80% of the range belongs to b.
    expect((await ids(list, { strategy: "weighted" }, () => 0.05))[0]).toBe("a");
    expect((await ids(list, { strategy: "weighted" }, () => 0.5))[0]).toBe("b");
    expect((await ids(list, { strategy: "weighted" }, () => 0.95))[0]).toBe("c");
    let b = 0;
    for (let i = 0; i < 400; i++) if ((await ids(list, { strategy: "weighted" }))[0] === "b") b++;
    expect(b).toBeGreaterThan(260);
    expect(b).toBeLessThan(370);
  });
  it("keeps the accounts of one provider together", async () => {
    const two = [cand("a", { priority: 1, cost: "0.5" }), { ...cand("a", { priority: 1, cost: "0.5" }), account: { id: "a-2", dailyQuota: null } as Candidate["account"] }, cand("b", { priority: 2, cost: "0.1" })];
    const out = await orderCandidates(two, { strategy: "lowest_cost", maxAttempts: 3, manualProviderId: null }, "keyword_ideas");
    expect(out.map((c) => c.account.id)).toEqual(["b-acct", "a-acct", "a-2"]);
  });
  it("applies a strategy chosen in the admin API to real requests", async () => {
    const a = await admin();
    await sampleOnly(a.cookie);
    expect((await search(a.cookie)).meta.source.providerId).toBe("sim-alpha"); // priority 50 before 60
    expect((await call("PUT", "/admin/routing/keyword_ideas", { cookie: a.cookie, body: { strategy: "lowest_cost", maxAttempts: 3 } })).data).toMatchObject({ strategy: "lowest_cost" });
    expect((await search(a.cookie)).meta.source.providerId).toBe("mock"); // costs nothing
    await patch(a.cookie, "mock", { costPerRequest: 1 });
    expect((await search(a.cookie)).meta.source.providerId).toBe("sim-beta");
    // Highest remaining quota: the provider with room left wins over one that is nearly used up.
    await call("PUT", "/admin/routing/keyword_ideas", { cookie: a.cookie, body: { strategy: "highest_quota", maxAttempts: 3 } });
    const acct = async (id: string) => (await detail(a.cookie, id)).accounts[0].id;
    await call("PATCH", `/admin/providers/sim-alpha/accounts/${await acct("sim-alpha")}`, { cookie: a.cookie, body: { dailyQuota: 50 } });
    await call("PATCH", `/admin/providers/sim-beta/accounts/${await acct("sim-beta")}`, { cookie: a.cookie, body: { dailyQuota: 5 } });
    await call("PATCH", `/admin/providers/mock/accounts/${await acct("mock")}`, { cookie: a.cookie, body: { dailyQuota: 2 } });
    expect((await search(a.cookie)).meta.source.providerId).toBe("sim-alpha");
    const routing = (await call("GET", "/admin/routing", { cookie: a.cookie })).data;
    expect(routing.find((r: any) => r.capability === "keyword_ideas")).toMatchObject({ strategy: "highest_quota", maxAttempts: 3 });
    expect((await call("PUT", "/admin/routing/keyword_ideas", { cookie: a.cookie, body: { strategy: "manual", maxAttempts: 3 } })).status).toBe(422);
    expect((await call("PUT", "/admin/routing/keyword_ideas", { cookie: a.cookie, body: { strategy: "random", maxAttempts: 3 } })).status).toBe(422);
    expect((await call("PUT", "/admin/routing/backlinks", { cookie: a.cookie, body: { strategy: "priority", maxAttempts: 3 } })).status).toBe(404);
    await db().update(schema.providerAccounts).set({ dailyQuota: null });
  });
});

describe("monitoring and configuration", () => {
  it("runs a health check that bypasses the cache and updates the circuit", async () => {
    stubUpstream();
    const a = await admin();
    const ok = await call("POST", "/admin/providers/live-suggest/test", { cookie: a.cookie, body: {} });
    expect(ok.data).toMatchObject({ ok: true, error: null, state: "closed" });
    expect(upstream).toBe(1); // one small request, not a full expansion
    await patch(a.cookie, "mock", { settings: { failureRate: 100, failureMode: "timeout" } });
    const bad = await call("POST", "/admin/providers/mock/test", { cookie: a.cookie, body: {} });
    expect(bad.data).toMatchObject({ ok: false });
    expect(bad.data.error).toContain("timeout");
    expect((await call("POST", "/admin/providers/sim-alpha/test", { cookie: a.cookie, body: {} })).data.error).toContain("auth_failed");
    expect((await attempts()).filter((x) => x.tool === "health_check")).toHaveLength(3);
    expect((await call("POST", "/admin/providers/nope/test", { cookie: a.cookie, body: {} })).status).toBe(404);
  });
  it("reports figures per provider", async () => {
    const a = await admin();
    await sampleOnly(a.cookie);
    await patch(a.cookie, "sim-alpha", { costPerRequest: 0.25 });
    await search(a.cookie); await search(a.cookie);
    await patch(a.cookie, "sim-alpha", { settings: { failureRate: 100 } });
    await search(a.cookie);
    const d = await detail(a.cookie, "sim-alpha");
    expect(d.last24h).toMatchObject({ success: 2, cost: 0.5 });
    expect(d.last24h.failed).toBeGreaterThanOrEqual(1);
    expect(d.last7d.calls).toBe(d.last24h.calls);
    expect(d.recentErrors[0]).toMatchObject({ errorCode: "upstream_error" });
    expect(d.settingsFields.map((f: any) => f.key)).toEqual(["latencyMs", "failureRate", "failureMode"]);
    expect(d.lastError).toContain("simulated failure");
  });
  it("validates configuration and settings against what the plugin declares", async () => {
    const a = await admin();
    expect((await patch(a.cookie, "mock", { settings: { failureRate: 150 } })).status).toBe(422);
    expect((await patch(a.cookie, "mock", { settings: { failureMode: "explode" } })).status).toBe(422);
    expect((await patch(a.cookie, "mock", { settings: { madeUp: 1 } })).status).toBe(422);
    expect((await patch(a.cookie, "live-suggest", { settings: { expand: "yes" } })).status).toBe(422);
    expect((await patch(a.cookie, "mock", { timeoutMs: 10 })).status).toBe(422);
    expect((await patch(a.cookie, "mock", { retryPolicy: { maxAttempts: 9, baseDelayMs: 0 } })).status).toBe(422);
    expect((await patch(a.cookie, "mock", { settings: { latencyMs: 5 }, weight: 4, timeoutMs: 3000, cacheTtlSec: 60, retryPolicy: { maxAttempts: 1, baseDelayMs: 0 } })).status).toBe(200);
    expect(await detail(a.cookie, "mock")).toMatchObject({ weight: 4, timeoutMs: 3000, cacheTtlSec: 60, settings: { latencyMs: 5, failureRate: 0 }, retryPolicy: { maxAttempts: 1 } });
  });
  it("a simulated timeout is cut off by the provider's time limit", async () => {
    const a = await admin();
    await patch(a.cookie, "live-suggest", { enabled: false });
    await patch(a.cookie, "sim-beta", { enabled: true, timeoutMs: 500, settings: { latencyMs: 3000 }, retryPolicy: { maxAttempts: 1, baseDelayMs: 0 } });
    const t = Date.now();
    const r = await search(a.cookie);
    expect(Date.now() - t).toBeLessThan(2500);
    expect(r.meta.source.providerId).toBe("mock");
    expect((await attempts())[0]).toMatchObject({ provider: "sim-beta", status: "timeout" });
  });
  it("keeps every provider admin endpoint behind its permission", async () => {
    const u = await signUp();
    const analyst = await signUp();
    await assignRole(analyst.userId, "analyst"); // providers.read only
    const acc = (await db().select().from(schema.providerAccounts))[0].id;
    const writes: [string, string, unknown][] = [
      ["PATCH", "/admin/providers/mock", { enabled: false }], ["POST", "/admin/providers/mock/test", {}], ["POST", "/admin/providers/mock/reset-circuit", undefined],
      ["POST", "/admin/providers/sim-alpha/accounts", { label: "x" }], ["PATCH", `/admin/providers/mock/accounts/${acc}`, { priority: 5 }], ["DELETE", `/admin/providers/mock/accounts/${acc}`, undefined],
      ["PUT", "/admin/routing/keyword_ideas", { strategy: "priority", maxAttempts: 1 }],
    ];
    for (const [m, p, body] of writes) {
      expect((await call(m, p, { cookie: analyst.cookie, body })).status, `${m} ${p} analyst`).toBe(403);
      expect((await call(m, p, { cookie: u.cookie, body })).status, `${m} ${p} user`).toBe(403);
      expect((await call(m, p, { body })).status, `${m} ${p} anonymous`).toBe(401);
    }
    for (const p of ["/admin/providers", "/admin/providers/mock", "/admin/routing"]) {
      expect((await call("GET", p, { cookie: analyst.cookie })).status).toBe(200);
      expect((await call("GET", p, { cookie: u.cookie })).status).toBe(403);
    }
  });
});
