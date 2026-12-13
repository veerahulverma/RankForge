import { createHash, randomUUID } from "node:crypto";
import { and, asc, eq, gte, sql } from "drizzle-orm";
import type { DataSource, KeywordRow } from "@/modules/keyword-research/types";
import { cached } from "../cache";
import { kv } from "../cache/store";
import { decrypt } from "../core/crypto";
import { AppError, err } from "../core/errors";
import { logger } from "../core/logger";
import { db, schema } from "../db/client";
import { getPlugin } from "./registry";
import { ProviderError, type Capability, type KeywordIdeasInput, type ProviderContext, type ProviderErrorCode, type ProviderPlugin } from "./types";

const FAILURES_TO_OPEN = 3;
const COOLDOWN_MS = 60_000;
/** Faults that will not fix themselves in a minute open the circuit at once, for longer. */
const LONG_COOLDOWN_MS: Partial<Record<ProviderErrorCode, number>> = { auth_failed: 10 * 60_000, quota_exhausted: 5 * 60_000 };
/** Worth one more try on the same provider before moving on. */
const TRANSIENT: ProviderErrorCode[] = ["timeout", "upstream_error"];
/** Not the provider's fault: no mark against its health. */
const NO_FAULT: ProviderErrorCode[] = ["unsupported"];

import { ROUTING_STRATEGIES as STRATEGIES } from "@/modules/platform/constants";
export { STRATEGIES };
export type Strategy = (typeof STRATEGIES)[number];

export interface ProviderResult<T> {
  data: T;
  source: DataSource;
  cached: boolean;
  fetchedAt: string;
  isFallback: boolean;
  traceId: string;
}
type ProviderRow = typeof schema.providers.$inferSelect;
type AccountRow = typeof schema.providerAccounts.$inferSelect;
type HealthRow = typeof schema.providerHealth.$inferSelect;
export interface Candidate {
  provider: ProviderRow;
  account: AccountRow;
  health: HealthRow | null;
}
export interface Routing { strategy: Strategy; maxAttempts: number; manualProviderId: string | null }

export async function routingFor(capability: Capability): Promise<Routing> {
  const [row] = await db().select().from(schema.routingRules).where(eq(schema.routingRules.capability, capability));
  const strategy = STRATEGIES.find((s) => s === row?.strategy) ?? "priority";
  return { strategy, maxAttempts: row?.maxAttempts ?? 3, manualProviderId: row?.manualProviderId ?? null };
}

/** Every usable (provider, account) pair for a capability, best provider priority first, then account priority. */
async function candidates(capability: Capability, country?: string): Promise<Candidate[]> {
  const rows = await db()
    .select({ provider: schema.providers, account: schema.providerAccounts, health: schema.providerHealth })
    .from(schema.providers)
    .innerJoin(schema.providerCapabilities, and(eq(schema.providerCapabilities.providerId, schema.providers.id), eq(schema.providerCapabilities.capability, capability)))
    .innerJoin(schema.providerAccounts, and(eq(schema.providerAccounts.providerId, schema.providers.id), eq(schema.providerAccounts.status, "active")))
    .leftJoin(schema.providerHealth, eq(schema.providerHealth.accountId, schema.providerAccounts.id))
    .innerJoin(schema.plugins, and(eq(schema.plugins.id, schema.providers.pluginId), eq(schema.plugins.status, "active")))
    .where(eq(schema.providers.enabled, true))
    .orderBy(asc(schema.providers.priority), asc(schema.providers.identifier), asc(schema.providerAccounts.priority), asc(schema.providerAccounts.createdAt));
  const now = new Date();
  return rows.filter((r) => {
    if (!getPlugin(r.provider.identifier)) return false;
    if (r.account.expiresAt && r.account.expiresAt <= now) return false;
    // A provider that lists countries only serves those; an empty list means every country.
    if (country && r.provider.countries.length && !r.provider.countries.includes(country)) return false;
    return true;
  });
}

export const dayStart = () => new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
export const monthStart = () => new Date(new Date().toISOString().slice(0, 7) + "-01T00:00:00Z");
/** Billable calls (cache hits are free) an account has made since `since`. */
export async function accountCalls(accountId: string, since: Date) {
  const [r] = await db().select({ n: sql<number>`count(*)::int` }).from(schema.providerRequests)
    .where(and(eq(schema.providerRequests.accountId, accountId), eq(schema.providerRequests.status, "success"), gte(schema.providerRequests.createdAt, since)));
  return r.n;
}
/** Fraction of quota an account has left today; accounts without a daily quota count as fully free. */
async function quotaLeft(a: AccountRow) {
  if (a.dailyQuota == null) return Number.POSITIVE_INFINITY;
  return a.dailyQuota - (await accountCalls(a.id, dayStart()));
}

/**
 * Orders providers by the routing strategy. Accounts of one provider stay together in their own
 * priority order. `random` is injectable so the weighted strategy can be tested exactly.
 */
export async function orderCandidates(list: Candidate[], routing: Routing, capability: Capability, random: () => number = Math.random): Promise<Candidate[]> {
  const groups = new Map<string, Candidate[]>();
  for (const c of list) groups.set(c.provider.id, [...(groups.get(c.provider.id) ?? []), c]);
  let order = [...groups.values()]; // already in provider priority order
  const by = (score: (g: Candidate[]) => number) => order.map((g, i) => ({ g, i, s: score(g) })).sort((a, b) => a.s - b.s || a.i - b.i).map((x) => x.g);
  switch (routing.strategy) {
    case "round_robin": {
      if (order.length > 1) {
        const { count } = await kv().incrWindow(`rr:${capability}`, 7 * 86_400);
        const k = (count - 1) % order.length;
        order = [...order.slice(k), ...order.slice(0, k)];
      }
      break;
    }
    case "weighted": {
      // Weighted random order without replacement: heavier providers are more likely to come first.
      const pool = [...order];
      order = [];
      while (pool.length) {
        const total = pool.reduce((s, g) => s + Math.max(1, g[0].provider.weight), 0);
        let pick = random() * total;
        const i = pool.findIndex((g) => (pick -= Math.max(1, g[0].provider.weight)) < 0);
        order.push(...pool.splice(i < 0 ? pool.length - 1 : i, 1));
      }
      break;
    }
    case "lowest_cost":
      order = by((g) => Number(g[0].provider.costPerRequest));
      break;
    case "fastest":
      // Providers never measured go last, so a known-fast one is preferred over an unknown.
      order = by((g) => Math.min(...g.map((c) => c.health?.avgLatencyMs ?? Number.MAX_SAFE_INTEGER)));
      break;
    case "highest_quota": {
      const left = new Map<string, number>();
      for (const g of order) left.set(g[0].provider.id, Math.max(...(await Promise.all(g.map((c) => quotaLeft(c.account))))));
      order = by((g) => -Math.min(left.get(g[0].provider.id)!, Number.MAX_SAFE_INTEGER));
      break;
    }
    case "manual":
      order = by((g) => (g[0].provider.id === routing.manualProviderId ? 0 : 1));
      break;
    default:
      break;
  }
  return order.flat();
}

async function recordHealth(accountId: string, prev: HealthRow | null, ok: boolean, latencyMs: number, error?: { code: ProviderErrorCode; message: string }) {
  const now = new Date();
  const failures = ok ? 0 : (prev?.consecutiveFailures ?? 0) + 1;
  const long = error ? LONG_COOLDOWN_MS[error.code] : undefined;
  // A failed trial call after a cooldown (half-open) re-opens the circuit straight away.
  const open = !ok && (failures >= FAILURES_TO_OPEN || long !== undefined || prev?.state === "open");
  const values = {
    state: ok ? "closed" : open ? "open" : "closed",
    consecutiveFailures: failures,
    cooldownUntil: open ? new Date(now.getTime() + (long ?? COOLDOWN_MS)) : null,
    ...(ok ? { lastSuccessAt: now, avgLatencyMs: prev?.avgLatencyMs ? Math.round(prev.avgLatencyMs * 0.8 + latencyMs * 0.2) : latencyMs } : { lastFailureAt: now, lastError: `${error!.code}: ${error!.message}`.slice(0, 500) }),
    updatedAt: now,
  };
  await db().insert(schema.providerHealth).values({ accountId, ...values }).onConflictDoUpdate({ target: schema.providerHealth.accountId, set: values });
  return { accountId, ...values } as HealthRow;
}

/** The account's own limits (set by an admin to stay inside the provider's plan). Thrown inside the cache producer so cache hits never count. */
class AccountBusy extends Error {}
async function checkAccountLimits(a: AccountRow) {
  if (a.dailyQuota != null && (await accountCalls(a.id, dayStart())) >= a.dailyQuota) throw new AccountBusy("daily quota reached");
  if (a.monthlyQuota != null && (await accountCalls(a.id, monthStart())) >= a.monthlyQuota) throw new AccountBusy("monthly quota reached");
  if (a.rateLimitPerMin != null) {
    const { count } = await kv().incrWindow(`provacct:${a.id}`, 60);
    if (count > a.rateLimitPerMin) throw new AccountBusy("per-minute rate limit reached");
  }
}

export function readCredentials(a: Pick<AccountRow, "credentialsEnc">): Record<string, string> {
  if (!a.credentialsEnc) return {};
  try {
    const v: unknown = JSON.parse(decrypt(a.credentialsEnc));
    return v && typeof v === "object" ? (v as Record<string, string>) : {};
  } catch {
    throw new ProviderError("auth_failed", "stored credentials could not be read");
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const logStatus = (code: ProviderErrorCode) => (code === "timeout" ? "timeout" : code === "rate_limited" ? "rate_limited" : "error");

interface CallMeta { userId?: string; tool: string }

/**
 * Provider manager. For one capability it orders the usable providers by the routing strategy, serves
 * from cache when it can, retries a transient fault once on the same provider, falls back to the next
 * account or provider on failure, keeps a circuit breaker per account, respects each account's own
 * quota and rate limit, and writes one `provider_requests` row per attempt. Tools call this; they
 * never see a provider.
 */
async function callProviders<T>(
  capability: Capability,
  input: { country?: string },
  cacheParts: unknown[],
  run: (plugin: ProviderPlugin, ctx: ProviderContext) => Promise<T> | undefined,
  isEmpty: (value: T) => boolean,
  meta: CallMeta,
): Promise<ProviderResult<T>> {
  const traceId = randomUUID();
  const routing = await routingFor(capability);
  const list = await orderCandidates(await candidates(capability, input.country), routing, capability);
  const inputHash = createHash("sha256").update(JSON.stringify(cacheParts)).digest("hex").slice(0, 32);
  let attempt = 0;
  let tried = 0;
  for (const c of list) {
    const plugin = getPlugin(c.provider.identifier)!;
    const now = new Date();
    if (c.health?.state === "open" && c.health.cooldownUntil && c.health.cooldownUntil > now) continue; // circuit open
    // After the cooldown one trial call is let through (half-open); its result closes or re-opens the circuit.
    if (tried >= routing.maxAttempts) break;
    tried++;
    let health = c.health;
    const tries = Math.max(1, Math.min(5, c.provider.retryPolicy?.maxAttempts ?? 1));
    for (let n = 1; n <= tries; n++) {
      const started = Date.now();
      const log = (status: string, errorCode?: string) =>
        db().insert(schema.providerRequests).values({ traceId, providerId: c.provider.id, accountId: c.account.id, userId: meta.userId, tool: meta.tool, capability, status, attempt: ++attempt, isFallback: tried > 1, latencyMs: Date.now() - started, cost: status === "success" ? c.provider.costPerRequest : "0", errorCode });
      try {
        const out = await cached(`prov:${c.provider.identifier}:${capability}:${inputHash}`, c.provider.cacheTtlSec, async () => {
          await checkAccountLimits(c.account);
          const call = run(plugin, { signal: AbortSignal.timeout(c.provider.timeoutMs), settings: c.provider.settings, credentials: readCredentials(c.account) });
          if (!call) throw new ProviderError("unsupported", "operation not implemented by this provider");
          const value = await call;
          // "Nothing found" is a valid answer, not a provider fault: it is cached and never opens the circuit.
          return value;
        });
        await log(out.hit ? "cache_hit" : "success");
        if (!out.hit) await recordHealth(c.account.id, health, true, Date.now() - started);
        return { data: out.value, source: plugin.source, cached: out.hit, fetchedAt: out.storedAt, isFallback: tried > 1, traceId };
      } catch (e) {
        if (e instanceof AccountBusy) {
          tried--; // the account was never called: it does not use up a fallback attempt
          logger.info("provider account skipped", { traceId, provider: c.provider.identifier, account: c.account.label, reason: e.message });
          break;
        }
        const code: ProviderErrorCode = e instanceof ProviderError ? e.code : "upstream_error";
        const message = e instanceof Error ? e.message : String(e);
        if (code === "invalid_input") throw err.validation({ q: "This request cannot be processed. Check the keyword and try again." });
        await log(logStatus(code), code);
        if (!NO_FAULT.includes(code)) health = await recordHealth(c.account.id, health, false, Date.now() - started, { code, message });
        logger.warn("provider attempt failed", { traceId, provider: c.provider.identifier, account: c.account.label, capability, code, message });
        if (!TRANSIENT.includes(code) || n === tries || health?.state === "open") break;
        await sleep(Math.min(5000, (c.provider.retryPolicy?.baseDelayMs ?? 250) * 2 ** (n - 1)));
      }
    }
  }
  throw new AppError("provider_unavailable", "Keyword data is temporarily unavailable. Please try again in a minute.");
}

export function keywordIdeasFromProviders(input: KeywordIdeasInput, meta: CallMeta): Promise<ProviderResult<KeywordRow[]>> {
  return callProviders<KeywordRow[]>("keyword_ideas", input, [input.seed, input.country, input.language], (plugin, ctx) => plugin.keywordIdeas?.(input, ctx), (rows) => rows.length === 0, meta);
}

/** Whether any enabled provider offers a capability. Lets the UI say "not available" instead of failing. */
export async function hasProvider(capability: Capability) {
  return (await candidates(capability)).length > 0;
}

export interface TestResult { ok: boolean; latencyMs: number; error: string | null; state: string }
/** Admin-triggered health check of one account: a real call that skips the cache and updates the circuit. */
export async function testAccount(provider: ProviderRow, account: AccountRow, userId: string): Promise<TestResult> {
  const plugin = getPlugin(provider.identifier);
  if (!plugin) return { ok: false, latencyMs: 0, error: "The plugin for this provider is not installed.", state: "open" };
  const [prev] = await db().select().from(schema.providerHealth).where(eq(schema.providerHealth.accountId, account.id));
  const started = Date.now();
  const base = { traceId: randomUUID(), providerId: provider.id, accountId: account.id, userId, tool: "health_check", capability: plugin.manifest.capabilities[0] ?? "keyword_ideas" };
  try {
    const ctx: ProviderContext = { signal: AbortSignal.timeout(provider.timeoutMs), settings: provider.settings, credentials: readCredentials(account) };
    if (plugin.healthCheck) await plugin.healthCheck(ctx);
    else if (plugin.keywordIdeas) await plugin.keywordIdeas({ seed: "test", country: provider.countries[0] ?? "US", language: "en" }, ctx);
    const latencyMs = Date.now() - started;
    await db().insert(schema.providerRequests).values({ ...base, status: "success", latencyMs });
    const h = await recordHealth(account.id, prev ?? null, true, latencyMs);
    return { ok: true, latencyMs, error: null, state: h.state };
  } catch (e) {
    const code: ProviderErrorCode = e instanceof ProviderError ? e.code : "upstream_error";
    const message = e instanceof Error ? e.message : String(e);
    const latencyMs = Date.now() - started;
    await db().insert(schema.providerRequests).values({ ...base, status: logStatus(code), latencyMs, errorCode: code });
    const h = await recordHealth(account.id, prev ?? null, false, latencyMs, { code, message });
    return { ok: false, latencyMs, error: `${code}: ${message}`, state: h.state };
  }
}
