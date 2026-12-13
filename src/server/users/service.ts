import { desc, eq } from "drizzle-orm";
import { audit, type RequestMeta } from "../audit";
import { db, schema } from "../db/client";

export async function getProfile(userId: string) {
  const [p] = await db().select().from(schema.userProfiles).where(eq(schema.userProfiles.userId, userId));
  return { name: p?.name ?? "", timezone: p?.timezone ?? "UTC", defaultCountry: p?.defaultCountry ?? "US", colorMode: p?.colorMode ?? "system" };
}
export async function updateProfile(userId: string, patch: Partial<{ name: string; timezone: string; defaultCountry: string; colorMode: string }>, req: RequestMeta) {
  await db().update(schema.userProfiles).set(patch).where(eq(schema.userProfiles.userId, userId));
  await audit({ category: "user", action: "user.profile_updated", actorId: userId, meta: { fields: Object.keys(patch) } }, req);
  return getProfile(userId);
}
export async function listNotifications(userId: string, limit = 20) {
  return db().select().from(schema.notifications).where(eq(schema.notifications.userId, userId)).orderBy(desc(schema.notifications.createdAt)).limit(limit);
}
