import { and, desc, eq, gt, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { audit, type RequestMeta } from "../audit";
import type { AuthContext } from "../auth/service";
import { revokeApiKeys, revokeOtherSessions } from "../auth/service";
import { adminSetPlan } from "../billing/plans";
import { activePlan, getUsage, resetUsage } from "../billing/usage";
import { err } from "../core/errors";
import { db, schema } from "../db/client";
import { can } from "../permissions";
import { PERMISSIONS, RESERVED_PERMISSIONS, type PermissionKey } from "../permissions/catalog";

const like = (s: string) => `%${s.replace(/[%_\\]/g, "\\$&")}%`;
const count = sql<number>`count(*)::int`;

/** Permissions that mean "this person works in the admin area". */
export function isStaff(a: AuthContext) {
  return a.grants.isSuperAdmin || a.grants.permissions.size > 0;
}

/* ───────────── Users ───────────── */
export async function listUsers(q: { page: number; pageSize: number; search?: string; status?: string; role?: string }) {
  const roleFilter = q.role
    ? inArray(schema.users.id, db().select({ id: schema.userRoles.userId }).from(schema.userRoles).innerJoin(schema.roles, eq(schema.roles.id, schema.userRoles.roleId)).where(eq(schema.roles.key, q.role)))
    : undefined;
  const where = and(
    isNull(schema.users.deletedAt),
    q.status ? eq(schema.users.status, q.status as "active") : undefined,
    q.search ? or(ilike(schema.users.email, like(q.search)), ilike(schema.userProfiles.name, like(q.search))) : undefined,
    roleFilter,
  );
  const base = () => db().select({ id: schema.users.id, email: schema.users.email, name: schema.userProfiles.name, status: schema.users.status, emailVerifiedAt: schema.users.emailVerifiedAt, twoFactor: sql<boolean>`${schema.users.twoFactorEnabledAt} is not null`, lastLoginAt: schema.users.lastLoginAt, createdAt: schema.users.createdAt })
    .from(schema.users).leftJoin(schema.userProfiles, eq(schema.userProfiles.userId, schema.users.id));
  const rows = await base().where(where).orderBy(desc(schema.users.createdAt)).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
  const [{ total }] = await db().select({ total: count }).from(schema.users).leftJoin(schema.userProfiles, eq(schema.userProfiles.userId, schema.users.id)).where(where);
  const ids = rows.map((r) => r.id);
  const roles = ids.length ? await db().select({ userId: schema.userRoles.userId, key: schema.roles.key }).from(schema.userRoles).innerJoin(schema.roles, eq(schema.roles.id, schema.userRoles.roleId)).where(inArray(schema.userRoles.userId, ids)) : [];
  const subs = ids.length ? await db().select({ userId: schema.subscriptions.userId, plan: schema.plans.name }).from(schema.subscriptions).innerJoin(schema.plans, eq(schema.plans.id, schema.subscriptions.planId)).where(and(inArray(schema.subscriptions.userId, ids), eq(schema.subscriptions.status, "active"), or(isNull(schema.subscriptions.currentPeriodEnd), gt(schema.subscriptions.currentPeriodEnd, new Date())))) : [];
  return { rows: rows.map((r) => ({ ...r, roles: roles.filter((x) => x.userId === r.id).map((x) => x.key), plan: subs.find((s) => s.userId === r.id)?.plan ?? null })), total };
}

async function target(userId: string) {
  const [u] = await db().select().from(schema.users).where(and(eq(schema.users.id, userId), isNull(schema.users.deletedAt)));
  if (!u) throw err.notFound("User");
  const roles = await db().select({ key: schema.roles.key, name: schema.roles.name }).from(schema.userRoles).innerJoin(schema.roles, eq(schema.roles.id, schema.userRoles.roleId)).where(eq(schema.userRoles.userId, userId));
  return { u, roles };
}
/** Nobody changes their own account from the admin area, and only a super admin may touch a super admin. */
function guard(actor: AuthContext, t: Awaited<ReturnType<typeof target>>) {
  if (t.u.id === actor.userId) throw err.forbidden("You cannot change your own account from the admin panel.");
  if (t.roles.some((r) => r.key === "super_admin") && !actor.grants.isSuperAdmin) throw err.forbidden("Only a super administrator can change this account.");
}
/** Plans and limits may be set on one's own account, but a super admin's only by a super admin. */
function guardSuper(actor: AuthContext, t: Awaited<ReturnType<typeof target>>) {
  if (t.roles.some((r) => r.key === "super_admin") && !actor.grants.isSuperAdmin) throw err.forbidden("Only a super administrator can change this account.");
}

export async function getUser(userId: string) {
  const t = await target(userId);
  const [profile] = await db().select().from(schema.userProfiles).where(eq(schema.userProfiles.userId, userId));
  const ap = await activePlan(userId);
  const sessions = await db().select({ id: schema.sessions.id, kind: schema.sessions.kind, ip: schema.sessions.ip, createdAt: schema.sessions.createdAt, lastSeenAt: schema.sessions.lastSeenAt }).from(schema.sessions).where(and(eq(schema.sessions.userId, userId), isNull(schema.sessions.revokedAt), gt(schema.sessions.expiresAt, new Date()))).orderBy(desc(schema.sessions.lastSeenAt));
  const logins = await db().select({ success: schema.loginEvents.success, reason: schema.loginEvents.reason, ip: schema.loginEvents.ip, createdAt: schema.loginEvents.createdAt }).from(schema.loginEvents).where(eq(schema.loginEvents.userId, userId)).orderBy(desc(schema.loginEvents.createdAt)).limit(8);
  const searches = await db().select({ keyword: schema.searchHistory.keyword, country: schema.searchHistory.country, createdAt: schema.searchHistory.createdAt }).from(schema.searchHistory).where(eq(schema.searchHistory.userId, userId)).orderBy(desc(schema.searchHistory.createdAt)).limit(8);
  const overrides = await db().select({ key: schema.limitDefinitions.key, value: schema.userLimitOverrides.value, expiresAt: schema.userLimitOverrides.expiresAt, reason: schema.userLimitOverrides.reason }).from(schema.userLimitOverrides).innerJoin(schema.limitDefinitions, eq(schema.limitDefinitions.id, schema.userLimitOverrides.limitId)).where(eq(schema.userLimitOverrides.userId, userId));
  return {
    id: t.u.id, email: t.u.email, name: profile?.name ?? "", status: t.u.status, suspendedUntil: t.u.suspendedUntil, emailVerifiedAt: t.u.emailVerifiedAt, twoFactor: !!t.u.twoFactorEnabledAt, lastLoginAt: t.u.lastLoginAt, createdAt: t.u.createdAt,
    roles: t.roles.map((r) => r.key),
    plan: ap.plan ? { slug: ap.plan.slug, name: ap.plan.name, isDefault: ap.isDefault, periodEnd: ap.subscription?.currentPeriodEnd ?? null } : null,
    usage: await getUsage(userId), overrides, sessions, logins, searches,
  };
}

export async function setUserStatus(actor: AuthContext, userId: string, input: { status: "active" | "suspended" | "banned"; until?: Date | null; reason?: string }, req: RequestMeta) {
  const t = await target(userId);
  guard(actor, t);
  if (input.until && input.until <= new Date()) throw err.validation({ until: "The date must be in the future." });
  await db().update(schema.users).set({ status: input.status, suspendedUntil: input.status === "suspended" ? (input.until ?? null) : null }).where(eq(schema.users.id, userId));
  if (input.status !== "active") await revokeOtherSessions(userId, null);
  await audit({ category: "admin", action: `user.${input.status === "active" ? "reactivated" : input.status}`, actorId: actor.userId, targetType: "user", targetId: userId, meta: { until: input.until ?? null, reason: input.reason } }, req);
}
export async function revokeUserSessions(actor: AuthContext, userId: string, req: RequestMeta) {
  const t = await target(userId);
  guard(actor, t);
  await revokeOtherSessions(userId, null);
  await revokeApiKeys(userId);
  await audit({ category: "admin", action: "user.sessions_revoked", actorId: actor.userId, targetType: "user", targetId: userId }, req);
}
export async function setUserRoles(actor: AuthContext, userId: string, roleKeys: string[], req: RequestMeta) {
  const t = await target(userId);
  guard(actor, t);
  const keys = [...new Set(roleKeys)];
  const roles = keys.length ? await db().select().from(schema.roles).where(inArray(schema.roles.key, keys)) : [];
  if (roles.length !== keys.length) throw err.validation({ roles: "One or more roles do not exist." });
  if (keys.includes("super_admin") && !actor.grants.isSuperAdmin) throw err.forbidden("Only a super administrator can grant the super administrator role.");
  // Granting a role hands over its permissions, so the same rule applies as when writing a role.
  const before = new Set(t.roles.map((r) => r.key));
  const added = roles.filter((r) => !before.has(r.key));
  if (added.length && !actor.grants.isSuperAdmin) {
    const perms = await db().select({ key: schema.rolePermissions.permissionKey }).from(schema.rolePermissions).where(inArray(schema.rolePermissions.roleId, added.map((r) => r.id)));
    withinOwn(actor, [...new Set(perms.map((p) => p.key))] as PermissionKey[]);
  }
  await db().transaction(async (tx) => {
    await tx.delete(schema.userRoles).where(eq(schema.userRoles.userId, userId));
    if (roles.length) await tx.insert(schema.userRoles).values(roles.map((r) => ({ userId, roleId: r.id, grantedBy: actor.userId })));
  });
  await audit({ category: "admin", action: "user.roles_changed", actorId: actor.userId, targetType: "user", targetId: userId, meta: { before: t.roles.map((r) => r.key), after: keys } }, req);
}
export async function setUserPlan(actor: AuthContext, userId: string, slug: string | null, periodEnd: Date | null | undefined, req: RequestMeta) {
  guardSuper(actor, await target(userId));
  await adminSetPlan(userId, slug, periodEnd);
  await audit({ category: "billing", action: "subscription.assigned", actorId: actor.userId, targetType: "user", targetId: userId, meta: { plan: slug, periodEnd: periodEnd ?? null } }, req);
}
export async function setUserOverride(actor: AuthContext, userId: string, key: string, input: { value: number | null; expiresAt?: Date | null; reason?: string } | null, req: RequestMeta) {
  guardSuper(actor, await target(userId));
  const [def] = await db().select().from(schema.limitDefinitions).where(eq(schema.limitDefinitions.key, key));
  if (!def) throw err.notFound("Limit");
  if (input === null) await db().delete(schema.userLimitOverrides).where(and(eq(schema.userLimitOverrides.userId, userId), eq(schema.userLimitOverrides.limitId, def.id)));
  else {
    const values = { value: input.value, expiresAt: input.expiresAt ?? null, reason: input.reason ?? null, createdBy: actor.userId };
    await db().insert(schema.userLimitOverrides).values({ userId, limitId: def.id, ...values }).onConflictDoUpdate({ target: [schema.userLimitOverrides.userId, schema.userLimitOverrides.limitId], set: values });
  }
  await audit({ category: "admin", action: input === null ? "limit.override_removed" : "limit.override_set", actorId: actor.userId, targetType: "user", targetId: userId, meta: { limit: key, ...(input ?? {}) } }, req);
}
export async function resetUserUsage(actor: AuthContext, userId: string, key: string | undefined, req: RequestMeta) {
  guardSuper(actor, await target(userId));
  await resetUsage(userId, key, actor.userId);
  await audit({ category: "admin", action: "limit.usage_reset", actorId: actor.userId, targetType: "user", targetId: userId, meta: { limit: key ?? "all" } }, req);
}

/* ───────────── Roles ───────────── */
export async function listRoles() {
  const roles = await db().select().from(schema.roles).orderBy(desc(schema.roles.isSystem), schema.roles.name);
  const perms = await db().select().from(schema.rolePermissions);
  const users = await db().select({ roleId: schema.userRoles.roleId, n: count }).from(schema.userRoles).groupBy(schema.userRoles.roleId);
  return {
    roles: roles.map((r) => ({ key: r.key, name: r.name, description: r.description, isSystem: r.isSystem, permissions: perms.filter((p) => p.roleId === r.id).map((p) => p.permissionKey).sort(), users: users.find((u) => u.roleId === r.id)?.n ?? 0 })),
    catalog: Object.entries(PERMISSIONS).map(([key, description]) => ({ key, module: key.split(".")[0], description, reserved: RESERVED_PERMISSIONS.includes(key as PermissionKey) })),
  };
}
function checkPermissions(keys: string[]) {
  const bad = keys.filter((k) => !(k in PERMISSIONS));
  if (bad.length) throw err.validation({ permissions: `Unknown permission: ${bad.join(", ")}` });
  return [...new Set(keys)] as PermissionKey[];
}
/** A role can only hand out permissions its author holds, so nobody can promote themselves through a role. */
function withinOwn(actor: AuthContext, keys: PermissionKey[]) {
  const over = keys.filter((k) => !can(actor.grants, k));
  if (over.length) throw err.forbidden(`You cannot grant permissions you do not have: ${over.join(", ")}`);
}
export async function createRole(actor: AuthContext, input: { key: string; name: string; description?: string; permissions: string[] }, req: RequestMeta) {
  const keys = checkPermissions(input.permissions);
  withinOwn(actor, keys);
  const [dup] = await db().select({ id: schema.roles.id }).from(schema.roles).where(eq(schema.roles.key, input.key));
  if (dup) throw err.conflict("A role with this key already exists.");
  await db().transaction(async (tx) => {
    const [role] = await tx.insert(schema.roles).values({ key: input.key, name: input.name, description: input.description, isSystem: false }).returning({ id: schema.roles.id });
    if (keys.length) await tx.insert(schema.rolePermissions).values(keys.map((k) => ({ roleId: role.id, permissionKey: k })));
  });
  await audit({ category: "admin", action: "role.created", actorId: actor.userId, targetType: "role", targetId: input.key, meta: { permissions: keys } }, req);
}
async function customRole(key: string) {
  const [role] = await db().select().from(schema.roles).where(eq(schema.roles.key, key));
  if (!role) throw err.notFound("Role");
  if (role.isSystem) throw err.forbidden("System roles cannot be changed.");
  return role;
}
export async function updateRole(actor: AuthContext, key: string, patch: { name?: string; description?: string; permissions?: string[] }, req: RequestMeta) {
  const role = await customRole(key);
  const keys = patch.permissions ? checkPermissions(patch.permissions) : undefined;
  if (keys) withinOwn(actor, keys);
  await db().transaction(async (tx) => {
    if (patch.name !== undefined || patch.description !== undefined) await tx.update(schema.roles).set({ name: patch.name, description: patch.description }).where(eq(schema.roles.id, role.id));
    if (keys) {
      await tx.delete(schema.rolePermissions).where(eq(schema.rolePermissions.roleId, role.id));
      if (keys.length) await tx.insert(schema.rolePermissions).values(keys.map((k) => ({ roleId: role.id, permissionKey: k })));
    }
  });
  await audit({ category: "admin", action: "role.updated", actorId: actor.userId, targetType: "role", targetId: key, meta: { permissions: keys } }, req);
}
export async function deleteRole(actor: AuthContext, key: string, req: RequestMeta) {
  const role = await customRole(key);
  const [{ n }] = await db().select({ n: count }).from(schema.userRoles).where(eq(schema.userRoles.roleId, role.id));
  if (n > 0) throw err.conflict(`This role is assigned to ${n} ${n === 1 ? "user" : "users"}. Remove it from them first.`);
  await db().delete(schema.roles).where(eq(schema.roles.id, role.id));
  await audit({ category: "admin", action: "role.deleted", actorId: actor.userId, targetType: "role", targetId: key }, req);
}

/* ───────────── Plugins ───────────── */
export const listPlugins = () => db().select({ id: schema.plugins.id, name: schema.plugins.name, category: schema.plugins.category, version: schema.plugins.version, status: schema.plugins.status, manifest: schema.plugins.manifest, updatedAt: schema.plugins.updatedAt }).from(schema.plugins).orderBy(schema.plugins.name);
export async function setPluginStatus(actor: AuthContext, id: string, status: "active" | "inactive", req: RequestMeta) {
  const [row] = await db().update(schema.plugins).set({ status }).where(eq(schema.plugins.id, id)).returning({ id: schema.plugins.id, status: schema.plugins.status });
  if (!row) throw err.notFound("Plugin");
  await audit({ category: "admin", action: `plugin.${status === "active" ? "activated" : "deactivated"}`, actorId: actor.userId, targetType: "plugin", targetId: id }, req);
  return row;
}

/* ───────────── Activity lists ───────────── */
export async function listJobs(page: number, pageSize: number, status?: string) {
  const where = status ? eq(schema.backgroundJobs.status, status) : undefined;
  const rows = await db().select({ id: schema.backgroundJobs.id, name: schema.backgroundJobs.name, status: schema.backgroundJobs.status, attempts: schema.backgroundJobs.attempts, error: schema.backgroundJobs.error, createdAt: schema.backgroundJobs.createdAt, finishedAt: schema.backgroundJobs.finishedAt }).from(schema.backgroundJobs).where(where).orderBy(desc(schema.backgroundJobs.createdAt)).limit(pageSize).offset((page - 1) * pageSize);
  const [{ total }] = await db().select({ total: count }).from(schema.backgroundJobs).where(where);
  return { rows, total };
}
export async function listLogins(page: number, pageSize: number, success?: boolean) {
  const where = success === undefined ? undefined : eq(schema.loginEvents.success, success);
  const rows = await db().select({ id: schema.loginEvents.id, email: schema.loginEvents.email, success: schema.loginEvents.success, reason: schema.loginEvents.reason, ip: schema.loginEvents.ip, createdAt: schema.loginEvents.createdAt }).from(schema.loginEvents).where(where).orderBy(desc(schema.loginEvents.createdAt)).limit(pageSize).offset((page - 1) * pageSize);
  const [{ total }] = await db().select({ total: count }).from(schema.loginEvents).where(where);
  return { rows, total };
}

/* ───────────── Statistics ───────────── */
export async function stats(days: number) {
  // Whole UTC days, today included, so every series has exactly `days` points.
  const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
  const since = new Date(today.getTime() - (days - 1) * 86_400_000);
  const dayList = Array.from({ length: days }, (_, i) => new Date(since.getTime() + i * 86_400_000).toISOString().slice(0, 10));
  const one = async (q: Promise<{ n: number }[]>) => (await q)[0].n;
  const series = async (table: "users" | "search_history" | "login_events") => {
    const r = await db().execute<{ day: string; n: number }>(sql`select to_char(date_trunc('day', created_at at time zone 'UTC'), 'YYYY-MM-DD') as day, count(*)::int as n from ${sql.raw(table)} where created_at >= ${since.toISOString()} group by 1 order by 1`);
    return dayList.map((day) => ({ day, n: r.rows.find((x) => x.day === day)?.n ?? 0 }));
  };
  const providerDaily = await db().execute<{ day: string; status: string; n: number }>(sql`select to_char(date_trunc('day', created_at at time zone 'UTC'), 'YYYY-MM-DD') as day, status, count(*)::int as n from provider_requests where created_at >= ${since.toISOString()} group by 1, 2 order by 1`);
  const byPlan = await db().select({ plan: schema.plans.name, n: count }).from(schema.subscriptions).innerJoin(schema.plans, eq(schema.plans.id, schema.subscriptions.planId)).where(and(eq(schema.subscriptions.status, "active"), or(isNull(schema.subscriptions.currentPeriodEnd), gt(schema.subscriptions.currentPeriodEnd, new Date())))).groupBy(schema.plans.name);
  const topKeywords = await db().select({ keyword: schema.searchHistory.keyword, n: count }).from(schema.searchHistory).where(gt(schema.searchHistory.createdAt, since)).groupBy(schema.searchHistory.keyword).orderBy(desc(count)).limit(8);
  const [sim] = await db().select({ cents: sql<number>`coalesce(sum(${schema.transactions.amountCents}), 0)::int` }).from(schema.transactions).where(and(eq(schema.transactions.status, "succeeded"), gt(schema.transactions.createdAt, since)));
  return {
    days,
    totals: {
      users: await one(db().select({ n: count }).from(schema.users).where(isNull(schema.users.deletedAt))),
      newUsers: await one(db().select({ n: count }).from(schema.users).where(gt(schema.users.createdAt, since))),
      suspended: await one(db().select({ n: count }).from(schema.users).where(inArray(schema.users.status, ["suspended", "banned"]))),
      paidSubscriptions: byPlan.reduce((s, p) => s + p.n, 0),
      searches: await one(db().select({ n: count }).from(schema.searchHistory).where(gt(schema.searchHistory.createdAt, since))),
      providerCalls: await one(db().select({ n: count }).from(schema.providerRequests).where(gt(schema.providerRequests.createdAt, since))),
      providerErrors: await one(db().select({ n: count }).from(schema.providerRequests).where(and(gt(schema.providerRequests.createdAt, since), inArray(schema.providerRequests.status, ["error", "timeout", "rate_limited"])))),
      failedJobs: await one(db().select({ n: count }).from(schema.backgroundJobs).where(and(eq(schema.backgroundJobs.status, "failed"), gt(schema.backgroundJobs.createdAt, since)))),
      failedLogins: await one(db().select({ n: count }).from(schema.loginEvents).where(and(eq(schema.loginEvents.success, false), gt(schema.loginEvents.createdAt, since)))),
      simulatedRevenueCents: sim.cents,
    },
    registrations: await series("users"),
    searches: await series("search_history"),
    providerDaily: providerDaily.rows,
    subscriptionsByPlan: byPlan,
    topKeywords,
  };
}
