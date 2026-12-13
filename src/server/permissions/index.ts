import { eq, inArray } from "drizzle-orm";
import { db, schema, type DbOrTx } from "../db/client";
import { err } from "../core/errors";
import { PERMISSIONS, SYSTEM_ROLES, type PermissionKey } from "./catalog";

export interface Grants {
  roles: string[];
  permissions: Set<string>;
  isSuperAdmin: boolean;
}

export async function loadGrants(userId: string, tx: DbOrTx = db()): Promise<Grants> {
  const roleRows = await tx
    .select({ id: schema.roles.id, key: schema.roles.key })
    .from(schema.userRoles)
    .innerJoin(schema.roles, eq(schema.roles.id, schema.userRoles.roleId))
    .where(eq(schema.userRoles.userId, userId));
  const isSuperAdmin = roleRows.some((r) => r.key === "super_admin");
  const perms = roleRows.length
    ? await tx.select({ key: schema.rolePermissions.permissionKey }).from(schema.rolePermissions).where(inArray(schema.rolePermissions.roleId, roleRows.map((r) => r.id)))
    : [];
  return { roles: roleRows.map((r) => r.key), permissions: new Set(perms.map((p) => p.key)), isSuperAdmin };
}

export function can(grants: Grants, permission: PermissionKey) {
  return grants.isSuperAdmin || grants.permissions.has(permission);
}
export function requirePermission(grants: Grants, permission: PermissionKey) {
  if (!can(grants, permission)) throw err.forbidden();
}

/** Idempotent: inserts the permission catalog and system roles, and re-syncs system role grants. */
export async function seedPermissions(tx: DbOrTx = db()) {
  const entries = Object.entries(PERMISSIONS).map(([key, description]) => ({ key, module: key.split(".")[0], description }));
  for (const e of entries) {
    await tx.insert(schema.permissions).values(e).onConflictDoUpdate({ target: schema.permissions.key, set: { description: e.description, module: e.module } });
  }
  for (const role of SYSTEM_ROLES) {
    const [row] = await tx
      .insert(schema.roles)
      .values({ key: role.key, name: role.name, description: role.description, isSystem: true })
      .onConflictDoUpdate({ target: schema.roles.key, set: { name: role.name, description: role.description, isSystem: true } })
      .returning({ id: schema.roles.id });
    await tx.delete(schema.rolePermissions).where(eq(schema.rolePermissions.roleId, row.id));
    const keys = role.permissions === "*" ? Object.keys(PERMISSIONS) : role.permissions;
    if (keys.length) await tx.insert(schema.rolePermissions).values(keys.map((k) => ({ roleId: row.id, permissionKey: k })));
  }
}

export async function assignRole(userId: string, roleKey: string, grantedBy: string | null = null, tx: DbOrTx = db()) {
  const [role] = await tx.select().from(schema.roles).where(eq(schema.roles.key, roleKey));
  if (!role) throw err.notFound("Role");
  await tx.insert(schema.userRoles).values({ userId, roleId: role.id, grantedBy }).onConflictDoNothing();
}
