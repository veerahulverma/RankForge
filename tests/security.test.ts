import * as OTPAuth from "otpauth";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db, schema } from "../src/server/db/client";
import { clientIp } from "../src/server/http/endpoint";
import { csvCell } from "../src/modules/keyword-research/query";
import { assignRole } from "../src/server/permissions";
import { PERMISSIONS, RESERVED_PERMISSIONS } from "../src/server/permissions/catalog";
import { endpoints } from "../src/server/http/endpoints";
import { failStuck } from "../src/server/keywords/exports";
import { getUsage } from "../src/server/billing/usage";
import { call, lastEmailToken, PASSWORD, signUp, resetStoreBetweenTests } from "./helpers";

resetStoreBetweenTests();

const codeFor = (secret: string, at = Date.now()) => new OTPAuth.TOTP({ algorithm: "SHA1", digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secret) }).generate({ timestamp: at });
async function with2fa() {
  const u = await signUp();
  const setup = await call("POST", "/me/2fa/setup", { cookie: u.cookie });
  await call("POST", "/me/2fa/enable", { cookie: u.cookie, body: { code: codeFor(setup.data.secret) } });
  return { ...u, secret: setup.data.secret as string };
}
const challenge = async (email: string) => (await call("POST", "/auth/login", { body: { email, password: PASSWORD } })).data.challengeToken as string;

describe("two-factor sign-in", () => {
  it("locks code entry for the account after ten wrong codes, even across fresh challenges", async () => {
    const u = await with2fa();
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await call("POST", "/auth/2fa/verify", { body: { challengeToken: await challenge(u.email), code: "000000" } })).status;
    expect(last).toBe(429);
    // Even the right code is refused while the account is locked.
    expect((await call("POST", "/auth/2fa/verify", { body: { challengeToken: await challenge(u.email), code: codeFor(u.secret) } })).status).toBe(429);
  });

  it("accepts a code only once", async () => {
    const u = await with2fa();
    const code = codeFor(u.secret);
    expect((await call("POST", "/auth/2fa/verify", { body: { challengeToken: await challenge(u.email), code } })).status).toBe(200);
    expect((await call("POST", "/auth/2fa/verify", { body: { challengeToken: await challenge(u.email), code } })).status).toBe(401);
  });
});

describe("API key scopes", () => {
  it("a key reaches admin endpoints only with the matching scope, and scopes cannot exceed the owner's permissions", async () => {
    const admin = await signUp();
    await assignRole(admin.userId, "super_admin");
    const plain = (await call("POST", "/me/api-keys", { cookie: admin.cookie, body: { name: "plain" } })).data.key;
    const scoped = (await call("POST", "/me/api-keys", { cookie: admin.cookie, body: { name: "scoped", scopes: ["users.read"] } })).data.key;
    expect((await call("GET", "/admin/users", { bearer: plain, origin: null })).status).toBe(403);
    expect((await call("GET", "/admin/users", { bearer: scoped, origin: null })).status).toBe(200);
    expect((await call("GET", "/admin/plans", { bearer: scoped, origin: null })).status).toBe(403);

    const user = await signUp();
    expect((await call("POST", "/me/api-keys", { cookie: user.cookie, body: { name: "x", scopes: ["users.read"] } })).status).toBe(422);
    expect((await call("POST", "/me/api-keys", { cookie: user.cookie, body: { name: "x", scopes: ["not.a.scope"] } })).status).toBe(422);
  });
});

describe("credentials after a password reset", () => {
  it("revokes API keys and cancels other reset links", async () => {
    const u = await signUp();
    const key = (await call("POST", "/me/api-keys", { cookie: u.cookie, body: { name: "k" } })).data.key;
    await call("POST", "/auth/forgot-password", { body: { email: u.email } });
    const first = await lastEmailToken(u.email, "reset_password");
    await call("POST", "/auth/forgot-password", { body: { email: u.email } });
    const second = await lastEmailToken(u.email, "reset_password");
    expect(first).not.toBe(second);
    expect((await call("POST", "/auth/reset-password", { body: { token: second, password: "Another-Horse-43" } })).status).toBe(200);
    expect((await call("GET", "/me", { bearer: key, origin: null })).status).toBe(401);
    expect((await call("POST", "/auth/reset-password", { body: { token: first, password: "Third-Horse-44" } })).status).toBeGreaterThanOrEqual(400);
  });

  it("an admin's sign-out-everywhere also revokes the user's API keys", async () => {
    const admin = await signUp();
    await assignRole(admin.userId, "super_admin");
    const u = await signUp();
    const key = (await call("POST", "/me/api-keys", { cookie: u.cookie, body: { name: "k" } })).data.key;
    expect((await call("POST", `/admin/users/${u.userId}/revoke-sessions`, { cookie: admin.cookie })).status).toBe(200);
    expect((await call("GET", "/me", { bearer: key, origin: null })).status).toBe(401);
  });
});

describe("admin privilege boundaries", () => {
  it("a role manager cannot hand out a role with permissions they do not hold", async () => {
    const root = await signUp();
    await assignRole(root.userId, "super_admin");
    expect((await call("POST", "/admin/roles", { cookie: root.cookie, body: { key: "role_mgr", name: "Role manager", permissions: ["users.read", "roles.manage"] } })).status).toBeLessThan(300);
    const mgr = await signUp();
    await assignRole(mgr.userId, "role_mgr");
    const target = await signUp();
    expect((await call("PUT", `/admin/users/${target.userId}/roles`, { cookie: mgr.cookie, body: { roles: ["admin"] } })).status).toBe(403);
    expect((await call("PUT", `/admin/users/${target.userId}/roles`, { cookie: mgr.cookie, body: { roles: ["role_mgr"] } })).status).toBe(200);
  });

  it("only a super admin can change a super admin's plan, limits or usage", async () => {
    const root = await signUp();
    await assignRole(root.userId, "super_admin");
    const admin = await signUp();
    await assignRole(admin.userId, "admin");
    expect((await call("PUT", `/admin/users/${root.userId}/plan`, { cookie: admin.cookie, body: { plan: "pro" } })).status).toBe(403);
    expect((await call("PUT", `/admin/users/${root.userId}/overrides/keyword.searches`, { cookie: admin.cookie, body: { value: 1 } })).status).toBe(403);
    expect((await call("POST", `/admin/users/${root.userId}/usage-reset`, { cookie: admin.cookie, body: {} })).status).toBe(403);
  });
});

describe("request handling", () => {
  it("reads the client address from the trusted end of X-Forwarded-For", () => {
    expect(clientIp("6.6.6.6, 203.0.113.9", 1)).toBe("203.0.113.9");
    expect(clientIp("6.6.6.6, 203.0.113.9, 10.0.0.2", 2)).toBe("203.0.113.9");
    expect(clientIp("203.0.113.9", 3)).toBe("203.0.113.9");
    expect(clientIp("203.0.113.9", 0)).toBeNull();
    expect(clientIp(null, 1)).toBeNull();
  });

  it("answers a malformed path or cookie with a client error, not a server error", async () => {
    const u = await signUp();
    expect((await call("GET", "/keywords/lists/%E0%A4%A", { cookie: u.cookie })).status).toBe(422);
    expect((await call("GET", "/me", { cookie: "%E0%A4%A" })).status).toBe(401);
  });

  it("rejects an oversized body", async () => {
    const u = await signUp();
    const r = await call("PATCH", "/me", { cookie: u.cookie, body: { name: "x".repeat(150_000) } });
    expect(r.status).toBe(422);
  });

  it("quotes a cell that contains a lone carriage return", () => {
    expect(csvCell("a\rb")).toBe('"a\rb"');
  });
});

describe("keyword search charging", () => {
  it("does not charge the same search twice after the history is cleared", async () => {
    const u = await signUp();
    const used = async () => (await getUsage(u.userId)).find((x) => x.key === "keyword.searches")!.used;
    await call("GET", "/keywords/ideas?q=charge%20probe", { cookie: u.cookie });
    const after = await used();
    await call("DELETE", "/keywords/history", { cookie: u.cookie });
    await call("GET", "/keywords/ideas?q=charge%20probe", { cookie: u.cookie });
    expect(await used()).toBe(after);
  });
});

describe("unfinished exports", () => {
  it("closes and refunds an export whose job never ran", async () => {
    const u = await signUp();
    const [row] = await db().insert(schema.exportsTable).values({ userId: u.userId, tool: "keyword_research", format: "csv", scope: "list", filename: "stuck.csv", params: {}, createdAt: new Date(Date.now() - 3_600_000) }).returning();
    expect(await failStuck()).toBe(1);
    const [after] = await db().select().from(schema.exportsTable).where(eq(schema.exportsTable.id, row.id));
    expect(after.status).toBe("failed");
  });
});

describe("permission catalog", () => {
  it("marks as reserved exactly the permissions that no endpoint checks", () => {
    const used = new Set(endpoints.map((e) => e.permission).filter(Boolean));
    const unused = Object.keys(PERMISSIONS).filter((k) => !used.has(k as never)).sort();
    expect([...RESERVED_PERMISSIONS].sort()).toEqual(unused);
  });
});
