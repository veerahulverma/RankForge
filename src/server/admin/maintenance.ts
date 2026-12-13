import { and, inArray, lt } from "drizzle-orm";
import { db, schema } from "../db/client";
import { getSetting } from "../settings";

/**
 * Deletes operational log rows older than the `logs.retention_days` setting so these tables do not grow
 * without bound. The audit log is never pruned here, and usage counters (what limits are enforced on)
 * are separate rows that this does not touch. The setting's minimum keeps a full month of provider
 * requests, which monthly account quotas are counted from.
 */
export async function pruneLogs(now = new Date()) {
  const days = await getSetting("logs.retention_days");
  const before = new Date(now.getTime() - days * 86_400_000);
  const count = async (q: Promise<{ id: string }[]>) => (await q).length;
  return {
    providerRequests: await count(db().delete(schema.providerRequests).where(lt(schema.providerRequests.createdAt, before)).returning({ id: schema.providerRequests.id })),
    loginEvents: await count(db().delete(schema.loginEvents).where(lt(schema.loginEvents.createdAt, before)).returning({ id: schema.loginEvents.id })),
    usageEvents: await count(db().delete(schema.usageEvents).where(lt(schema.usageEvents.createdAt, before)).returning({ id: schema.usageEvents.id })),
    backgroundJobs: await count(db().delete(schema.backgroundJobs).where(and(inArray(schema.backgroundJobs.status, ["completed", "failed"]), lt(schema.backgroundJobs.createdAt, before))).returning({ id: schema.backgroundJobs.id })),
  };
}
