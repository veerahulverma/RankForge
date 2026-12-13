import * as OTPAuth from "otpauth";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db, schema } from "../src/server/db/client";
import { call, PASSWORD, signUp, resetStoreBetweenTests } from "./helpers";

resetStoreBetweenTests();

async function mobileLogin(email: string) {
  const r = await call("POST", "/auth/login", { origin: null, body: { email, password: PASSWORD, client: "mobile", device: { id: "device-1", name: "Pixel 9", platform: "android", appVersion: "1.0.0" } } });
  expect(r.status).toBe(200);
  return r.data as { accessToken: string; refreshToken: string; expiresIn: number };
}
const codeFor = (secret: string) => new OTPAuth.TOTP({ algorithm: "SHA1", digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secret) }).generate();

describe("mobile token authentication", () => {
  it("returns tokens instead of a cookie and the access token authenticates", async () => {
    const u = await signUp();
    const r = await call("POST", "/auth/login", { origin: null, body: { email: u.email, password: PASSWORD, client: "mobile" } });
    expect(r.cookie).toBeNull();
    expect(r.data.tokenType).toBe("Bearer");
    expect(r.data.expiresIn).toBe(900);
    expect((await call("GET", "/me", { bearer: r.data.accessToken, origin: null })).data.user.email).toBe(u.email);
  });

  it("rotates refresh tokens and stores them hashed", async () => {
    const u = await signUp();
    const t1 = await mobileLogin(u.email);
    const r = await call("POST", "/auth/refresh", { origin: null, body: { refreshToken: t1.refreshToken } });
    expect(r.status).toBe(200);
    expect(r.data.refreshToken).not.toBe(t1.refreshToken);
    expect((await call("GET", "/me", { bearer: r.data.accessToken, origin: null })).status).toBe(200);
    const stored = await db().select().from(schema.refreshTokens);
    expect(stored.some((s) => s.tokenHash === t1.refreshToken || s.tokenHash === r.data.refreshToken)).toBe(false);
  });

  it("treats reuse of a rotated refresh token as theft and revokes the whole session", async () => {
    const u = await signUp();
    const t1 = await mobileLogin(u.email);
    const t2 = (await call("POST", "/auth/refresh", { origin: null, body: { refreshToken: t1.refreshToken } })).data;
    const reuse = await call("POST", "/auth/refresh", { origin: null, body: { refreshToken: t1.refreshToken } });
    expect(reuse.status).toBe(401);
    expect((await call("POST", "/auth/refresh", { origin: null, body: { refreshToken: t2.refreshToken } })).status).toBe(401);
    expect((await call("GET", "/me", { bearer: t2.accessToken, origin: null })).status).toBe(401);
    const logs = await db().select().from(schema.auditLogs).where(eq(schema.auditLogs.action, "security.refresh_token_reuse"));
    expect(logs.some((l) => l.actorId === u.userId)).toBe(true);
  });

  it("lets only one of two simultaneous refreshes succeed", async () => {
    const u = await signUp();
    const t = await mobileLogin(u.email);
    const results = await Promise.all([1, 2].map(() => call("POST", "/auth/refresh", { origin: null, body: { refreshToken: t.refreshToken } })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 401)).toHaveLength(1);
  });

  it("rejects a tampered access token", async () => {
    const u = await signUp();
    const t = await mobileLogin(u.email);
    const [h, p] = t.accessToken.split(".");
    expect((await call("GET", "/me", { bearer: `${h}.${p}.AAAA`, origin: null })).status).toBe(401);
  });
});

describe("sessions and devices", () => {
  it("lists sessions, marks the current one, and revokes another", async () => {
    const u = await signUp();
    await mobileLogin(u.email);
    const list = await call("GET", "/me/sessions", { cookie: u.cookie });
    expect(list.data).toHaveLength(2);
    expect(list.data.filter((s: any) => s.current)).toHaveLength(1);
    const mobile = list.data.find((s: any) => !s.current);
    expect(mobile).toMatchObject({ device: "Pixel 9", platform: "android" });
    expect((await call("DELETE", `/me/sessions/${mobile.id}`, { cookie: u.cookie })).status).toBe(200);
    expect((await call("GET", "/me/sessions", { cookie: u.cookie })).data).toHaveLength(1);
  });

  it("revoking a device ends its sessions and refresh tokens", async () => {
    const u = await signUp();
    const t = await mobileLogin(u.email);
    const devices = await call("GET", "/me/devices", { cookie: u.cookie });
    const pixel = devices.data.find((d: any) => d.name === "Pixel 9");
    expect(pixel).toBeTruthy();
    expect((await call("DELETE", `/me/devices/${pixel.id}`, { cookie: u.cookie })).status).toBe(200);
    expect((await call("GET", "/me", { bearer: t.accessToken, origin: null })).status).toBe(401);
    expect((await call("POST", "/auth/refresh", { origin: null, body: { refreshToken: t.refreshToken } })).status).toBe(401);
  });

  it("cannot see or revoke another user's session", async () => {
    const a = await signUp();
    const b = await signUp();
    const bSession = (await call("GET", "/me/sessions", { cookie: b.cookie })).data[0];
    expect((await call("DELETE", `/me/sessions/${bSession.id}`, { cookie: a.cookie })).status).toBe(404);
    expect((await call("GET", "/me", { cookie: b.cookie })).status).toBe(200);
    expect((await call("DELETE", "/me/sessions/not-a-uuid", { cookie: a.cookie })).status).toBe(422);
  });
});

describe("two-factor authentication", () => {
  it("sets up, enforces at login, rejects wrong codes, and can be disabled", async () => {
    const u = await signUp();
    const setup = await call("POST", "/me/2fa/setup", { cookie: u.cookie });
    expect(setup.data.uri).toMatch(/^otpauth:\/\/totp\//);
    const [row] = await db().select().from(schema.users).where(eq(schema.users.id, u.userId));
    expect(row.twoFactorSecretEnc).toBeTruthy();
    expect(row.twoFactorSecretEnc).not.toContain(setup.data.secret);

    expect((await call("POST", "/me/2fa/enable", { cookie: u.cookie, body: { code: "000000" } })).status).toBe(422);
    expect((await call("POST", "/me/2fa/enable", { cookie: u.cookie, body: { code: codeFor(setup.data.secret) } })).status).toBe(200);
    expect((await call("GET", "/me", { cookie: u.cookie })).data.user.twoFactorEnabled).toBe(true);

    const login = await call("POST", "/auth/login", { body: { email: u.email, password: PASSWORD } });
    expect(login.status).toBe(200);
    expect(login.cookie).toBeNull();
    expect(login.data.twoFactorRequired).toBe(true);

    const wrong = await call("POST", "/auth/2fa/verify", { body: { challengeToken: login.data.challengeToken, code: "000000" } });
    expect(wrong.status).toBe(401);
    const ok = await call("POST", "/auth/2fa/verify", { body: { challengeToken: login.data.challengeToken, code: codeFor(setup.data.secret) } });
    expect(ok.status).toBe(200);
    expect(ok.cookie).toBeTruthy();
    // A challenge is single-use.
    expect((await call("POST", "/auth/2fa/verify", { body: { challengeToken: login.data.challengeToken, code: codeFor(setup.data.secret) } })).status).toBe(401);

    expect((await call("POST", "/me/2fa/disable", { cookie: ok.cookie, body: { password: "Wrong-Password-1" } })).status).toBeGreaterThanOrEqual(400);
    expect((await call("POST", "/me/2fa/disable", { cookie: ok.cookie, body: { password: PASSWORD } })).status).toBe(200);
    expect((await call("POST", "/auth/login", { body: { email: u.email, password: PASSWORD } })).cookie).toBeTruthy();
  });

  it("discards a challenge after five wrong codes", async () => {
    const u = await signUp();
    const setup = await call("POST", "/me/2fa/setup", { cookie: u.cookie });
    await call("POST", "/me/2fa/enable", { cookie: u.cookie, body: { code: codeFor(setup.data.secret) } });
    const login = await call("POST", "/auth/login", { body: { email: u.email, password: PASSWORD } });
    for (let i = 0; i < 5; i++) await call("POST", "/auth/2fa/verify", { body: { challengeToken: login.data.challengeToken, code: "000000" } });
    const late = await call("POST", "/auth/2fa/verify", { body: { challengeToken: login.data.challengeToken, code: codeFor(setup.data.secret) } });
    expect(late.status).toBe(401);
  });
});

describe("API keys", () => {
  it("shows the key once, authenticates with it, blocks account-security endpoints, and revokes", async () => {
    const u = await signUp();
    const created = await call("POST", "/me/api-keys", { cookie: u.cookie, body: { name: "CI" } });
    expect(created.status).toBe(201);
    const key: string = created.data.key;
    expect(key).toMatch(/^rfk_/);
    const list = await call("GET", "/me/api-keys", { cookie: u.cookie });
    expect(list.data).toHaveLength(1);
    expect(list.raw).not.toContain(key);
    const stored = await db().select().from(schema.apiKeys).where(eq(schema.apiKeys.userId, u.userId));
    expect(stored[0].keyHash).not.toBe(key);

    expect((await call("GET", "/me", { bearer: key, origin: null })).status).toBe(200);
    expect((await call("GET", "/me/sessions", { bearer: key, origin: null })).status).toBe(403);
    expect((await call("POST", "/me/api-keys", { bearer: key, origin: null, body: { name: "escalate" } })).status).toBe(403);

    expect((await call("DELETE", `/me/api-keys/${list.data[0].id}`, { cookie: u.cookie })).status).toBe(200);
    expect((await call("GET", "/me", { bearer: key, origin: null })).status).toBe(401);
  });
});
