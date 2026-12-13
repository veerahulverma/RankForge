import { err } from "../core/errors";
import { kv, type KeyValueStore } from "./store";

export interface Cached<T> {
  value: T;
  /** When the value was produced — surfaced to the UI as data freshness. */
  storedAt: string;
  hit: boolean;
}

const inflight = new Map<string, Promise<unknown>>();

/**
 * Read-through cache with request de-duplication: concurrent callers for the same key share one
 * producer call, so a burst of identical requests reaches a data provider once.
 */
export async function cached<T>(key: string, ttlSec: number, produce: () => Promise<T>, store: KeyValueStore = kv()): Promise<Cached<T>> {
  const k = `cache:${key}`;
  const raw = await store.get(k);
  if (raw) {
    const parsed = JSON.parse(raw) as { value: T; storedAt: string };
    return { ...parsed, hit: true };
  }
  const running = inflight.get(k) as Promise<Cached<T>> | undefined;
  if (running) return running;
  const p = (async () => {
    const value = await produce();
    const storedAt = new Date().toISOString();
    await store.set(k, JSON.stringify({ value, storedAt }), ttlSec);
    return { value, storedAt, hit: false };
  })().finally(() => inflight.delete(k));
  inflight.set(k, p);
  return p;
}
export async function invalidate(key: string, store: KeyValueStore = kv()) {
  await store.del(`cache:${key}`);
}

/** Fixed-window rate limit. Throws a 429 AppError with Retry-After when exceeded. */
export async function rateLimit(key: string, max: number, windowSec: number, store: KeyValueStore = kv()) {
  const { count, ttlSec } = await store.incrWindow(`rl:${key}`, windowSec);
  if (count > max) throw err.rateLimited(ttlSec);
  return { remaining: Math.max(0, max - count), resetSec: ttlSec, limit: max };
}
export async function resetRateLimit(key: string, store: KeyValueStore = kv()) {
  await store.del(`rl:${key}`);
}
