import { and, desc, eq, ilike, inArray, sql } from "drizzle-orm";
import type { KeywordRow } from "@/modules/keyword-research/types";
import { capFor } from "../billing/usage";
import { AppError, err } from "../core/errors";
import { db, schema, type DbOrTx } from "../db/client";
import { loadIdeas, parseCountry, parseSeed } from "./service";

const L = schema.keywordLists;
const I = schema.keywordListItems;

/** What is remembered about a keyword at the moment it is saved: the numbers, where they came from and when. */
export interface MetricSnapshot {
  intent?: string | null;
  volume?: number | null;
  difficulty?: number | null;
  cpc?: number | null;
  competition?: number | null;
  trendChange?: number | null;
  source?: { providerId: string; providerName: string; isMock: boolean };
  fetchedAt?: string;
  seed?: string;
}
function snapshot(row: KeywordRow, source: MetricSnapshot["source"], fetchedAt: string, seed: string): MetricSnapshot {
  return { intent: row.intent, volume: row.volume, difficulty: row.difficulty, cpc: row.cpc, competition: row.competition, trendChange: row.trendChange, source, fetchedAt, seed };
}

/**
 * Capacity limits are rows like every other limit: undefined = not defined (not enforced), null = unlimited.
 * The limit is read before the lock is taken and only compared inside it: a locked step must not need a
 * second database connection, or many waiting requests could use up the pool and block each other.
 */
function assertRoom(cap: number | null | undefined, key: string, current: number, adding: number, what: (cap: number) => string) {
  if (cap === undefined || cap === null) return;
  if (current + adding > cap) throw new AppError("limit_exceeded", what(cap), { limit: key, allowed: cap, used: current });
}
/**
 * Runs a "count, check the limit, insert" step with a per-owner lock held until it commits, so requests
 * arriving together cannot each see room and all insert. Others wait for the lock, then see the new count.
 */
function serialized<T>(scope: string, fn: (tx: DbOrTx) => Promise<T>): Promise<T> {
  return db().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${scope}, 0))`);
    return fn(tx);
  });
}
const like = (s: string) => `%${s.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
function nameTaken(e: unknown) {
  const c = e as { code?: string; cause?: { code?: string } };
  return c.code === "23505" || c.cause?.code === "23505";
}

async function own(userId: string, listId: string) {
  const [list] = await db().select().from(L).where(and(eq(L.id, listId), eq(L.userId, userId)));
  // Someone else's list looks the same as a missing one.
  if (!list) throw err.notFound("Keyword list");
  return list;
}

export async function listLists(userId: string) {
  return db()
    .select({ id: L.id, name: L.name, description: L.description, createdAt: L.createdAt, updatedAt: L.updatedAt, keywords: sql<number>`(select count(*)::int from keyword_list_items i where i.list_id = ${L.id})` })
    .from(L).where(eq(L.userId, userId)).orderBy(desc(L.updatedAt));
}
export async function createList(userId: string, input: { name: string; description?: string | null }) {
  const cap = await capFor(userId, "keyword.lists");
  try {
    return await serialized(`lists:${userId}`, async (tx) => {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(L).where(eq(L.userId, userId));
      assertRoom(cap, "keyword.lists", n, 1, (cap) => (cap === 0 ? "Your plan does not include keyword lists." : `Your plan allows ${cap} keyword ${cap === 1 ? "list" : "lists"}. Delete one or upgrade to add another.`));
      const [row] = await tx.insert(L).values({ userId, name: input.name, description: input.description ?? null }).returning();
      return { ...row, keywords: 0 };
    });
  } catch (e) {
    if (nameTaken(e)) throw err.conflict("You already have a list with this name.");
    throw e;
  }
}
export async function updateList(userId: string, listId: string, patch: { name?: string; description?: string | null }) {
  await own(userId, listId);
  try {
    const [row] = await db().update(L).set({ ...patch, updatedAt: new Date() }).where(eq(L.id, listId)).returning();
    return row;
  } catch (e) {
    if (nameTaken(e)) throw err.conflict("You already have a list with this name.");
    throw e;
  }
}
export async function deleteList(userId: string, listId: string) {
  await own(userId, listId);
  await db().delete(L).where(eq(L.id, listId));
}

export async function getList(userId: string, listId: string, q: { page: number; pageSize: number; search?: string }) {
  const list = await own(userId, listId);
  const where = and(eq(I.listId, listId), q.search ? ilike(I.keyword, like(q.search)) : undefined);
  const items = await db().select().from(I).where(where).orderBy(desc(I.createdAt), I.keyword).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
  const [{ total }] = await db().select({ total: sql<number>`count(*)::int` }).from(I).where(where);
  const [{ all }] = await db().select({ all: sql<number>`count(*)::int` }).from(I).where(eq(I.listId, listId));
  return { list: { ...list, keywords: all }, items, total };
}
export async function allItems(userId: string, listId: string) {
  const list = await own(userId, listId);
  const items = await db().select().from(I).where(eq(I.listId, listId)).orderBy(desc(I.createdAt), I.keyword);
  return { list, items };
}

/**
 * Adds keywords to a list. When they come from a search (`seed`), the server looks the numbers up itself
 * and stores them with their source and date; numbers sent by a client are never trusted. Keywords typed
 * in by hand are stored without numbers.
 */
export async function addItems(userId: string, listId: string, input: { keywords: string[]; country?: string; seed?: string }, emailVerified: boolean) {
  await own(userId, listId);
  const country = parseCountry(input.country);
  const known = new Map<string, MetricSnapshot>();
  if (input.seed) {
    const ideas = await loadIdeas(userId, { q: input.seed, country, track: false, emailVerified });
    const src = { providerId: ideas.source.providerId, providerName: ideas.source.providerName, isMock: ideas.source.isMock };
    for (const row of ideas.data) known.set(row.keyword, snapshot(row, src, ideas.fetchedAt, ideas.seed));
  }
  // A keyword from the search results is kept exactly as the source wrote it; anything else is tidied like a typed search.
  const wanted = [...new Set(input.keywords.map((k) => { const raw = k.toLowerCase().replace(/\s+/g, " ").trim(); return known.has(raw) ? raw : parseSeed(k); }))];
  const cap = await capFor(userId, "keyword.list_keywords");
  return serialized(`list:${listId}`, async (tx) => {
    const existing = wanted.length ? await tx.select({ keyword: I.keyword }).from(I).where(and(eq(I.listId, listId), eq(I.country, country), inArray(I.keyword, wanted))) : [];
    const have = new Set(existing.map((e) => e.keyword));
    const fresh = wanted.filter((k) => !have.has(k));
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(I).where(eq(I.listId, listId));
    assertRoom(cap, "keyword.list_keywords", n, fresh.length, (cap) => `A list can hold ${cap.toLocaleString("en-US")} keywords on your plan. This list has ${n.toLocaleString("en-US")}, so ${fresh.length.toLocaleString("en-US")} more will not fit.`);
    let added = 0;
    if (fresh.length) {
      const rows = await tx.insert(I).values(fresh.map((keyword) => ({ listId, keyword, country, metrics: (known.get(keyword) ?? {}) as Record<string, unknown> }))).onConflictDoNothing().returning({ id: I.id });
      added = rows.length;
      await tx.update(L).set({ updatedAt: new Date() }).where(eq(L.id, listId));
    }
    return { added, alreadyInList: wanted.length - added, total: n + added };
  });
}
export async function updateItem(userId: string, listId: string, itemId: string, patch: { notes?: string | null; tags?: string[] }) {
  await own(userId, listId);
  const [row] = await db().update(I).set(patch).where(and(eq(I.id, itemId), eq(I.listId, listId))).returning();
  if (!row) throw err.notFound("Keyword");
  return row;
}
export async function removeItems(userId: string, listId: string, ids: string[]) {
  await own(userId, listId);
  const rows = await db().delete(I).where(and(eq(I.listId, listId), inArray(I.id, ids))).returning({ id: I.id });
  if (rows.length) await db().update(L).set({ updatedAt: new Date() }).where(eq(L.id, listId));
  return { removed: rows.length };
}

/* ── Saved filters ── */
const F = schema.savedFilters;
export const listSavedFilters = (userId: string, tool: string) => db().select({ id: F.id, name: F.name, view: F.filters, createdAt: F.createdAt }).from(F).where(and(eq(F.userId, userId), eq(F.tool, tool))).orderBy(F.name);
export async function saveFilter(userId: string, input: { tool: string; name: string; view: Record<string, unknown> }) {
  const cap = await capFor(userId, "keyword.saved_filters");
  try {
    return await serialized(`filters:${userId}`, async (tx) => {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(F).where(eq(F.userId, userId));
      assertRoom(cap, "keyword.saved_filters", n, 1, (cap) => (cap === 0 ? "Your plan does not include saved filters." : `Your plan allows ${cap} saved ${cap === 1 ? "filter" : "filters"}. Delete one to save another.`));
      const [row] = await tx.insert(F).values({ userId, tool: input.tool, name: input.name, filters: input.view }).returning({ id: F.id, name: F.name, view: F.filters, createdAt: F.createdAt });
      return row;
    });
  } catch (e) {
    if (nameTaken(e)) throw err.conflict("You already have a saved filter with this name.");
    throw e;
  }
}
export async function deleteSavedFilter(userId: string, id: string) {
  const rows = await db().delete(F).where(and(eq(F.id, id), eq(F.userId, userId))).returning({ id: F.id });
  if (!rows.length) throw err.notFound("Saved filter");
}
