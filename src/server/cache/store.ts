import Redis from "ioredis";
import { config } from "../core/config";

/** Minimal key-value contract so Redis can be swapped for an in-memory store in tests or single-node setups. */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec?: number): Promise<void>;
  del(...keys: string[]): Promise<void>;
  /** Atomically increments a counter that expires `windowSec` after its first increment. */
  incrWindow(key: string, windowSec: number, by?: number): Promise<{ count: number; ttlSec: number }>;
  /** Deletes a key and returns its previous value (single use tokens). */
  take(key: string): Promise<string | null>;
}

class MemoryStore implements KeyValueStore {
  private data = new Map<string, { value: string; expires: number | null }>();
  private live(key: string) {
    const e = this.data.get(key);
    if (e && e.expires != null && e.expires <= Date.now()) {
      this.data.delete(key);
      return undefined;
    }
    return e;
  }
  async get(key: string) {
    return this.live(key)?.value ?? null;
  }
  async set(key: string, value: string, ttlSec?: number) {
    this.data.set(key, { value, expires: ttlSec ? Date.now() + ttlSec * 1000 : null });
  }
  async del(...keys: string[]) {
    keys.forEach((k) => this.data.delete(k));
  }
  async incrWindow(key: string, windowSec: number, by = 1) {
    const e = this.live(key);
    const count = Number(e?.value ?? 0) + by;
    const expires = e?.expires ?? Date.now() + windowSec * 1000;
    this.data.set(key, { value: String(count), expires });
    return { count, ttlSec: Math.max(1, Math.ceil((expires - Date.now()) / 1000)) };
  }
  async take(key: string) {
    const v = await this.get(key);
    this.data.delete(key);
    return v;
  }
}

class RedisStore implements KeyValueStore {
  constructor(private redis: Redis) {}
  get(key: string) {
    return this.redis.get(key);
  }
  async set(key: string, value: string, ttlSec?: number) {
    if (ttlSec) await this.redis.set(key, value, "EX", ttlSec);
    else await this.redis.set(key, value);
  }
  async del(...keys: string[]) {
    if (keys.length) await this.redis.del(...keys);
  }
  async incrWindow(key: string, windowSec: number, by = 1) {
    const res = await this.redis.multi().incrby(key, by).expire(key, windowSec, "NX").ttl(key).exec();
    const count = Number(res?.[0]?.[1] ?? 0);
    const ttl = Number(res?.[2]?.[1] ?? windowSec);
    return { count, ttlSec: ttl > 0 ? ttl : windowSec };
  }
  take(key: string) {
    return this.redis.getdel(key);
  }
}

const g = globalThis as unknown as { __rfRedis?: Redis; __rfStore?: KeyValueStore };

export function redis(): Redis | undefined {
  const url = config().REDIS_URL;
  if (!url) return undefined;
  if (!g.__rfRedis) g.__rfRedis = new Redis(url, { maxRetriesPerRequest: null, lazyConnect: false });
  return g.__rfRedis;
}
export function kv(): KeyValueStore {
  if (!g.__rfStore) {
    const r = redis();
    g.__rfStore = r ? new RedisStore(r) : new MemoryStore();
  }
  return g.__rfStore;
}
export async function closeStore() {
  await g.__rfRedis?.quit().catch(() => undefined);
  g.__rfRedis = undefined;
  g.__rfStore = undefined;
}
export function createMemoryStore(): KeyValueStore {
  return new MemoryStore();
}
