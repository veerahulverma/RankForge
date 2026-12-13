import { desc, eq, inArray, notInArray } from "drizzle-orm";
import { afterAll, beforeEach } from "vitest";
import { closeStore, redis } from "../src/server/cache/store";
import { closeDb, db, schema } from "../src/server/db/client";
import { handleApi } from "../src/server/http/api";
import { closeQueue } from "../src/server/jobs";

export const ORIGIN = "http://localhost:3000";
export const PASSWORD = "Correct-Horse-42";

export interface CallOpts {
  body?: unknown;
  cookie?: string | null;
  bearer?: string;
  origin?: string | null;
  ip?: string;
  rawBody?: string;
}
export interface ApiResult<T = any> {
  status: number;
  data: T;
  meta: any;
  error?: { code: string; message: string; details?: Record<string, string>; requestId: string };
  headers: Headers;
  cookie: string | null;
  raw: string;
}

export async function call<T = any>(method: string, path: string, opts: CallOpts = {}): Promise<ApiResult<T>> {
  const headers = new Headers({ "user-agent": "vitest", "x-forwarded-for": opts.ip ?? "10.0.0.1" });
  if (opts.origin !== null) headers.set("origin", opts.origin ?? ORIGIN);
  if (opts.cookie) headers.set("cookie", `rf_session=${opts.cookie}`);
  if (opts.bearer) headers.set("authorization", `Bearer ${opts.bearer}`);
  const body = opts.rawBody ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined);
  if (body !== undefined) headers.set("content-type", "application/json");
  const res = await handleApi(new Request(`${ORIGIN}/api/v1${path}`, { method, headers, body }));
  const raw = await res.text();
  const parsed = JSON.parse(raw);
  const setCookie = res.headers.get("set-cookie");
  const cookie = setCookie?.match(/rf_session=([^;]*)/)?.[1] || null;
  return { status: res.status, data: parsed.data, meta: parsed.meta, error: parsed.error, headers: res.headers, cookie, raw };
}

let n = 0;
export function uniqueEmail() {
  return `user${Date.now()}_${++n}@example.test`;
}

/** Registers a user through the API and returns their web session cookie. */
export async function signUp(overrides: { email?: string; name?: string } = {}) {
  const email = overrides.email ?? uniqueEmail();
  const r = await call("POST", "/auth/register", { body: { name: overrides.name ?? "Test User", email, password: PASSWORD } });
  if (r.status !== 201) throw new Error(`signUp failed: ${r.raw}`);
  return { email, cookie: r.cookie!, userId: r.data.user.id as string };
}

export async function lastEmailToken(to: string, template: string) {
  const [mail] = await db().select().from(schema.emailOutbox).where(eq(schema.emailOutbox.toEmail, to)).orderBy(desc(schema.emailOutbox.createdAt));
  const rows = await db().select().from(schema.emailOutbox).where(eq(schema.emailOutbox.toEmail, to)).orderBy(desc(schema.emailOutbox.createdAt));
  const hit = rows.find((m) => m.template === template) ?? mail;
  if (!hit || hit.template !== template) return null;
  return new URL(String((hit.payload as { url: string }).url)).searchParams.get("token");
}

/** Each test starts with empty rate-limit counters and cache. */
export function resetStoreBetweenTests() {
  beforeEach(async () => {
    await redis()?.flushdb();
  });
  afterAll(async () => {
    await closeQueue();
    await closeStore();
    await closeDb();
  });
}

/** Provider state every test starts from: the live and mock providers on, the simulated ones off, default routing, clean health. */
export async function resetProviders() {
  // One plain account per provider, as after a fresh install.
  await db().delete(schema.providerAccounts);
  const all = await db().select({ id: schema.providers.id }).from(schema.providers);
  await db().insert(schema.providerAccounts).values(all.map((p) => ({ providerId: p.id, label: "default" })));
  await db().delete(schema.routingRules);
  await db().delete(schema.providerRequests);
  await db().update(schema.plugins).set({ status: "active" });
  await db().update(schema.providers).set({ enabled: true, settings: {}, weight: 1, costPerRequest: "0", countries: [], retryPolicy: { maxAttempts: 2, baseDelayMs: 1 } }).where(inArray(schema.providers.identifier, ["live-suggest", "mock"]));
  await db().update(schema.providers).set({ enabled: false, settings: {}, weight: 1, retryPolicy: { maxAttempts: 2, baseDelayMs: 1 } }).where(notInArray(schema.providers.identifier, ["live-suggest", "mock"]));
  await db().update(schema.providers).set({ priority: 10 }).where(eq(schema.providers.identifier, "live-suggest"));
  await db().update(schema.providers).set({ priority: 100 }).where(eq(schema.providers.identifier, "mock"));
}
