import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db, schema } from "../src/server/db/client";
import { assignRole } from "../src/server/permissions";
import { call, PASSWORD, resetStoreBetweenTests, signUp } from "./helpers";

resetStoreBetweenTests();

async function staff(role = "super_admin") {
  const u = await signUp();
  await assignRole(u.userId, role);
  return u;
}

describe("admin access", () => {
  const guarded: [string, string, unknown?][] = [
    ["GET", "/admin/stats"], ["GET", "/admin/users"], ["GET", "/admin/roles"], ["GET", "/admin/plans"], ["GET", "/admin/limits"],
    ["GET", "/admin/billing/transactions"], ["GET", "/admin/plugins"], ["GET", "/admin/settings"], ["GET", "/admin/jobs"], ["GET", "/admin/logins"],
    ["POST", "/admin/plans", { slug: "zz", name: "Zed", priceCents: 0 }], ["POST", "/admin/limits", { key: "zz.z", name: "Zed", period: "day" }],
    ["POST", "/admin/roles", { key: "zz", name: "Zed", permissions: [] }], ["PUT", "/admin/settings/registration.enabled", { value: false }],
    ["PATCH", "/admin/plugins/provider:mock", { status: "inactive" }],
  ];
  it("refuses every admin endpoint to a normal user and to a signed-out caller", async () => {
    const u = await signUp();
    for (const [method, path, body] of guarded) {
      expect((await call(method, path, { cookie: u.cookie, body })).status, `${method} ${path}`).toBe(403);
      expect((await call(method, path, { body })).status, `${method} ${path} anonymous`).toBe(401);
    }
    const target = await signUp();
    for (const [method, path, body] of [["POST", "status", { status: "banned" }], ["POST", "revoke-sessions"], ["PUT", "roles", { roles: [] }], ["PUT", "plan", { plan: null }], ["PUT", "overrides/keyword.searches", { value: 1 }], ["POST", "usage-reset", {}]] as [string, string, unknown?][])
      expect((await call(method, `/admin/users/${target.userId}/${path}`, { cookie: u.cookie, body })).status, path).toBe(403);
    expect((await call("GET", "/me", { cookie: u.cookie })).data.isStaff).toBe(false);
  });
  it("gives each staff role only its own area", async () => {
    const support = await staff("support");
    expect((await call("GET", "/me", { cookie: support.cookie })).data.isStaff).toBe(true);
    expect((await call("GET", "/admin/users", { cookie: support.cookie })).status).toBe(200);
    expect((await call("GET", "/admin/logins", { cookie: support.cookie })).status).toBe(200);
    expect((await call("GET", "/admin/plans", { cookie: support.cookie })).status).toBe(403);
    expect((await call("GET", "/admin/settings", { cookie: support.cookie })).status).toBe(403);
    const billing = await staff("billing_manager");
    expect((await call("GET", "/admin/plans", { cookie: billing.cookie })).status).toBe(200);
    expect((await call("GET", "/admin/billing/transactions", { cookie: billing.cookie })).status).toBe(200);
    expect((await call("GET", "/admin/settings", { cookie: billing.cookie })).status).toBe(403);
  });
});

describe("admin user management", () => {
  it("lists, searches and opens users", async () => {
    const admin = await staff();
    const u = await signUp({ name: "Findable Person" });
    const list = await call("GET", `/admin/users?search=${encodeURIComponent(u.email)}`, { cookie: admin.cookie });
    expect(list.meta.total).toBe(1);
    expect(list.data[0]).toMatchObject({ email: u.email, status: "active" });
    expect(JSON.stringify(list.data)).not.toMatch(/passwordHash|argon2/);
    const byRole = await call("GET", "/admin/users?role=super_admin&pageSize=100", { cookie: admin.cookie });
    expect(byRole.data.some((x: any) => x.id === admin.userId)).toBe(true);
    expect(byRole.data.some((x: any) => x.id === u.userId)).toBe(false);
    const detail = await call("GET", `/admin/users/${u.userId}`, { cookie: admin.cookie });
    expect(detail.data).toMatchObject({ email: u.email, plan: { slug: "free", isDefault: true } });
    expect(detail.data.sessions.length).toBe(1);
    expect(JSON.stringify(detail.data)).not.toMatch(/tokenHash|passwordHash/);
    expect((await call("GET", "/admin/users/not-a-uuid", { cookie: admin.cookie })).status).toBe(422);
  });
  it("suspends a user: sessions end, login is refused, reactivation restores access", async () => {
    const admin = await staff();
    const u = await signUp();
    expect((await call("POST", `/admin/users/${u.userId}/status`, { cookie: admin.cookie, body: { status: "suspended", reason: "abuse" } })).status).toBe(200);
    expect((await call("GET", "/me", { cookie: u.cookie })).status).toBe(401);
    const login = await call("POST", "/auth/login", { body: { email: u.email, password: PASSWORD } });
    expect(login.status).toBe(403);
    expect(login.error!.code).toBe("account_suspended");
    await call("POST", `/admin/users/${u.userId}/status`, { cookie: admin.cookie, body: { status: "active" } });
    expect((await call("POST", "/auth/login", { body: { email: u.email, password: PASSWORD } })).status).toBe(200);
    const logs = await db().select().from(schema.auditLogs).where(eq(schema.auditLogs.targetId, u.userId));
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(["user.suspended", "user.reactivated"]));
    expect((await call("POST", `/admin/users/${u.userId}/status`, { cookie: admin.cookie, body: { status: "suspended", until: "2001-01-01" } })).status).toBe(422);
  });
  it("signs a user out everywhere on request", async () => {
    const admin = await staff();
    const u = await signUp();
    expect((await call("POST", `/admin/users/${u.userId}/revoke-sessions`, { cookie: admin.cookie })).status).toBe(200);
    expect((await call("GET", "/me", { cookie: u.cookie })).status).toBe(401);
  });
  it("protects the acting admin and super administrators", async () => {
    const root = await staff();
    const admin = await staff("admin");
    expect((await call("POST", `/admin/users/${root.userId}/status`, { cookie: root.cookie, body: { status: "banned" } })).status).toBe(403);
    expect((await call("POST", `/admin/users/${root.userId}/status`, { cookie: admin.cookie, body: { status: "banned" } })).status).toBe(403);
    expect((await call("POST", `/admin/users/${root.userId}/revoke-sessions`, { cookie: admin.cookie })).status).toBe(403);
    // The admin role has no roles.manage; only a super admin hands out roles.
    const u = await signUp();
    expect((await call("PUT", `/admin/users/${u.userId}/roles`, { cookie: admin.cookie, body: { roles: ["support"] } })).status).toBe(403);
    expect((await call("PUT", `/admin/users/${u.userId}/roles`, { cookie: root.cookie, body: { roles: ["support", "user"] } })).status).toBe(200);
    expect((await call("GET", `/admin/users/${u.userId}`, { cookie: root.cookie })).data.roles.sort()).toEqual(["support", "user"]);
    expect((await call("PUT", `/admin/users/${u.userId}/roles`, { cookie: root.cookie, body: { roles: ["ghost"] } })).status).toBe(422);
    expect((await call("GET", "/me", { cookie: root.cookie })).status).toBe(200);
  });
});

describe("custom roles", () => {
  it("creates, edits and deletes a custom role, and never touches system roles", async () => {
    const root = await staff();
    const key = `auditor${Date.now()}`;
    expect((await call("POST", "/admin/roles", { cookie: root.cookie, body: { key, name: "Auditor", permissions: ["audit.read", "logs.read"] } })).status).toBe(201);
    expect((await call("POST", "/admin/roles", { cookie: root.cookie, body: { key, name: "Auditor", permissions: [] } })).status).toBe(409);
    expect((await call("POST", "/admin/roles", { cookie: root.cookie, body: { key: `${key}x`, name: "Bad", permissions: ["made.up"] } })).status).toBe(422);
    const u = await signUp();
    await call("PUT", `/admin/users/${u.userId}/roles`, { cookie: root.cookie, body: { roles: [key] } });
    expect((await call("GET", "/admin/audit-logs", { cookie: u.cookie })).status).toBe(200);
    expect((await call("GET", "/admin/users", { cookie: u.cookie })).status).toBe(403);
    expect((await call("PATCH", `/admin/roles/${key}`, { cookie: root.cookie, body: { permissions: ["users.read"] } })).status).toBe(200);
    expect((await call("GET", "/admin/audit-logs", { cookie: u.cookie })).status).toBe(403);
    expect((await call("GET", "/admin/users", { cookie: u.cookie })).status).toBe(200);
    expect((await call("DELETE", `/admin/roles/${key}`, { cookie: root.cookie })).status).toBe(409); // still assigned
    await call("PUT", `/admin/users/${u.userId}/roles`, { cookie: root.cookie, body: { roles: ["user"] } });
    expect((await call("DELETE", `/admin/roles/${key}`, { cookie: root.cookie })).status).toBe(200);
    expect((await call("PATCH", "/admin/roles/support", { cookie: root.cookie, body: { permissions: [] } })).status).toBe(403);
    expect((await call("DELETE", "/admin/roles/admin", { cookie: root.cookie })).status).toBe(403);
    const roles = (await call("GET", "/admin/roles", { cookie: root.cookie })).data;
    expect(roles.catalog.length).toBeGreaterThanOrEqual(20);
    expect(roles.roles.find((r: any) => r.key === "support").isSystem).toBe(true);
  });
});

describe("admin overview and activity", () => {
  it("returns totals and daily series without leaking private fields", async () => {
    const admin = await staff();
    const r = await call("GET", "/admin/stats?days=7", { cookie: admin.cookie });
    expect(r.status).toBe(200);
    expect(r.data.totals.users).toBeGreaterThan(0);
    expect(r.data.registrations).toHaveLength(7);
    expect(r.data.searches).toHaveLength(7);
    expect((await call("GET", "/admin/stats?days=5", { cookie: admin.cookie })).status).toBe(422);
    const logins = await call("GET", "/admin/logins?success=true", { cookie: admin.cookie });
    expect(logins.status).toBe(200);
    const jobs = await call("GET", "/admin/jobs", { cookie: admin.cookie });
    expect(jobs.status).toBe(200);
    expect(JSON.stringify(jobs.data)).not.toMatch(/token=/);
  });
});
