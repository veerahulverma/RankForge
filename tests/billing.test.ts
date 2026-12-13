import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { consume, getUsage } from "../src/server/billing/usage";
import { db, schema } from "../src/server/db/client";
import { assignRole } from "../src/server/permissions";
import { call, resetProviders, resetStoreBetweenTests, signUp } from "./helpers";

resetStoreBetweenTests();

let upstream = 0;
function stubUpstream(mode: "ok" | "throttled" = "ok") {
  upstream = 0;
  vi.stubGlobal("fetch", async (url: string | URL) => {
    upstream++;
    if (mode === "throttled") return new Response("slow down", { status: 429 });
    const q = new URL(String(url)).searchParams.get("q")!.trim();
    return new Response(JSON.stringify([q, [q, `${q} guide`, `best ${q}`, `${q} price`, `${q} near me`, `cheap ${q}`]]), { status: 200 });
  });
}
async function staff(role = "super_admin") {
  const u = await signUp();
  await assignRole(u.userId, role);
  return u;
}
const search = (cookie: string, q: string) => call("GET", `/keywords/ideas/dataset?q=${encodeURIComponent(q)}&country=us`, { cookie });
const usageOf = async (cookie: string, key: string) => (await call("GET", "/me/usage", { cookie })).data.find((l: any) => l.key === key);

beforeEach(async () => {
  await resetProviders();
  await db().delete(schema.systemSettings);
});
afterEach(() => vi.unstubAllGlobals());

describe("starter data", () => {
  it("seeds editable plans and limits once, never as code constants", async () => {
    const admin = await staff();
    const plans = (await call("GET", "/admin/plans", { cookie: admin.cookie })).data;
    expect(plans.map((p: any) => p.slug)).toEqual(expect.arrayContaining(["free", "pro", "business"]));
    const free = plans.find((p: any) => p.slug === "free");
    expect(free.limits["keyword.searches"]).toBe(10);
    expect(plans.find((p: any) => p.slug === "business").limits["keyword.searches"]).toBeNull();
  });
  it("shows a new user the default plan's limits", async () => {
    const u = await signUp();
    const sub = (await call("GET", "/me/subscription", { cookie: u.cookie })).data;
    expect(sub).toMatchObject({ isDefault: true, billingSimulated: true, plan: { slug: "free" } });
    expect(await usageOf(u.cookie, "keyword.searches")).toMatchObject({ limit: 10, used: 0, remaining: 10, source: "plan", period: "day" });
  });
});

describe("usage limits on keyword research", () => {
  it("counts a new search, not a repeat of the same search", async () => {
    stubUpstream();
    const u = await signUp();
    expect((await search(u.cookie, "trail shoes")).status).toBe(200);
    expect((await search(u.cookie, "trail shoes")).status).toBe(200);
    expect((await usageOf(u.cookie, "keyword.searches")).used).toBe(1);
    await search(u.cookie, "road shoes");
    expect((await usageOf(u.cookie, "keyword.searches")).used).toBe(2);
  });
  it("refuses with 429 and reset details once the limit is used up, then works after an admin reset", async () => {
    stubUpstream();
    const admin = await staff();
    const u = await signUp();
    await call("PUT", `/admin/users/${u.userId}/overrides/keyword.searches`, { cookie: admin.cookie, body: { value: 2, reason: "test" } });
    expect((await search(u.cookie, "one")).status).toBe(200);
    expect((await search(u.cookie, "two")).status).toBe(200);
    const before = upstream;
    const blocked = await search(u.cookie, "three");
    expect(blocked.status).toBe(429);
    expect(blocked.error).toMatchObject({ code: "limit_exceeded" });
    expect(blocked.error!.details).toMatchObject({ limit: "keyword.searches" });
    expect(upstream).toBe(before); // nothing was sent upstream for the refused search
    expect((await search(u.cookie, "one")).status).toBe(200); // an earlier search can still be re-opened
    expect((await call("POST", `/admin/users/${u.userId}/usage-reset`, { cookie: admin.cookie, body: { limit: "keyword.searches" } })).status).toBe(200);
    expect((await search(u.cookie, "three")).status).toBe(200);
  });
  it("gives the unit back when every provider fails", async () => {
    stubUpstream("throttled");
    await db().update(schema.providers).set({ enabled: false }).where(eq(schema.providers.identifier, "mock"));
    const u = await signUp();
    expect((await search(u.cookie, "broken")).status).toBe(503);
    expect((await usageOf(u.cookie, "keyword.searches")).used).toBe(0);
  });
  it("counts a search served from cache by default, and stops counting when the limit is set to ignore cached answers", async () => {
    stubUpstream();
    const admin = await staff();
    const a = await signUp();
    const b = await signUp();
    await search(a.cookie, "shared seed");
    const r = await search(b.cookie, "shared seed");
    expect(r.meta.cached).toBe(true);
    expect((await usageOf(b.cookie, "keyword.searches")).used).toBe(1);
    expect((await call("PATCH", "/admin/limits/keyword.searches", { cookie: admin.cookie, body: { chargeOnCacheHit: false } })).status).toBe(200);
    const c = await signUp();
    expect((await search(c.cookie, "shared seed")).meta.cached).toBe(true);
    expect((await usageOf(c.cookie, "keyword.searches")).used).toBe(0);
    await call("PATCH", "/admin/limits/keyword.searches", { cookie: admin.cookie, body: { chargeOnCacheHit: true } });
  });
  it("cuts results to the per-search cap and says so", async () => {
    stubUpstream();
    const admin = await staff();
    const u = await signUp();
    await call("PUT", `/admin/users/${u.userId}/overrides/keyword.results_per_search`, { cookie: admin.cookie, body: { value: 5 } });
    const r = await search(u.cookie, "capped");
    expect(r.data).toHaveLength(5);
    expect(r.meta.cap).toBe(5);
    expect(r.meta.available).toBeGreaterThan(5);
  });
  it("never lets parallel requests take more than the limit", async () => {
    const u = await signUp();
    const results = await Promise.allSettled(Array.from({ length: 25 }, () => consume(u.userId, "keyword.searches", 1)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(10);
    expect((await getUsage(u.userId)).find((l) => l.key === "keyword.searches")).toMatchObject({ used: 10, remaining: 0 });
  });
  it("treats null as unlimited and an expired override as absent", async () => {
    const admin = await staff();
    const u = await signUp();
    await call("PUT", `/admin/users/${u.userId}/overrides/keyword.searches`, { cookie: admin.cookie, body: { value: null } });
    expect(await usageOf(u.cookie, "keyword.searches")).toMatchObject({ limit: null, remaining: null, source: "override" });
    await Promise.all(Array.from({ length: 30 }, () => consume(u.userId, "keyword.searches", 1)));
    await db().update(schema.userLimitOverrides).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.userLimitOverrides.userId, u.userId));
    expect(await usageOf(u.cookie, "keyword.searches")).toMatchObject({ limit: 10, source: "plan" });
    expect((await call("DELETE", `/admin/users/${u.userId}/overrides/keyword.searches`, { cookie: admin.cookie })).status).toBe(200);
  });
});

describe("plans and subscriptions", () => {
  it("switches plan with a simulated invoice and applies the new limits at once", async () => {
    const u = await signUp();
    const r = await call("POST", "/me/subscription", { cookie: u.cookie, body: { plan: "pro" } });
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ plan: { slug: "pro" }, isDefault: false, billingSimulated: true });
    expect(r.data.invoices[0]).toMatchObject({ status: "paid", totalCents: 4900 });
    expect(await usageOf(u.cookie, "keyword.searches")).toMatchObject({ limit: 300 });
    const [tx] = await db().select().from(schema.transactions).where(eq(schema.transactions.userId, u.userId));
    expect(tx.gateway).toBe("simulated");
    expect((await call("POST", "/me/subscription", { cookie: u.cookie, body: { plan: "pro" } })).status).toBe(409);
    expect((await call("POST", "/me/subscription", { cookie: u.cookie, body: { plan: "nope" } })).status).toBe(404);
  });
  it("keeps a cancelled plan until the period ends, then falls back to the default plan", async () => {
    const u = await signUp();
    await call("POST", "/me/subscription", { cookie: u.cookie, body: { plan: "pro" } });
    const c = await call("POST", "/me/subscription/cancel", { cookie: u.cookie });
    expect(c.data).toMatchObject({ cancelAtPeriodEnd: true, plan: { slug: "pro" } });
    await db().update(schema.subscriptions).set({ currentPeriodEnd: new Date(Date.now() - 60_000) }).where(eq(schema.subscriptions.userId, u.userId));
    const after = (await call("GET", "/me/subscription", { cookie: u.cookie })).data;
    expect(after).toMatchObject({ isDefault: true, plan: { slug: "free" } });
    const [s] = await db().select().from(schema.subscriptions).where(eq(schema.subscriptions.userId, u.userId));
    expect(s.status).toBe("expired");
    expect((await call("POST", "/me/subscription/cancel", { cookie: u.cookie })).status).toBe(409);
  });
  it("lets an admin create a plan, set its limits, assign it, and archive it", async () => {
    const admin = await staff();
    const u = await signUp();
    const slug = `team${Date.now()}`;
    const created = await call("POST", "/admin/plans", { cookie: admin.cookie, body: { slug, name: "Team", priceCents: 9900, isPublic: false } });
    expect(created.status).toBe(201);
    expect((await call("POST", "/admin/plans", { cookie: admin.cookie, body: { slug, name: "Team", priceCents: 1 } })).status).toBe(409);
    expect((await call("PUT", `/admin/plans/${slug}/limits`, { cookie: admin.cookie, body: { limits: { "keyword.searches": 42 } } })).status).toBe(200);
    expect((await call("PUT", `/admin/plans/${slug}/limits`, { cookie: admin.cookie, body: { limits: { "no.such.limit": 1 } } })).status).toBe(422);
    // Not public: users cannot see or pick it, an admin can assign it.
    expect((await call("GET", "/plans", { cookie: u.cookie })).data.some((p: any) => p.slug === slug)).toBe(false);
    expect((await call("POST", "/me/subscription", { cookie: u.cookie, body: { plan: slug } })).status).toBe(404);
    expect((await call("PUT", `/admin/users/${u.userId}/plan`, { cookie: admin.cookie, body: { plan: slug } })).status).toBe(200);
    expect(await usageOf(u.cookie, "keyword.searches")).toMatchObject({ limit: 42 });
    // A limit the plan does not list is not part of it.
    expect(await usageOf(u.cookie, "keyword.results_per_search")).toMatchObject({ limit: 0, source: "none" });
    expect(await db().select().from(schema.invoices).where(eq(schema.invoices.userId, u.userId))).toHaveLength(0);
    expect((await call("PATCH", `/admin/plans/${slug}`, { cookie: admin.cookie, body: { archived: true } })).status).toBe(200);
    expect((await call("PUT", `/admin/users/${u.userId}/plan`, { cookie: admin.cookie, body: { plan: null } })).status).toBe(200);
    expect((await call("GET", "/me/subscription", { cookie: u.cookie })).data.plan.slug).toBe("free");
    expect((await call("PUT", `/admin/users/${u.userId}/plan`, { cookie: admin.cookie, body: { plan: slug } })).status).toBe(422);
  });
  it("defines a brand-new limit at runtime and enforces it", async () => {
    const admin = await staff();
    const u = await signUp();
    const key = `export.rows${Date.now()}`;
    expect((await call("POST", "/admin/limits", { cookie: admin.cookie, body: { key, name: "Export rows", unit: "rows", period: "month" } })).status).toBe(201);
    await call("PUT", "/admin/plans/free/limits", { cookie: admin.cookie, body: { limits: { "keyword.searches": 10, "keyword.results_per_search": 100, [key]: 50 } } });
    await consume(u.userId, key, 40);
    await expect(consume(u.userId, key, 20)).rejects.toMatchObject({ code: "limit_exceeded" });
    expect(await usageOf(u.cookie, key)).toMatchObject({ used: 40, remaining: 10, unit: "rows" });
    expect((await call("PATCH", `/admin/limits/${key}`, { cookie: admin.cookie, body: { enabled: false } })).status).toBe(200);
    await consume(u.userId, key, 500); // disabled limits are not enforced
    expect((await call("DELETE", `/admin/limits/${key}`, { cookie: admin.cookie })).status).toBe(200);
    expect(await usageOf(u.cookie, key)).toBeUndefined();
    await call("PUT", "/admin/plans/free/limits", { cookie: admin.cookie, body: { limits: { "keyword.searches": 10, "keyword.results_per_search": 100 } } });
  });
});

describe("system settings", () => {
  it("closes registration when the setting is off", async () => {
    const admin = await staff();
    expect((await call("PUT", "/admin/settings/registration.enabled", { cookie: admin.cookie, body: { value: false } })).status).toBe(200);
    const r = await call("POST", "/auth/register", { body: { name: "Late", email: `late${Date.now()}@example.test`, password: "Correct-Horse-42" } });
    expect(r.status).toBe(403);
    await call("PUT", "/admin/settings/registration.enabled", { cookie: admin.cookie, body: { value: true } });
    await signUp();
  });
  it("only accepts an active plan as the default plan, and rejects unknown keys and wrong types", async () => {
    const admin = await staff();
    expect((await call("PUT", "/admin/settings/billing.default_plan", { cookie: admin.cookie, body: { value: "ghost" } })).status).toBe(422);
    expect((await call("PUT", "/admin/settings/registration.enabled", { cookie: admin.cookie, body: { value: "yes" } })).status).toBe(422);
    expect((await call("PUT", "/admin/settings/made.up", { cookie: admin.cookie, body: { value: true } })).status).toBe(404);
    expect((await call("PUT", "/admin/settings/billing.default_plan", { cookie: admin.cookie, body: { value: "pro" } })).status).toBe(200);
    const u = await signUp();
    expect((await call("GET", "/me/subscription", { cookie: u.cookie })).data.plan.slug).toBe("pro");
  });
  it("can require a verified email for keyword research", async () => {
    stubUpstream();
    const admin = await staff();
    const u = await signUp();
    await call("PUT", "/admin/settings/keywords.require_verified_email", { cookie: admin.cookie, body: { value: true } });
    const r = await search(u.cookie, "needs verify");
    expect(r.status).toBe(403);
    expect((await usageOf(u.cookie, "keyword.searches")).used).toBe(0);
    await db().update(schema.users).set({ emailVerifiedAt: new Date() }).where(eq(schema.users.id, u.userId));
    expect((await search(u.cookie, "needs verify")).status).toBe(200);
  });
});

describe("plugins", () => {
  it("skips a provider whose plugin is deactivated and uses it again once reactivated", async () => {
    stubUpstream();
    const admin = await staff();
    const u = await signUp();
    const list = (await call("GET", "/admin/plugins", { cookie: admin.cookie })).data;
    expect(list.map((p: any) => p.id)).toEqual(expect.arrayContaining(["provider:live-suggest", "provider:mock"]));
    expect((await call("PATCH", "/admin/plugins/provider:live-suggest", { cookie: admin.cookie, body: { status: "inactive" } })).status).toBe(200);
    const r = await search(u.cookie, "plugin off");
    expect(r.meta.source).toMatchObject({ providerId: "mock", isMock: true });
    expect(upstream).toBe(0);
    await call("PATCH", "/admin/plugins/provider:live-suggest", { cookie: admin.cookie, body: { status: "active" } });
    expect((await search(u.cookie, "plugin on")).meta.source.providerId).toBe("live-suggest");
    expect((await call("PATCH", "/admin/plugins/provider:ghost", { cookie: admin.cookie, body: { status: "inactive" } })).status).toBe(404);
    const logged = await db().select().from(schema.auditLogs).where(and(eq(schema.auditLogs.actorId, admin.userId), eq(schema.auditLogs.action, "plugin.deactivated")));
    expect(logged.length).toBe(1);
  });
});
