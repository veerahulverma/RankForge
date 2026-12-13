import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, isNull, or, sql } from "drizzle-orm";
import { err } from "../core/errors";
import { db, schema, type DbOrTx } from "../db/client";
import { getSetting } from "../settings";
import { activePlan, getUsage } from "./usage";

export { BILLING_CYCLES as CYCLES } from "@/modules/platform/constants";

function periodEnd(start: Date, cycle: string): Date | null {
  const d = new Date(start);
  if (cycle === "monthly") d.setUTCMonth(d.getUTCMonth() + 1);
  else if (cycle === "quarterly") d.setUTCMonth(d.getUTCMonth() + 3);
  else if (cycle === "annual") d.setUTCFullYear(d.getUTCFullYear() + 1);
  else return null;
  return d;
}

/* ── Limit definitions ── */
export interface LimitInput { key: string; name: string; description?: string | null; unit: string; period: string; chargeOnCacheHit: boolean; enabled: boolean }
export const listLimits = () => db().select().from(schema.limitDefinitions).orderBy(asc(schema.limitDefinitions.name));
export async function createLimit(input: LimitInput) {
  const [dup] = await db().select({ id: schema.limitDefinitions.id }).from(schema.limitDefinitions).where(eq(schema.limitDefinitions.key, input.key));
  if (dup) throw err.conflict("A limit with this key already exists.");
  const [row] = await db().insert(schema.limitDefinitions).values(input).returning();
  return row;
}
export async function updateLimit(key: string, patch: Partial<Omit<LimitInput, "key">>) {
  const [row] = await db().update(schema.limitDefinitions).set(patch).where(eq(schema.limitDefinitions.key, key)).returning();
  if (!row) throw err.notFound("Limit");
  return row;
}
export async function deleteLimit(key: string) {
  const [row] = await db().delete(schema.limitDefinitions).where(eq(schema.limitDefinitions.key, key)).returning({ id: schema.limitDefinitions.id });
  if (!row) throw err.notFound("Limit");
}

/* ── Plans ── */
export interface PlanInput { slug: string; name: string; description?: string | null; kind: string; priceCents: number; currency: string; billingCycle: string; isPublic: boolean; displayOrder: number }

async function withLimits(plans: (typeof schema.plans.$inferSelect)[]) {
  const rows = await db().select({ planId: schema.planLimits.planId, key: schema.limitDefinitions.key, value: schema.planLimits.value }).from(schema.planLimits).innerJoin(schema.limitDefinitions, eq(schema.limitDefinitions.id, schema.planLimits.limitId));
  const subs = await db().select({ planId: schema.subscriptions.planId, n: sql<number>`count(*)::int` }).from(schema.subscriptions).where(or(eq(schema.subscriptions.status, "active"), eq(schema.subscriptions.status, "trialing"))).groupBy(schema.subscriptions.planId);
  return plans.map((p) => ({
    ...p,
    limits: Object.fromEntries(rows.filter((r) => r.planId === p.id).map((r) => [r.key, r.value])) as Record<string, number | null>,
    activeSubscriptions: subs.find((s) => s.planId === p.id)?.n ?? 0,
  }));
}
export async function listPlans(opts: { includeArchived?: boolean; publicOnly?: boolean } = {}) {
  const plans = await db().select().from(schema.plans)
    .where(and(opts.includeArchived ? undefined : isNull(schema.plans.archivedAt), opts.publicOnly ? eq(schema.plans.isPublic, true) : undefined))
    .orderBy(asc(schema.plans.displayOrder), asc(schema.plans.priceCents));
  return withLimits(plans);
}
export async function createPlan(input: PlanInput) {
  const [dup] = await db().select({ id: schema.plans.id }).from(schema.plans).where(eq(schema.plans.slug, input.slug));
  if (dup) throw err.conflict("A plan with this slug already exists.");
  const [row] = await db().insert(schema.plans).values(input).returning();
  return (await withLimits([row]))[0];
}
async function planBySlug(slug: string, tx: DbOrTx = db()) {
  const [plan] = await tx.select().from(schema.plans).where(eq(schema.plans.slug, slug));
  if (!plan) throw err.notFound("Plan");
  return plan;
}
export async function updatePlan(slug: string, patch: Partial<Omit<PlanInput, "slug">> & { archived?: boolean }) {
  const plan = await planBySlug(slug);
  const { archived, ...rest } = patch;
  if (archived === true && (await getSetting("billing.default_plan")) === slug) throw err.conflict("This is the default plan. Choose another default plan in Settings before archiving it.");
  const [row] = await db().update(schema.plans).set({ ...rest, ...(archived === undefined ? {} : { archivedAt: archived ? new Date() : null }) }).where(eq(schema.plans.id, plan.id)).returning();
  return (await withLimits([row]))[0];
}
/** Replaces a plan's limit values. `null` = unlimited; a key left out is removed (not included in the plan). */
export async function setPlanLimits(slug: string, limits: Record<string, number | null>) {
  const plan = await planBySlug(slug);
  const defs = await db().select().from(schema.limitDefinitions);
  const unknown = Object.keys(limits).filter((k) => !defs.some((d) => d.key === k));
  if (unknown.length) throw err.validation({ limits: `Unknown limit: ${unknown.join(", ")}` });
  await db().transaction(async (tx) => {
    await tx.delete(schema.planLimits).where(eq(schema.planLimits.planId, plan.id));
    const rows = Object.entries(limits).map(([k, value]) => ({ planId: plan.id, limitId: defs.find((d) => d.key === k)!.id, value }));
    if (rows.length) await tx.insert(schema.planLimits).values(rows);
  });
  return (await withLimits([plan]))[0];
}

/* ── Subscriptions and simulated billing ── */
async function startSubscription(userId: string, plan: typeof schema.plans.$inferSelect, opts: { periodEnd?: Date | null; charge: boolean; actor: "user" | "admin" }, tx: DbOrTx) {
  const now = new Date();
  await tx.update(schema.subscriptions).set({ status: "canceled" }).where(and(eq(schema.subscriptions.userId, userId), or(eq(schema.subscriptions.status, "active"), eq(schema.subscriptions.status, "trialing"))));
  const [sub] = await tx.insert(schema.subscriptions).values({ userId, planId: plan.id, status: "active", currentPeriodStart: now, currentPeriodEnd: opts.periodEnd === undefined ? periodEnd(now, plan.billingCycle) : opts.periodEnd }).returning();
  if (opts.charge && plan.priceCents > 0) {
    const number = `INV-${now.getUTCFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
    const [inv] = await tx.insert(schema.invoices).values({ number, userId, subscriptionId: sub.id, status: "paid", subtotalCents: plan.priceCents, totalCents: plan.priceCents, currency: plan.currency, lines: [{ description: `${plan.name} plan (${plan.billingCycle})`, amountCents: plan.priceCents, quantity: 1 }], paidAt: now }).returning({ id: schema.invoices.id });
    // Phase 1: no money moves. The gateway is recorded as "simulated" so these rows can never be mistaken for revenue.
    await tx.insert(schema.transactions).values({ invoiceId: inv.id, userId, type: "payment", status: "succeeded", amountCents: plan.priceCents, currency: plan.currency, gateway: "simulated", gatewayReference: `sim_${randomBytes(8).toString("hex")}` });
  }
  return sub;
}

/** User picks a plan. Only public, non-archived plans can be chosen; payment is simulated. */
export async function subscribe(userId: string, slug: string) {
  const plan = await planBySlug(slug);
  if (plan.archivedAt || !plan.isPublic) throw err.notFound("Plan");
  const current = await activePlan(userId);
  if (current.plan?.id === plan.id && !current.subscription?.cancelAtPeriodEnd) throw err.conflict("You are already on this plan.");
  await db().transaction((tx) => startSubscription(userId, plan, { charge: true, actor: "user" }, tx));
  return mySubscription(userId);
}
export async function cancelSubscription(userId: string) {
  const current = await activePlan(userId);
  if (!current.subscription) throw err.conflict("You have no paid subscription to cancel.");
  // With an end date the plan stays until then; without one (lifetime) it ends now.
  if (current.subscription.currentPeriodEnd) await db().update(schema.subscriptions).set({ cancelAtPeriodEnd: true }).where(eq(schema.subscriptions.id, current.subscription.id));
  else await db().update(schema.subscriptions).set({ status: "canceled" }).where(eq(schema.subscriptions.id, current.subscription.id));
  return mySubscription(userId);
}
/** Admin assigns a plan directly: no invoice, optional custom end date. `slug: null` removes the subscription. */
export async function adminSetPlan(userId: string, slug: string | null, periodEndAt?: Date | null) {
  if (slug === null) {
    await db().update(schema.subscriptions).set({ status: "canceled" }).where(and(eq(schema.subscriptions.userId, userId), or(eq(schema.subscriptions.status, "active"), eq(schema.subscriptions.status, "trialing"))));
    return;
  }
  const plan = await planBySlug(slug);
  if (plan.archivedAt) throw err.validation({ plan: "This plan is archived." });
  if (periodEndAt && periodEndAt <= new Date()) throw err.validation({ periodEnd: "The end date must be in the future." });
  await db().transaction((tx) => startSubscription(userId, plan, { charge: false, actor: "admin", periodEnd: periodEndAt }, tx));
}

export async function mySubscription(userId: string) {
  const ap = await activePlan(userId);
  const invoices = await db().select({ number: schema.invoices.number, status: schema.invoices.status, totalCents: schema.invoices.totalCents, currency: schema.invoices.currency, createdAt: schema.invoices.createdAt, lines: schema.invoices.lines })
    .from(schema.invoices).where(eq(schema.invoices.userId, userId)).orderBy(desc(schema.invoices.createdAt)).limit(12);
  return {
    plan: ap.plan ? { slug: ap.plan.slug, name: ap.plan.name, description: ap.plan.description, priceCents: ap.plan.priceCents, currency: ap.plan.currency, billingCycle: ap.plan.billingCycle } : null,
    isDefault: ap.isDefault,
    periodEnd: ap.subscription?.currentPeriodEnd ?? null,
    cancelAtPeriodEnd: ap.subscription?.cancelAtPeriodEnd ?? false,
    billingSimulated: true,
    usage: await getUsage(userId),
    invoices,
  };
}

export async function adminBilling(page: number, pageSize: number) {
  const rows = await db()
    .select({ id: schema.transactions.id, email: schema.users.email, type: schema.transactions.type, status: schema.transactions.status, amountCents: schema.transactions.amountCents, currency: schema.transactions.currency, gateway: schema.transactions.gateway, invoice: schema.invoices.number, createdAt: schema.transactions.createdAt })
    .from(schema.transactions).innerJoin(schema.users, eq(schema.users.id, schema.transactions.userId)).leftJoin(schema.invoices, eq(schema.invoices.id, schema.transactions.invoiceId))
    .orderBy(desc(schema.transactions.createdAt)).limit(pageSize).offset((page - 1) * pageSize);
  const [{ total }] = await db().select({ total: sql<number>`count(*)::int` }).from(schema.transactions);
  return { rows, total };
}

/**
 * First-run data only: when the installation has no plans and no limits, create a starting set.
 * These are ordinary rows; admins can change, archive or replace every one of them.
 */
export async function seedBillingDefaults(tx: DbOrTx = db()) {
  const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(schema.plans);
  const [{ m }] = await tx.select({ m: sql<number>`count(*)::int` }).from(schema.limitDefinitions);
  if (n > 0 || m > 0) return false;
  const limits = await tx.insert(schema.limitDefinitions).values([
    { key: "keyword.searches", name: "Keyword searches", description: "New keyword lookups. Re-opening a search from the last 24 hours is not counted again.", unit: "searches", period: "day", chargeOnCacheHit: true },
    { key: "keyword.results_per_search", name: "Results per search", description: "Most keyword ideas returned by one search.", unit: "rows", period: "request", chargeOnCacheHit: false },
  ]).returning();
  const plans = await tx.insert(schema.plans).values([
    { slug: "free", name: "Free", description: "Try keyword research.", kind: "free", priceCents: 0, billingCycle: "none", displayOrder: 1 },
    { slug: "pro", name: "Pro", description: "For regular keyword research.", kind: "recurring", priceCents: 4900, billingCycle: "monthly", displayOrder: 2 },
    { slug: "business", name: "Business", description: "For teams and heavy use.", kind: "recurring", priceCents: 14900, billingCycle: "monthly", displayOrder: 3 },
  ]).returning();
  const values: Record<string, [number | null, number | null]> = { free: [10, 100], pro: [300, 1000], business: [null, null] };
  await tx.insert(schema.planLimits).values(plans.flatMap((p) => limits.map((l, i) => ({ planId: p.id, limitId: l.id, value: values[p.slug][i] }))));
  return true;
}

/**
 * One-time data for the keyword tools added in Stage 6 (lists, saved filters, exports): limit
 * definitions and starting values for the starter plans that still exist. Runs once per installation
 * (remembered in `system_settings`), so limits an admin later deletes or changes are not put back.
 */
export async function seedKeywordToolLimits(tx: DbOrTx = db()) {
  const FLAG = "internal.seeded.keyword_tools";
  const [done] = await tx.select({ key: schema.systemSettings.key }).from(schema.systemSettings).where(eq(schema.systemSettings.key, FLAG));
  if (done) return false;
  const defs = [
    { key: "keyword.lists", name: "Keyword lists", description: "How many keyword lists an account can keep.", unit: "lists", period: "request", values: { free: 3, pro: 50, business: null } },
    { key: "keyword.list_keywords", name: "Keywords per list", description: "Most keywords one list can hold.", unit: "keywords", period: "request", values: { free: 200, pro: 5000, business: null } },
    { key: "keyword.saved_filters", name: "Saved filters", description: "How many saved filters an account can keep.", unit: "filters", period: "request", values: { free: 5, pro: 100, business: null } },
    { key: "keyword.exports", name: "Exports", description: "Export files created (CSV, XLSX or JSON). A failed export is not counted.", unit: "exports", period: "day", values: { free: 5, pro: 100, business: null } },
  ] as const;
  const plans = await tx.select({ id: schema.plans.id, slug: schema.plans.slug }).from(schema.plans);
  for (const d of defs) {
    const [row] = await tx.insert(schema.limitDefinitions).values({ key: d.key, name: d.name, description: d.description, unit: d.unit, period: d.period, chargeOnCacheHit: true }).onConflictDoNothing().returning({ id: schema.limitDefinitions.id });
    if (!row) continue; // an admin already defined this key
    const values = plans.filter((p) => p.slug in d.values).map((p) => ({ planId: p.id, limitId: row.id, value: d.values[p.slug as keyof typeof d.values] }));
    if (values.length) await tx.insert(schema.planLimits).values(values).onConflictDoNothing();
  }
  await tx.insert(schema.systemSettings).values({ key: FLAG, value: true });
  return true;
}
