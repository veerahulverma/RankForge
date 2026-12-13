import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db, schema } from "../src/server/db/client";
import { call, lastEmailToken, PASSWORD, signUp, uniqueEmail, resetStoreBetweenTests } from "./helpers";

resetStoreBetweenTests();

describe("registration and web sessions", () => {
  it("answers 409, not a server error, when one email is registered twice at the same moment", async () => {
    const email = uniqueEmail();
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => call("POST", "/auth/register", { ip: `10.7.0.${i + 1}`, body: { name: "Twin", email, password: PASSWORD } })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
  });
  it("registers, sets an HttpOnly cookie, and the cookie authenticates /me", async () => {
    const email = uniqueEmail();
    const r = await call("POST", "/auth/register", { body: { name: "Ada Lovelace", email: email.toUpperCase(), password: PASSWORD } });
    expect(r.status).toBe(201);
    expect(r.data.user).toMatchObject({ email, name: "Ada Lovelace", emailVerified: false, roles: ["user"] });
    const setCookie = r.headers.get("set-cookie")!;
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Lax/);
    expect(r.raw).not.toContain("passwordHash");

    const me = await call("GET", "/me", { cookie: r.cookie });
    expect(me.status).toBe(200);
    expect(me.data.user.email).toBe(email);
    expect(me.data.profile.name).toBe("Ada Lovelace");
  });

  it("stores only hashes of passwords and session tokens", async () => {
    const u = await signUp();
    const [row] = await db().select().from(schema.users).where(eq(schema.users.id, u.userId));
    expect(row.passwordHash).toMatch(/^\$argon2id\$/);
    const sessions = await db().select().from(schema.sessions).where(eq(schema.sessions.userId, u.userId));
    expect(sessions).toHaveLength(1);
    expect(sessions[0].tokenHash).not.toBe(u.cookie);
    expect(sessions[0].tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("rejects a duplicate email, a weak password and a malformed email", async () => {
    const u = await signUp();
    const dup = await call("POST", "/auth/register", { body: { name: "Someone", email: u.email, password: PASSWORD } });
    expect(dup.status).toBe(409);
    const weak = await call("POST", "/auth/register", { body: { name: "Someone", email: uniqueEmail(), password: "password" } });
    expect(weak.status).toBe(422);
    expect(weak.error!.details!.password).toBeTruthy();
    const bad = await call("POST", "/auth/register", { body: { name: "Someone", email: "not-an-email", password: PASSWORD } });
    expect(bad.status).toBe(422);
    expect(bad.error!.details!.email).toBeTruthy();
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const u = await signUp();
    const wrong = await call("POST", "/auth/login", { body: { email: u.email, password: "Wrong-Password-1" } });
    const unknown = await call("POST", "/auth/login", { body: { email: uniqueEmail(), password: "Wrong-Password-1" } });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.error!.message).toBe(unknown.error!.message);
  });

  it("logs in, then logout ends the session server-side", async () => {
    const u = await signUp();
    const login = await call("POST", "/auth/login", { body: { email: u.email, password: PASSWORD } });
    expect(login.status).toBe(200);
    expect(login.cookie).toBeTruthy();
    const out = await call("POST", "/auth/logout", { cookie: login.cookie });
    expect(out.status).toBe(200);
    expect(out.headers.get("set-cookie")).toMatch(/Max-Age=0/);
    expect((await call("GET", "/me", { cookie: login.cookie })).status).toBe(401);
    // The other session (from registration) is untouched.
    expect((await call("GET", "/me", { cookie: u.cookie })).status).toBe(200);
  });

  it("requires authentication for /me", async () => {
    expect((await call("GET", "/me")).status).toBe(401);
    expect((await call("GET", "/me", { cookie: "made-up-token" })).status).toBe(401);
    expect((await call("GET", "/me", { bearer: "made.up.jwt" })).status).toBe(401);
  });
});

describe("email verification", () => {
  it("verifies with the emailed token, once", async () => {
    const u = await signUp();
    const token = await lastEmailToken(u.email, "verify_email");
    expect(token).toBeTruthy();
    expect((await call("POST", "/auth/verify-email", { body: { token } })).status).toBe(200);
    expect((await call("GET", "/me", { cookie: u.cookie })).data.user.emailVerified).toBe(true);
    expect((await call("POST", "/auth/verify-email", { body: { token } })).status).toBe(422);
    expect((await call("POST", "/auth/verify-email", { body: { token: "x".repeat(40) } })).status).toBe(422);
  });
});

describe("CSRF protection for cookie sessions", () => {
  it("blocks cross-site and origin-less state changes, allows same-origin", async () => {
    const u = await signUp();
    const cross = await call("PATCH", "/me", { cookie: u.cookie, origin: "https://evil.example", body: { name: "Hacked" } });
    expect(cross.status).toBe(403);
    expect(cross.error!.code).toBe("csrf_failed");
    const none = await call("PATCH", "/me", { cookie: u.cookie, origin: null, body: { name: "Hacked" } });
    expect(none.status).toBe(403);
    const ok = await call("PATCH", "/me", { cookie: u.cookie, body: { name: "Renamed" } });
    expect(ok.status).toBe(200);
    expect((await call("GET", "/me", { cookie: u.cookie })).data.profile.name).toBe("Renamed");
  });

  it("does not require an Origin for bearer-token clients", async () => {
    const u = await signUp();
    const login = await call("POST", "/auth/login", { origin: null, body: { email: u.email, password: PASSWORD, client: "mobile" } });
    const r = await call("PATCH", "/me", { bearer: login.data.accessToken, origin: null, body: { timezone: "Asia/Kolkata" } });
    expect(r.status).toBe(200);
    expect(r.data.profile.timezone).toBe("Asia/Kolkata");
  });
});

describe("abuse controls", () => {
  it("rate-limits repeated failed logins and says when to retry", async () => {
    const u = await signUp();
    const statuses: number[] = [];
    let last;
    for (let i = 0; i < 7; i++) {
      last = await call("POST", "/auth/login", { body: { email: u.email, password: "Wrong-Password-1" } });
      statuses.push(last.status);
    }
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses.slice(5)).toEqual([429, 429]);
    expect(Number(last!.headers.get("retry-after"))).toBeGreaterThan(0);
    // Even the right password is refused while locked.
    expect((await call("POST", "/auth/login", { body: { email: u.email, password: PASSWORD } })).status).toBe(429);
    const events = await db().select().from(schema.loginEvents).where(eq(schema.loginEvents.email, u.email));
    expect(events.filter((e) => e.reason === "rate_limited").length).toBeGreaterThan(0);
  });

  it("caps attempts per account even when the client address changes", async () => {
    const u = await signUp();
    let status = 0;
    for (let i = 0; i < 21; i++) status = (await call("POST", "/auth/login", { ip: `10.1.0.${i}`, body: { email: u.email, password: "Wrong-Password-1" } })).status;
    expect(status).toBe(429);
  });

  it("locks out suspended users, including their existing sessions", async () => {
    const u = await signUp();
    await db().update(schema.users).set({ status: "suspended" }).where(eq(schema.users.id, u.userId));
    const me = await call("GET", "/me", { cookie: u.cookie });
    expect(me.status).toBe(403);
    expect(me.error!.code).toBe("account_suspended");
    const login = await call("POST", "/auth/login", { body: { email: u.email, password: PASSWORD } });
    expect(login.status).toBe(403);
    expect(login.cookie).toBeNull();
  });

  it("lifts a temporary suspension once it has expired", async () => {
    const u = await signUp();
    await db().update(schema.users).set({ status: "suspended", suspendedUntil: new Date(Date.now() - 1000) }).where(eq(schema.users.id, u.userId));
    expect((await call("POST", "/auth/login", { body: { email: u.email, password: PASSWORD } })).status).toBe(200);
  });
});

describe("password reset and change", () => {
  it("resets with the emailed token, ends every session, and the token cannot be reused", async () => {
    const u = await signUp();
    expect((await call("POST", "/auth/forgot-password", { body: { email: uniqueEmail() } })).status).toBe(200);
    expect((await call("POST", "/auth/forgot-password", { body: { email: u.email } })).status).toBe(200);
    const token = await lastEmailToken(u.email, "reset_password");
    expect(token).toBeTruthy();
    const next = "Brand-New-Secret-9";
    expect((await call("POST", "/auth/reset-password", { body: { token, password: next } })).status).toBe(200);
    expect((await call("GET", "/me", { cookie: u.cookie })).status).toBe(401);
    expect((await call("POST", "/auth/login", { body: { email: u.email, password: PASSWORD } })).status).toBe(401);
    expect((await call("POST", "/auth/login", { body: { email: u.email, password: next } })).status).toBe(200);
    expect((await call("POST", "/auth/reset-password", { body: { token, password: "Another-Secret-10" } })).status).toBe(422);
  });

  it("does not queue a reset email for an unknown address", async () => {
    const email = uniqueEmail();
    await call("POST", "/auth/forgot-password", { body: { email } });
    expect(await lastEmailToken(email, "reset_password")).toBeNull();
  });

  it("changes password with the current one and signs out other sessions only", async () => {
    const u = await signUp();
    const other = await call("POST", "/auth/login", { body: { email: u.email, password: PASSWORD } });
    const bad = await call("POST", "/me/password", { cookie: u.cookie, body: { currentPassword: "Wrong-Password-1", newPassword: "Brand-New-Secret-9" } });
    expect(bad.status).toBeGreaterThanOrEqual(400);
    const ok = await call("POST", "/me/password", { cookie: u.cookie, body: { currentPassword: PASSWORD, newPassword: "Brand-New-Secret-9" } });
    expect(ok.status).toBe(200);
    expect((await call("GET", "/me", { cookie: u.cookie })).status).toBe(200);
    expect((await call("GET", "/me", { cookie: other.cookie })).status).toBe(401);
  });
});
