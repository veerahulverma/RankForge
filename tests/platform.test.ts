import { eq, inArray } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { audit } from "../src/server/audit";
import { cached, invalidate, rateLimit } from "../src/server/cache";
import { createMemoryStore, kv } from "../src/server/cache/store";
import { decrypt, encrypt, hashToken } from "../src/server/core/crypto";
import { redact } from "../src/server/core/logger";
import { db, schema } from "../src/server/db/client";
import { createApi, endpoint } from "../src/server/http/endpoint";
import { enqueue, registerJob, startWorker } from "../src/server/jobs";
import { assignRole, can, loadGrants } from "../src/server/permissions";
import { PERMISSIONS, SYSTEM_ROLES } from "../src/server/permissions/catalog";
import { call, lastEmailToken, signUp, resetStoreBetweenTests } from "./helpers";

resetStoreBetweenTests();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("log retention", () => {
  it("deletes old operational rows per the setting, keeps recent ones and never touches the audit log", async () => {
    const { pruneLogs } = await import("../src/server/admin/maintenance");
    const old = new Date(Date.now() - 100 * 86_400_000);
    const [oldLogin] = await db().insert(schema.loginEvents).values({ email: "old@example.test", success: false, createdAt: old }).returning();
    const [newLogin] = await db().insert(schema.loginEvents).values({ email: "new@example.test", success: false }).returning();
    const [oldJob] = await db().insert(schema.backgroundJobs).values({ name: "x", status: "completed", createdAt: old }).returning();
    const [stuck] = await db().insert(schema.backgroundJobs).values({ name: "x", status: "queued", createdAt: old }).returning();
    const [oldAudit] = await db().insert(schema.auditLogs).values({ category: "test", action: "test.old", createdAt: old }).returning();
    const r = await pruneLogs();
    expect(r.loginEvents).toBeGreaterThanOrEqual(1);
    const ids = async (t: any, list: string[]) => (await db().select({ id: t.id }).from(t).where(inArray(t.id, list))).map((x: any) => x.id);
    expect(await ids(schema.loginEvents, [oldLogin.id, newLogin.id])).toEqual([newLogin.id]);
    expect(await ids(schema.backgroundJobs, [oldJob.id, stuck.id])).toEqual([stuck.id]);
    expect(await ids(schema.auditLogs, [oldAudit.id])).toEqual([oldAudit.id]);
    // 200 days: the 100-day-old rows now stay.
    await db().insert(schema.systemSettings).values({ key: "logs.retention_days", value: 200 }).onConflictDoUpdate({ target: schema.systemSettings.key, set: { value: 200 } });
    const [kept] = await db().insert(schema.loginEvents).values({ email: "kept@example.test", success: false, createdAt: old }).returning();
    await pruneLogs();
    expect(await ids(schema.loginEvents, [kept.id])).toEqual([kept.id]);
    await db().delete(schema.systemSettings).where(eq(schema.systemSettings.key, "logs.retention_days"));
    await db().delete(schema.backgroundJobs).where(eq(schema.backgroundJobs.id, stuck.id));
  });
});

describe("roles and permissions", () => {
  it("blocks ordinary users and anonymous callers from admin endpoints", async () => {
    const u = await signUp();
    expect((await call("GET", "/admin/audit-logs")).status).toBe(401);
    const r = await call("GET", "/admin/audit-logs", { cookie: u.cookie });
    expect(r.status).toBe(403);
    expect(r.data).toBeUndefined();
  });

  it("grants access by role, with pagination metadata", async () => {
    const u = await signUp();
    await assignRole(u.userId, "support");
    // Support staff can manage users but the audit log needs its own permission.
    expect((await call("GET", "/admin/audit-logs", { cookie: u.cookie })).status).toBe(403);
    await assignRole(u.userId, "admin");
    const r = await call("GET", "/admin/audit-logs?pageSize=5&category=auth", { cookie: u.cookie });
    expect(r.status).toBe(200);
    expect(r.data.length).toBeLessThanOrEqual(5);
    expect(r.meta).toMatchObject({ page: 1, pageSize: 5 });
    expect(r.meta.total).toBeGreaterThan(0);
    expect(r.data.every((l: any) => l.category === "auth")).toBe(true);
    expect((await call("GET", "/admin/audit-logs?pageSize=1000", { cookie: u.cookie })).status).toBe(422);
  });

  it("an API key inherits its owner's permissions, not more", async () => {
    const u = await signUp();
    const key = (await call("POST", "/me/api-keys", { cookie: u.cookie, body: { name: "k" } })).data.key;
    expect((await call("GET", "/admin/audit-logs", { bearer: key, origin: null })).status).toBe(403);
  });

  it("super admin has every permission; other roles only what the catalog lists", async () => {
    const a = await signUp();
    const b = await signUp();
    await assignRole(a.userId, "super_admin");
    await assignRole(b.userId, "billing_manager");
    const ga = await loadGrants(a.userId);
    const gb = await loadGrants(b.userId);
    for (const p of Object.keys(PERMISSIONS)) expect(can(ga, p as never)).toBe(true);
    expect(can(gb, "billing.read")).toBe(true);
    expect(can(gb, "users.suspend")).toBe(false);
    expect(can(gb, "providers.manage")).toBe(false);
  });

  it("every permission referenced by a system role exists in the catalog", () => {
    for (const role of SYSTEM_ROLES) for (const p of role.permissions) if (p !== "*") expect(Object.keys(PERMISSIONS)).toContain(p);
  });
});

describe("audit log", () => {
  it("records security-relevant actions with actor, address and request id", async () => {
    const u = await signUp();
    await call("PATCH", "/me", { cookie: u.cookie, ip: "203.0.113.9", body: { name: "New Name" } });
    const logs = await db().select().from(schema.auditLogs).where(eq(schema.auditLogs.actorId, u.userId));
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(["auth.register", "auth.login"]));
    const update = logs.find((l) => l.action.startsWith("user."));
    expect(update).toBeTruthy();
    expect(update!.ip).toBe("203.0.113.9");
    expect(update!.requestId).toMatch(/[0-9a-f-]{36}/);
  });

  it("redacts secrets from stored metadata", async () => {
    await audit({ category: "system", action: "test.redaction", meta: { apiKey: "sk-live-123", nested: { password: "hunter2", note: "fine" }, token: "abc" } });
    const [row] = await db().select().from(schema.auditLogs).where(eq(schema.auditLogs.action, "test.redaction"));
    const text = JSON.stringify(row.meta);
    expect(text).not.toContain("sk-live-123");
    expect(text).not.toContain("hunter2");
    expect(text).not.toContain("abc");
    expect(text).toContain("fine");
  });
});

describe("API contract", () => {
  it("uses one envelope for success and errors, with a request id", async () => {
    const ok = await call("GET", "/health");
    expect(ok.status).toBe(200);
    expect(ok.data).toEqual({ status: "ok", checks: { database: true, cache: true } });
    expect(ok.meta.requestId).toBe(ok.headers.get("x-request-id"));
    const nf = await call("GET", "/nope");
    expect(nf.status).toBe(404);
    expect(nf.error).toMatchObject({ code: "not_found", requestId: nf.headers.get("x-request-id") });
    const wrongMethod = await call("DELETE", "/health");
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get("allow")).toBe("GET");
  });

  it("rejects malformed JSON and reports field-level validation errors", async () => {
    const bad = await call("POST", "/auth/login", { rawBody: "{not json" });
    expect(bad.status).toBe(422);
    const missing = await call("POST", "/auth/login", { body: { email: "a@b.co" } });
    expect(missing.status).toBe(422);
    expect(Object.keys(missing.error!.details!)).toContain("password");
  });

  it("never leaks internal error details", async () => {
    const api = createApi([endpoint({ method: "GET", path: "/boom", tag: "t", summary: "s", auth: "public", handler: async () => { throw new Error("connect ECONNREFUSED postgres://admin:hunter2@db"); } })]);
    const res = await api(new Request("http://localhost:3000/api/v1/boom"));
    const text = await res.text();
    expect(res.status).toBe(500);
    expect(text).not.toContain("hunter2");
    expect(text).not.toContain("ECONNREFUSED");
    expect(JSON.parse(text).error.code).toBe("internal_error");
  });

  it("sends rate-limit headers and enforces the per-endpoint limit", async () => {
    const u = await signUp();
    const first = await call("POST", "/auth/resend-verification", { cookie: u.cookie });
    expect(first.headers.get("x-ratelimit-limit")).toBe("3");
    expect(first.headers.get("x-ratelimit-remaining")).toBe("2");
    await call("POST", "/auth/resend-verification", { cookie: u.cookie });
    await call("POST", "/auth/resend-verification", { cookie: u.cookie });
    const fourth = await call("POST", "/auth/resend-verification", { cookie: u.cookie });
    expect(fourth.status).toBe(429);
    expect(fourth.headers.get("retry-after")).toBeTruthy();
  });

  it("publishes an OpenAPI document generated from the live endpoints", async () => {
    const doc = (await call("GET", "/openapi.json")).data;
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.paths["/auth/login"].post.requestBody.content["application/json"].schema.properties).toHaveProperty("email");
    expect(doc.paths["/me/sessions/{id}"].delete.parameters[0]).toMatchObject({ name: "id", in: "path" });
    expect(doc.paths["/admin/audit-logs"].get["x-permission"]).toBe("audit.read");
    expect(doc.paths["/me"].get.security.length).toBe(2);
    expect(doc.paths["/health"].get.security).toEqual([]);
  });
});

describe("cache and rate limiter", () => {
  for (const [name, store] of [["memory", () => createMemoryStore()], ["redis", () => kv()]] as const) {
    it(`${name}: serves from cache, de-duplicates concurrent misses, and invalidates`, async () => {
      const s = store();
      const key = `t:${name}:${Date.now()}`;
      let runs = 0;
      const produce = async () => { runs++; await sleep(30); return { n: runs }; };
      const [a, b, c] = await Promise.all([cached(key, 60, produce, s), cached(key, 60, produce, s), cached(key, 60, produce, s)]);
      expect(runs).toBe(1);
      expect([a.value, b.value, c.value]).toEqual([{ n: 1 }, { n: 1 }, { n: 1 }]);
      const again = await cached(key, 60, produce, s);
      expect(again.hit).toBe(true);
      expect(again.storedAt).toBeTruthy();
      await invalidate(key, s);
      expect((await cached(key, 60, produce, s)).value).toEqual({ n: 2 });
    });

    it(`${name}: a failed producer is not cached`, async () => {
      const s = store();
      const key = `f:${name}:${Date.now()}`;
      await expect(cached(key, 60, async () => { throw new Error("upstream down"); }, s)).rejects.toThrow("upstream down");
      expect((await cached(key, 60, async () => "ok", s)).value).toBe("ok");
    });

    it(`${name}: rate limiter allows max requests per window then refuses`, async () => {
      const s = store();
      const key = `rl:${name}:${Date.now()}`;
      expect((await rateLimit(key, 2, 60, s)).remaining).toBe(1);
      expect((await rateLimit(key, 2, 60, s)).remaining).toBe(0);
      await expect(rateLimit(key, 2, 60, s)).rejects.toMatchObject({ code: "rate_limited" });
    });
  }
});

describe("crypto and redaction", () => {
  it("encrypts with a random IV and detects tampering", () => {
    const a = encrypt("provider-secret");
    const b = encrypt("provider-secret");
    expect(a).not.toBe(b);
    expect(a).not.toContain("provider-secret");
    expect(decrypt(a)).toBe("provider-secret");
    const parts = a.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decrypt(parts.join("."))).toThrow();
  });
  it("hashes tokens deterministically", () => {
    expect(hashToken("x")).toBe(hashToken("x"));
    expect(hashToken("x")).not.toBe(hashToken("y"));
  });
  it("redacts sensitive keys at any depth", () => {
    const out = JSON.stringify(redact({ password: "p", headers: { Authorization: "Bearer t", cookie: "c" }, list: [{ api_key: "k" }], safe: "visible" }));
    for (const secret of ['"p"', "Bearer t", '"c"', '"k"']) expect(out).not.toContain(secret);
    expect(out).toContain("visible");
  });
});

describe("background jobs", () => {
  it("a worker delivers queued email and records the job as completed", async () => {
    const u = await signUp();
    const worker = startWorker(2);
    try {
      let mail;
      for (let i = 0; i < 50; i++) {
        [mail] = await db().select().from(schema.emailOutbox).where(eq(schema.emailOutbox.toEmail, u.email));
        if (mail?.status === "sent") break;
        await sleep(100);
      }
      expect(mail!.status).toBe("sent");
      expect(await lastEmailToken(u.email, "verify_email")).toBeTruthy();
      const jobs = await db().select().from(schema.backgroundJobs).where(eq(schema.backgroundJobs.name, "email.send"));
      expect(jobs.some((j) => j.status === "completed" && (j.payload as any).outboxId === mail!.id)).toBe(true);
    } finally {
      await worker.close();
    }
  });

  it("records a failing job with its error and retries it", async () => {
    let attempts = 0;
    registerJob("test.flaky", async () => { attempts++; if (attempts < 2) throw new Error("first attempt fails"); });
    const worker = startWorker(1);
    try {
      const id = await enqueue("test.flaky", {}, { attempts: 2 });
      let row;
      for (let i = 0; i < 80; i++) {
        [row] = await db().select().from(schema.backgroundJobs).where(eq(schema.backgroundJobs.id, id));
        if (row.status === "completed") break;
        await sleep(100);
      }
      expect(attempts).toBe(2);
      expect(row!.status).toBe("completed");
      expect(row!.attempts).toBe(2);
    } finally {
      await worker.close();
    }
  });
});
