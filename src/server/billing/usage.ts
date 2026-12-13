import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { AppError, err } from "../core/errors";
import { db, schema } from "../db/client";
import { getSetting } from "../settings";

/** Periods the engine can enforce. "request" is a per-request cap (no counter). */
import { LIMIT_PERIODS as PERIODS } from "@/modules/platform/constants";
export { PERIODS };
export type Period = (typeof PERIODS)[number];

export interface ActivePlan {
  plan: typeof schema.plans.$inferSelect | null;
  subscription: typeof schema.subscriptions.$inferSelect | null;
  /** True when the user has no live subscription and the default plan applies. */
  isDefault: boolean;
}

/** The plan in force for a user. Subscriptions whose period has ended are marked expired here. */
export async function activePlan(userId: string): Promise<ActivePlan> {
  const now = new Date();
  const subs = await db().select().from(schema.subscriptions).where(and(eq(schema.subscriptions.userId, userId), or(eq(schema.subscriptions.status, "active"), eq(schema.subscriptions.status, "trialing"))));
  let live: (typeof subs)[number] | null = null;
  for (const s of subs) {
    if (s.currentPeriodEnd && s.currentPeriodEnd <= now) await db().update(schema.subscriptions).set({ status: "expired" }).where(eq(schema.subscriptions.id, s.id));
    else if (!live || s.createdAt > live.createdAt) live = s;
  }
  if (live) {
    const [plan] = await db().select().from(schema.plans).where(eq(schema.plans.id, live.planId));
    if (plan) return { plan, subscription: live, isDefault: false };
  }
  const slug = await getSetting("billing.default_plan");
  const [plan] = await db().select().from(schema.plans).where(and(eq(schema.plans.slug, slug), isNull(schema.plans.archivedAt)));
  return { plan: plan ?? null, subscription: null, isDefault: true };
}

function periodBounds(period: string, now: Date, sub: ActivePlan["subscription"]): { start: Date; end: Date | null } {
  const d = new Date(now);
  const utc = (y: number, m: number, day: number, h = 0, min = 0) => new Date(Date.UTC(y, m, day, h, min));
  const [y, m, day, h, min] = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes()];
  switch (period) {
    case "minute": return { start: utc(y, m, day, h, min), end: utc(y, m, day, h, min + 1) };
    case "hour": return { start: utc(y, m, day, h), end: utc(y, m, day, h + 1) };
    case "day": return { start: utc(y, m, day), end: utc(y, m, day + 1) };
    case "week": { const back = (d.getUTCDay() + 6) % 7; return { start: utc(y, m, day - back), end: utc(y, m, day - back + 7) }; }
    case "month": return { start: utc(y, m, 1), end: utc(y, m + 1, 1) };
    case "billing_cycle": return sub ? { start: sub.currentPeriodStart, end: sub.currentPeriodEnd } : { start: utc(y, m, 1), end: utc(y, m + 1, 1) };
    default: return { start: new Date(0), end: null }; // lifetime
  }
}

export interface LimitState {
  key: string;
  name: string;
  description: string | null;
  unit: string;
  period: string;
  /** null = unlimited. */
  limit: number | null;
  used: number;
  remaining: number | null;
  resetsAt: string | null;
  source: "override" | "plan" | "none";
}

async function resolve(userId: string, key?: string) {
  const ap = await activePlan(userId);
  const defs = await db().select().from(schema.limitDefinitions).where(and(eq(schema.limitDefinitions.enabled, true), key ? eq(schema.limitDefinitions.key, key) : undefined));
  if (!defs.length) return { ap, items: [] };
  const planRows = ap.plan ? await db().select().from(schema.planLimits).where(eq(schema.planLimits.planId, ap.plan.id)) : [];
  const overrides = await db().select().from(schema.userLimitOverrides).where(and(eq(schema.userLimitOverrides.userId, userId), or(isNull(schema.userLimitOverrides.expiresAt), gt(schema.userLimitOverrides.expiresAt, new Date()))));
  const items = defs.map((def) => {
    const o = overrides.find((x) => x.limitId === def.id);
    const p = planRows.find((x) => x.limitId === def.id);
    // Override wins over the plan. A limit the plan does not list is not included in it (0).
    const source: LimitState["source"] = o ? "override" : p ? "plan" : "none";
    const limit = o ? o.value : p ? p.value : 0;
    return { def, limit, source, bounds: periodBounds(def.period, new Date(), ap.subscription) };
  });
  return { ap, items };
}

export async function getUsage(userId: string): Promise<LimitState[]> {
  const { items } = await resolve(userId);
  const counters = await db().select().from(schema.usageCounters).where(eq(schema.usageCounters.userId, userId));
  return items
    .map(({ def, limit, source, bounds }) => {
      const used = def.period === "request" ? 0 : (counters.find((c) => c.limitId === def.id && c.periodStart.getTime() === bounds.start.getTime())?.used ?? 0);
      return { key: def.key, name: def.name, description: def.description, unit: def.unit, period: def.period, limit, used, remaining: limit === null ? null : Math.max(0, limit - used), resetsAt: def.period === "request" ? null : (bounds.end?.toISOString() ?? null), source };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Per-request cap (period "request"), e.g. rows returned per search. null = no cap; undefined = limit not defined. */
export async function capFor(userId: string, key: string): Promise<number | null | undefined> {
  const { items } = await resolve(userId, key);
  return items.length ? items[0].limit : undefined;
}

export interface Charge {
  key: string;
  amount: number;
  charged: boolean;
  chargeOnCacheHit: boolean;
  limitId?: string;
  periodStart?: Date;
}

/**
 * Takes `amount` from a counted limit, or throws `limit_exceeded`. One SQL statement does the
 * check and the increment, so parallel requests can never push a counter past its limit.
 * A limit that is not defined or is disabled is not enforced.
 */
export async function consume(userId: string, key: string, amount = 1, meta?: Record<string, unknown>): Promise<Charge> {
  const { items } = await resolve(userId, key);
  const item = items[0];
  if (!item || item.def.period === "request") return { key, amount, charged: false, chargeOnCacheHit: false };
  const { def, limit, bounds } = item;
  const refuse = (used: number) =>
    new AppError(
      "limit_exceeded",
      limit === 0 ? `Your plan does not include ${def.name.toLowerCase()}.` : `You have used all ${limit} ${def.name.toLowerCase()} for this ${def.period === "billing_cycle" ? "billing period" : def.period}.`,
      { limit: def.key, allowed: limit, used, resetsAt: bounds.end?.toISOString() ?? null },
    );
  if (limit !== null && amount > limit) throw refuse(0);
  const rows = await db().execute<{ used: string }>(sql`
    insert into usage_counters (user_id, limit_id, period_start, used)
    values (${userId}, ${def.id}, ${bounds.start.toISOString()}, ${amount})
    on conflict (user_id, limit_id, period_start) do update
      set used = usage_counters.used + ${amount}, updated_at = now()
      where ${limit === null ? sql`true` : sql`usage_counters.used + ${amount} <= ${limit}`}
    returning used`);
  if (!rows.rows.length) throw refuse(limit ?? 0);
  await db().insert(schema.usageEvents).values({ userId, limitId: def.id, type: "consume", amount, meta });
  return { key, amount, charged: true, chargeOnCacheHit: def.chargeOnCacheHit, limitId: def.id, periodStart: bounds.start };
}

/** Gives a charge back (provider failed, or a cache hit that the limit does not bill). */
export async function refund(userId: string, charge: Charge, reason: string) {
  if (!charge.charged || !charge.limitId || !charge.periodStart) return;
  await db().update(schema.usageCounters).set({ used: sql`greatest(0, ${schema.usageCounters.used} - ${charge.amount})` })
    .where(and(eq(schema.usageCounters.userId, userId), eq(schema.usageCounters.limitId, charge.limitId), eq(schema.usageCounters.periodStart, charge.periodStart)));
  await db().insert(schema.usageEvents).values({ userId, limitId: charge.limitId, type: "refund", amount: charge.amount, meta: { reason } });
}

export async function resetUsage(userId: string, key: string | undefined, actorId: string) {
  const defs = await db().select().from(schema.limitDefinitions).where(key ? eq(schema.limitDefinitions.key, key) : undefined);
  if (key && !defs.length) throw err.notFound("Limit");
  for (const def of defs) {
    const cleared = await db().delete(schema.usageCounters).where(and(eq(schema.usageCounters.userId, userId), eq(schema.usageCounters.limitId, def.id))).returning({ used: schema.usageCounters.used });
    if (cleared.length) await db().insert(schema.usageEvents).values({ userId, limitId: def.id, type: "reset", amount: cleared.reduce((s, c) => s + c.used, 0), meta: { actorId } });
  }
}
