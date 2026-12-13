import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { encrypt } from "../core/crypto";
import { err } from "../core/errors";
import { db, schema } from "../db/client";
import { accountCalls, dayStart, monthStart, readCredentials, routingFor, STRATEGIES, testAccount, type Strategy } from "./manager";
import { getPlugin } from "./registry";
import { CAPABILITIES, type Capability, type SettingField } from "./types";

type HealthRow = typeof schema.providerHealth.$inferSelect;
const FAILED = ["error", "timeout", "rate_limited"];

/** What the circuit is doing right now. "half_open" = the cooldown is over and the next call is a trial. */
function circuit(h: HealthRow | null | undefined) {
  if (!h) return "unknown";
  if (h.state !== "open") return "closed";
  return h.cooldownUntil && h.cooldownUntil > new Date() ? "open" : "half_open";
}
const WORST: string[] = ["open", "half_open", "closed", "unknown"];

async function providerRow(identifier: string) {
  const [row] = await db().select().from(schema.providers).where(eq(schema.providers.identifier, identifier));
  if (!row) throw err.notFound("Provider");
  return row;
}

async function stats(providerIds: string[], since: Date) {
  if (!providerIds.length) return new Map<string, { calls: number; success: number; cacheHits: number; failed: number; avgLatencyMs: number | null; p95LatencyMs: number | null; cost: number }>();
  const rows = await db().select({
    providerId: schema.providerRequests.providerId,
    calls: sql<number>`count(*)::int`,
    success: sql<number>`count(*) filter (where ${schema.providerRequests.status} = 'success')::int`,
    cacheHits: sql<number>`count(*) filter (where ${schema.providerRequests.status} = 'cache_hit')::int`,
    failed: sql<number>`count(*) filter (where ${schema.providerRequests.status} in ('error','timeout','rate_limited'))::int`,
    avgLatencyMs: sql<number | null>`round(avg(${schema.providerRequests.latencyMs}) filter (where ${schema.providerRequests.status} = 'success'))::int`,
    p95LatencyMs: sql<number | null>`round(percentile_cont(0.95) within group (order by ${schema.providerRequests.latencyMs}) filter (where ${schema.providerRequests.status} = 'success'))::int`,
    cost: sql<string>`coalesce(sum(${schema.providerRequests.cost}), 0)`,
  }).from(schema.providerRequests).where(and(inArray(schema.providerRequests.providerId, providerIds), gte(schema.providerRequests.createdAt, since))).groupBy(schema.providerRequests.providerId);
  return new Map(rows.map((r) => [r.providerId!, { ...r, cost: Number(r.cost) }]));
}
const EMPTY = { calls: 0, success: 0, cacheHits: 0, failed: 0, avgLatencyMs: null, p95LatencyMs: null, cost: 0 };

export async function listProviders() {
  const providers = await db().select({ p: schema.providers, pluginStatus: schema.plugins.status }).from(schema.providers).leftJoin(schema.plugins, eq(schema.plugins.id, schema.providers.pluginId)).orderBy(schema.providers.priority, schema.providers.identifier);
  const accounts = await db().select({ a: schema.providerAccounts, h: schema.providerHealth }).from(schema.providerAccounts).leftJoin(schema.providerHealth, eq(schema.providerHealth.accountId, schema.providerAccounts.id));
  const day = await stats(providers.map((x) => x.p.id), new Date(Date.now() - 86_400_000));
  return providers.map(({ p, pluginStatus }) => {
    const mine = accounts.filter((x) => x.a.providerId === p.id);
    const active = mine.filter((x) => x.a.status === "active");
    const states = active.map((x) => circuit(x.h));
    const m = getPlugin(p.identifier)?.manifest;
    const h = active.map((x) => x.h).filter((x): x is HealthRow => !!x);
    const latest = (k: "lastSuccessAt" | "lastFailureAt") => h.map((x) => x[k]).filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    return {
      identifier: p.identifier, name: p.name, description: m?.description ?? null, installed: !!m, pluginStatus, simulated: !!m?.simulated, authMethod: p.authMethod,
      capabilities: m?.capabilities ?? [], enabled: p.enabled, priority: p.priority, weight: p.weight, timeoutMs: p.timeoutMs, cacheTtlSec: p.cacheTtlSec, costPerRequest: Number(p.costPerRequest), countries: p.countries,
      accounts: mine.length, activeAccounts: active.length,
      // Without credentials an api-key provider cannot answer; shown so the reason is visible before it fails.
      needsCredentials: p.authMethod !== "none" && !active.some((x) => !!x.a.credentialsEnc),
      state: WORST.find((s) => (states as string[]).includes(s)) ?? "unknown",
      consecutiveFailures: Math.max(0, ...h.map((x) => x.consecutiveFailures)),
      lastSuccessAt: latest("lastSuccessAt"), lastFailureAt: latest("lastFailureAt"),
      lastError: h.filter((x) => x.lastError && x.lastFailureAt).sort((a, b) => b.lastFailureAt!.getTime() - a.lastFailureAt!.getTime())[0]?.lastError ?? null,
      avgLatencyMs: h.length && h.some((x) => x.avgLatencyMs != null) ? Math.round(h.reduce((s, x) => s + (x.avgLatencyMs ?? 0), 0) / h.filter((x) => x.avgLatencyMs != null).length) : null,
      last24h: day.get(p.id) ?? EMPTY,
    };
  });
}

function publicAccount(a: typeof schema.providerAccounts.$inferSelect, h: HealthRow | null, usedToday: number, usedThisMonth: number) {
  let keys: string[] = [];
  try { keys = Object.keys(readCredentials(a)); } catch { keys = []; }
  // Credentials are write-only: only which fields are filled in is ever returned.
  return {
    id: a.id, label: a.label, status: a.status, priority: a.priority, rateLimitPerMin: a.rateLimitPerMin, dailyQuota: a.dailyQuota, monthlyQuota: a.monthlyQuota, expiresAt: a.expiresAt,
    hasCredentials: !!a.credentialsEnc, credentialFields: keys, usedToday, usedThisMonth,
    state: circuit(h), consecutiveFailures: h?.consecutiveFailures ?? 0, cooldownUntil: h?.cooldownUntil ?? null, lastSuccessAt: h?.lastSuccessAt ?? null, lastFailureAt: h?.lastFailureAt ?? null, lastError: h?.lastError ?? null, avgLatencyMs: h?.avgLatencyMs ?? null,
  };
}

export async function getProvider(identifier: string) {
  const p = await providerRow(identifier);
  const m = getPlugin(identifier)?.manifest;
  const [summary] = (await listProviders()).filter((x) => x.identifier === identifier);
  const rows = await db().select({ a: schema.providerAccounts, h: schema.providerHealth }).from(schema.providerAccounts).leftJoin(schema.providerHealth, eq(schema.providerHealth.accountId, schema.providerAccounts.id)).where(eq(schema.providerAccounts.providerId, p.id)).orderBy(schema.providerAccounts.priority, schema.providerAccounts.createdAt);
  const today = dayStart();
  const month = monthStart();
  const accounts = await Promise.all(rows.map(async ({ a, h }) => publicAccount(a, h, await accountCalls(a.id, today), await accountCalls(a.id, month))));
  const week = await stats([p.id], new Date(Date.now() - 7 * 86_400_000));
  const errors = await db().select({ status: schema.providerRequests.status, errorCode: schema.providerRequests.errorCode, tool: schema.providerRequests.tool, latencyMs: schema.providerRequests.latencyMs, createdAt: schema.providerRequests.createdAt })
    .from(schema.providerRequests).where(and(eq(schema.providerRequests.providerId, p.id), inArray(schema.providerRequests.status, FAILED))).orderBy(desc(schema.providerRequests.createdAt)).limit(8);
  return {
    ...summary, retryPolicy: p.retryPolicy, settings: { ...Object.fromEntries((m?.settingsFields ?? []).map((f) => [f.key, f.default])), ...p.settings },
    settingsFields: m?.settingsFields ?? [], credentialFields: m?.credentialFields ?? [], version: m?.version ?? null,
    accounts, last7d: week.get(p.id) ?? EMPTY, recentErrors: errors,
  };
}

function checkSettings(fields: SettingField[], input: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const [key, value] of Object.entries(input)) {
    const f = fields.find((x) => x.key === key);
    if (!f) errors[`settings.${key}`] = "This provider has no such setting.";
    else if (f.type === "number") {
      if (typeof value !== "number" || !Number.isFinite(value) || (f.min != null && value < f.min) || (f.max != null && value > f.max)) errors[`settings.${key}`] = `Enter a number from ${f.min ?? "any"} to ${f.max ?? "any"}.`;
      else out[key] = value;
    } else if (f.type === "boolean") {
      if (typeof value !== "boolean") errors[`settings.${key}`] = "Choose on or off.";
      else out[key] = value;
    } else if (!f.options?.some((o) => o.value === value)) errors[`settings.${key}`] = "Choose one of the listed options.";
    else out[key] = value;
  }
  if (Object.keys(errors).length) throw err.validation(errors);
  return out;
}

export interface ProviderPatch {
  enabled?: boolean; priority?: number; weight?: number; timeoutMs?: number; cacheTtlSec?: number; costPerRequest?: number;
  countries?: string[]; retryPolicy?: { maxAttempts: number; baseDelayMs: number }; settings?: Record<string, unknown>;
}
export async function updateProvider(identifier: string, patch: ProviderPatch) {
  const p = await providerRow(identifier);
  const { settings, costPerRequest, countries, ...rest } = patch;
  const set: Partial<typeof schema.providers.$inferInsert> = { ...rest, updatedAt: new Date() };
  if (settings) set.settings = { ...p.settings, ...checkSettings(getPlugin(identifier)?.manifest.settingsFields ?? [], settings) };
  if (costPerRequest !== undefined) set.costPerRequest = costPerRequest.toFixed(6);
  if (countries) set.countries = [...new Set(countries.map((c) => c.toUpperCase()))];
  const [row] = await db().update(schema.providers).set(set).where(eq(schema.providers.id, p.id)).returning({ identifier: schema.providers.identifier, enabled: schema.providers.enabled, priority: schema.providers.priority });
  return row;
}

export interface AccountInput {
  label?: string; status?: "active" | "paused"; priority?: number; rateLimitPerMin?: number | null; dailyQuota?: number | null; monthlyQuota?: number | null; expiresAt?: Date | null;
  /** Replaces the stored credentials. `null` removes them. Omitted = unchanged. */
  credentials?: Record<string, string> | null;
}
function sealCredentials(identifier: string, credentials: Record<string, string> | null | undefined) {
  if (credentials === undefined) return undefined;
  if (credentials === null) return null;
  const allowed = getPlugin(identifier)?.manifest.credentialFields ?? [];
  const errors: Record<string, string> = {};
  for (const k of Object.keys(credentials)) if (!allowed.some((f) => f.key === k)) errors[`credentials.${k}`] = "This provider does not use this field.";
  for (const f of allowed) if (!credentials[f.key]?.trim()) errors[`credentials.${f.key}`] = `Enter the ${f.label.toLowerCase()}.`;
  if (!allowed.length) errors.credentials = "This provider does not use credentials.";
  if (Object.keys(errors).length) throw err.validation(errors);
  return encrypt(JSON.stringify(Object.fromEntries(allowed.map((f) => [f.key, credentials[f.key].trim()]))));
}
async function accountRow(identifier: string, accountId: string) {
  const p = await providerRow(identifier);
  const [a] = await db().select().from(schema.providerAccounts).where(and(eq(schema.providerAccounts.id, accountId), eq(schema.providerAccounts.providerId, p.id)));
  if (!a) throw err.notFound("Provider account");
  return { p, a };
}
export async function createAccount(identifier: string, input: AccountInput & { label: string }) {
  const p = await providerRow(identifier);
  if (input.expiresAt && input.expiresAt <= new Date()) throw err.validation({ expiresAt: "The date must be in the future." });
  const { credentials, ...rest } = input;
  const [a] = await db().insert(schema.providerAccounts).values({ providerId: p.id, ...rest, credentialsEnc: sealCredentials(identifier, credentials) ?? null }).returning();
  return publicAccount(a, null, 0, 0);
}
export async function updateAccount(identifier: string, accountId: string, input: AccountInput) {
  const { a } = await accountRow(identifier, accountId);
  const { credentials, ...rest } = input;
  const sealed = sealCredentials(identifier, credentials);
  const [row] = await db().update(schema.providerAccounts).set({ ...rest, ...(sealed !== undefined ? { credentialsEnc: sealed } : {}), updatedAt: new Date() }).where(eq(schema.providerAccounts.id, a.id)).returning();
  // New credentials deserve a fresh start: a circuit opened by the old ones is closed.
  if (sealed !== undefined) await db().delete(schema.providerHealth).where(eq(schema.providerHealth.accountId, a.id));
  return publicAccount(row, null, 0, 0);
}
export async function deleteAccount(identifier: string, accountId: string) {
  const { p, a } = await accountRow(identifier, accountId);
  const [{ n }] = await db().select({ n: sql<number>`count(*)::int` }).from(schema.providerAccounts).where(eq(schema.providerAccounts.providerId, p.id));
  if (n <= 1) throw err.conflict("A provider needs at least one account. Disable the provider instead.");
  await db().delete(schema.providerAccounts).where(eq(schema.providerAccounts.id, a.id));
}

export async function testProvider(identifier: string, accountId: string | undefined, userId: string) {
  const p = await providerRow(identifier);
  const accounts = await db().select().from(schema.providerAccounts).where(eq(schema.providerAccounts.providerId, p.id)).orderBy(schema.providerAccounts.priority, schema.providerAccounts.createdAt);
  const a = accountId ? accounts.find((x) => x.id === accountId) : (accounts.find((x) => x.status === "active") ?? accounts[0]);
  if (!a) throw err.notFound("Provider account");
  return { account: a.label, ...(await testAccount(p, a, userId)) };
}
/** Closes the circuit of every account of a provider so the next request tries it again. */
export async function resetCircuit(identifier: string) {
  const p = await providerRow(identifier);
  const ids = (await db().select({ id: schema.providerAccounts.id }).from(schema.providerAccounts).where(eq(schema.providerAccounts.providerId, p.id))).map((x) => x.id);
  if (ids.length) await db().update(schema.providerHealth).set({ state: "closed", consecutiveFailures: 0, cooldownUntil: null, updatedAt: new Date() }).where(inArray(schema.providerHealth.accountId, ids));
}

export async function listRouting() {
  const all = await db().select({ id: schema.providers.id, identifier: schema.providers.identifier, name: schema.providers.name, enabled: schema.providers.enabled, capability: schema.providerCapabilities.capability })
    .from(schema.providers).innerJoin(schema.providerCapabilities, eq(schema.providerCapabilities.providerId, schema.providers.id)).orderBy(schema.providers.priority);
  return Promise.all(CAPABILITIES.map(async (capability) => {
    const r = await routingFor(capability);
    const providers = all.filter((p) => p.capability === capability);
    return { capability, strategy: r.strategy, maxAttempts: r.maxAttempts, manualProvider: providers.find((p) => p.id === r.manualProviderId)?.identifier ?? null, providers: providers.map((p) => ({ identifier: p.identifier, name: p.name, enabled: p.enabled })) };
  }));
}
export async function setRouting(capability: string, input: { strategy: Strategy; maxAttempts: number; manualProvider?: string | null }, userId: string) {
  if (!CAPABILITIES.includes(capability as Capability)) throw err.notFound("Capability");
  if (!STRATEGIES.includes(input.strategy)) throw err.validation({ strategy: "Unknown strategy." });
  let manualProviderId: string | null = null;
  if (input.strategy === "manual") {
    if (!input.manualProvider) throw err.validation({ manualProvider: "Choose the provider to use first." });
    const p = await providerRow(input.manualProvider);
    const [has] = await db().select().from(schema.providerCapabilities).where(and(eq(schema.providerCapabilities.providerId, p.id), eq(schema.providerCapabilities.capability, capability)));
    if (!has) throw err.validation({ manualProvider: "This provider does not offer this capability." });
    manualProviderId = p.id;
  }
  const values = { strategy: input.strategy, maxAttempts: input.maxAttempts, manualProviderId, updatedBy: userId, updatedAt: new Date() };
  await db().insert(schema.routingRules).values({ capability, ...values }).onConflictDoUpdate({ target: schema.routingRules.capability, set: values });
  return (await listRouting()).find((r) => r.capability === capability)!;
}
