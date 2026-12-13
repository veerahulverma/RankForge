import { createHash } from "node:crypto";
import { desc, eq, sql } from "drizzle-orm";
import { COUNTRIES } from "@/modules/keyword-research/constants";
import { normalizeSeed } from "@/modules/keyword-research/mock/generator";
import { runKeywordQuery } from "@/modules/keyword-research/query";
import type { KeywordQuery } from "@/modules/keyword-research/types";
import { err } from "../core/errors";
import { db, schema } from "../db/client";
import { hasProvider, keywordIdeasFromProviders } from "../providers/manager";
import { capFor, consume, refund } from "../billing/usage";
import { getSetting } from "../settings";
import { kv } from "../cache/store";

/** How long a repeated search counts as the same search. */
const SAME_SEARCH_WINDOW_SEC = 86_400;

const LANG: Record<string, string> = { English: "en", Hindi: "hi", Spanish: "es", French: "fr", German: "de", Portuguese: "pt", Japanese: "ja", Arabic: "ar" };

export function parseSeed(raw: string) {
  const seed = normalizeSeed(raw);
  if (!seed) throw err.validation({ q: "Enter a keyword." });
  if (seed.length > 80) throw err.validation({ q: "Keywords must be 80 characters or fewer." });
  return seed;
}
export function parseCountry(raw: string | undefined) {
  const c = (raw ?? "US").toUpperCase();
  if (!COUNTRIES.some((x) => x.code === c)) throw err.validation({ country: "Unsupported country." });
  return c;
}

/**
 * Every keyword lookup goes through here: it asks the provider layer for data and records the
 * search, so usage is tracked in one place whichever provider answered.
 */
export async function loadIdeas(userId: string, params: { q: string; country?: string; language?: string; tool?: string; track?: boolean; emailVerified?: boolean }) {
  const seed = parseSeed(params.q);
  const country = parseCountry(params.country);
  const language = LANG[params.language ?? "English"] ?? "en";
  if (params.emailVerified === false && (await getSetting("keywords.require_verified_email"))) throw err.forbidden("Confirm your email address to use keyword research.");

  // Re-opening a search the user already ran in the last 24 hours (another page, a filter, a reload) is the
  // same search, so it is not charged again. The marker is an atomic counter of its own, so clearing the
  // history, untracked calls and simultaneous requests cannot change what is charged.
  const chargeKey = `kwcharge:${userId}:${country}:${language}:${createHash("sha256").update(seed).digest("hex").slice(0, 32)}`;
  const billable = (await kv().incrWindow(chargeKey, SAME_SEARCH_WINDOW_SEC)).count === 1;
  let charge;
  try {
    charge = billable ? await consume(userId, "keyword.searches", 1, { keyword: seed, country }) : null;
  } catch (e) {
    await kv().del(chargeKey);
    throw e;
  }
  let result;
  try {
    result = await keywordIdeasFromProviders({ seed, country, language }, { userId, tool: params.tool ?? "keyword_ideas" });
  } catch (e) {
    if (charge) {
      await refund(userId, charge, "provider_failed");
      await kv().del(chargeKey);
    }
    throw e;
  }
  if (charge && result.cached && !charge.chargeOnCacheHit) await refund(userId, charge, "cache_hit");

  if (params.track !== false) {
    const cacheKey = createHash("sha256").update(JSON.stringify(["keyword_ideas", seed, country, language, result.source.providerId])).digest("hex");
    const [search] = await db()
      .insert(schema.keywordSearches)
      .values({ cacheKey, keyword: seed, country, language, providerIdentifier: result.source.providerId, resultCount: result.data.length, fetchedAt: new Date(result.fetchedAt) })
      .onConflictDoUpdate({ target: schema.keywordSearches.cacheKey, set: { resultCount: result.data.length, fetchedAt: new Date(result.fetchedAt) } })
      .returning({ id: schema.keywordSearches.id });
    await db().insert(schema.searchHistory).values({ userId, searchId: search.id, keyword: seed, country, tool: params.tool ?? "keyword_ideas", params: { language, cached: result.cached, provider: result.source.providerId, traceId: result.traceId } });
  }
  // Plan cap on rows per search. The provider's own order is kept, so the most relevant ideas stay.
  const cap = await capFor(userId, "keyword.results_per_search");
  const available = result.data.length;
  const data = typeof cap === "number" && available > cap ? result.data.slice(0, cap) : result.data;
  return { seed, country, ...result, data, available, cap: typeof cap === "number" ? cap : null };
}

export async function queryIdeas(userId: string, q: Omit<KeywordQuery, "seed" | "country"> & { q: string; country?: string; emailVerified?: boolean }) {
  const loaded = await loadIdeas(userId, { q: q.q, country: q.country, track: q.page === 1, emailVerified: q.emailVerified });
  const out = runKeywordQuery(loaded.data, { ...q, seed: loaded.seed, country: loaded.country }, loaded.source);
  return { ...out, cached: loaded.cached, fetchedAt: loaded.fetchedAt, available: loaded.available, cap: loaded.cap };
}

export async function capabilities() {
  return { keywordIdeas: await hasProvider("keyword_ideas"), serp: await hasProvider("serp") };
}

export async function listHistory(userId: string, limit = 20) {
  // Latest search per keyword + country.
  const rows = await db()
    .select({ keyword: schema.searchHistory.keyword, country: schema.searchHistory.country, lastAt: sql<string>`max(${schema.searchHistory.createdAt})`, times: sql<number>`count(*)::int` })
    .from(schema.searchHistory)
    .where(eq(schema.searchHistory.userId, userId))
    .groupBy(schema.searchHistory.keyword, schema.searchHistory.country)
    .orderBy(desc(sql`max(${schema.searchHistory.createdAt})`))
    .limit(limit);
  return rows;
}
export async function clearHistory(userId: string) {
  await db().delete(schema.searchHistory).where(eq(schema.searchHistory.userId, userId));
}

/* ── Admin views of the tracking data ── */
export async function adminSearches(page: number, pageSize: number) {
  const rows = await db()
    .select({ id: schema.searchHistory.id, keyword: schema.searchHistory.keyword, country: schema.searchHistory.country, tool: schema.searchHistory.tool, params: schema.searchHistory.params, createdAt: schema.searchHistory.createdAt, userId: schema.searchHistory.userId, email: schema.users.email })
    .from(schema.searchHistory)
    .innerJoin(schema.users, eq(schema.users.id, schema.searchHistory.userId))
    .orderBy(desc(schema.searchHistory.createdAt))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  const [{ total }] = await db().select({ total: sql<number>`count(*)::int` }).from(schema.searchHistory);
  return { rows, total };
}
export async function adminProviderRequests(page: number, pageSize: number, status?: string) {
  const where = status ? eq(schema.providerRequests.status, status) : undefined;
  const rows = await db()
    .select({ id: schema.providerRequests.id, traceId: schema.providerRequests.traceId, provider: schema.providers.identifier, userId: schema.providerRequests.userId, tool: schema.providerRequests.tool, capability: schema.providerRequests.capability, status: schema.providerRequests.status, attempt: schema.providerRequests.attempt, isFallback: schema.providerRequests.isFallback, latencyMs: schema.providerRequests.latencyMs, errorCode: schema.providerRequests.errorCode, createdAt: schema.providerRequests.createdAt })
    .from(schema.providerRequests)
    .leftJoin(schema.providers, eq(schema.providers.id, schema.providerRequests.providerId))
    .where(where)
    .orderBy(desc(schema.providerRequests.createdAt))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  const [{ total }] = await db().select({ total: sql<number>`count(*)::int` }).from(schema.providerRequests).where(where);
  return { rows, total };
}
