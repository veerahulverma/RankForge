import { z } from "zod";
import { MAX_KEYWORDS_PER_REQUEST } from "@/modules/platform/constants";
import { listAuditLogs } from "../audit";
import { sql } from "drizzle-orm";
import { db } from "../db/client";
import { kv } from "../cache/store";
import * as auth from "../auth/service";
import { passwordSchema } from "../auth/passwords";
import { getProfile, listNotifications, updateProfile } from "../users/service";
import * as keywords from "../keywords/service";
import * as lists from "../keywords/lists";
import * as exportsSvc from "../keywords/exports";
import { viewSchema } from "@/modules/keyword-research/view";
import * as admin from "../admin/service";
import * as providers from "../providers/admin";
import { STRATEGIES } from "../providers/manager";
import * as plans from "../billing/plans";
import { getUsage, PERIODS } from "../billing/usage";
import { listSettings, setSetting } from "../settings";
import { audit } from "../audit";
import { CATEGORY_META } from "@/modules/keyword-research/constants";
import { EMPTY_FILTERS, type IdeaCategory, type Intent, type SortableColumn } from "@/modules/keyword-research/types";
import { buildOpenApi, clearSessionCookie, endpoint, sessionCookie, type EndpointDef, type EndpointResult } from "./endpoint";

const email = z.string().trim().toLowerCase().email("Enter a valid email address.").max(254);
const device = z.object({ id: z.string().max(200).optional(), name: z.string().max(100).optional(), platform: z.enum(["web", "ios", "android"]).optional(), appVersion: z.string().max(40).optional() }).optional();
const client = z.enum(["web", "mobile"]).default("web");
const code = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code.");
const uuid = z.string().uuid();

const csv = z.string().max(500).optional().transform((v) => (v ? v.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean) : []));
const kwQuery = z.object({ q: z.string().trim().min(1, "Enter a keyword.").max(200), country: z.string().length(2).optional() });
const paging = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25) });
const CATEGORY_IDS = CATEGORY_META.map((c) => c.id) as [string, ...string[]];

const listName = z.string().trim().min(1, "Enter a name.").max(80);
const listBody = z.object({ name: listName, description: z.string().trim().max(300).nullish() });
const kwText = z.string().trim().min(1).max(80);
const exportSource = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ideas"), q: z.string().trim().min(1).max(200), country: z.string().length(2).optional(), view: viewSchema.default({ category: "all", filters: EMPTY_FILTERS, sort: [{ id: "volume", desc: true }] }), keywords: z.array(kwText).min(1).max(2000).optional() }),
  z.object({ type: z.literal("list"), listId: uuid }),
]);

const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_-]{1,39}$/, "Use 2–40 lowercase letters, digits, hyphens or underscores.");
const limitKey = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_.-]{1,59}$/, "Use lowercase letters, digits, dots, hyphens or underscores.");
const limitValue = z.number().int().min(0).max(1_000_000_000).nullable();
const planBody = z.object({
  slug, name: z.string().trim().min(2).max(60), description: z.string().trim().max(300).nullish(),
  kind: z.enum(["free", "trial", "recurring", "lifetime", "enterprise"]).default("recurring"),
  priceCents: z.number().int().min(0).max(100_000_000), currency: z.string().length(3).toUpperCase().default("USD"),
  billingCycle: z.enum(plans.CYCLES).default("monthly"), isPublic: z.boolean().default(true), displayOrder: z.number().int().min(0).max(1000).default(0),
});
const limitBody = z.object({
  key: limitKey, name: z.string().trim().min(2).max(60), description: z.string().trim().max(300).nullish(), unit: z.string().trim().min(1).max(30).default("count"),
  period: z.enum(PERIODS), chargeOnCacheHit: z.boolean().default(false), enabled: z.boolean().default(true),
});

const quota = z.number().int().min(1).max(1_000_000_000).nullable();
const accountBody = z.object({
  label: z.string().trim().min(1).max(60), status: z.enum(["active", "paused"]), priority: z.number().int().min(1).max(1000),
  rateLimitPerMin: quota, dailyQuota: quota, monthlyQuota: quota, expiresAt: z.coerce.date().nullable(),
  credentials: z.record(z.string().max(40), z.string().max(2000)).nullable(),
}).partial();
/** Audit entries say that credentials changed, never what they are. */
function accountAudit(body: Record<string, unknown>) {
  const { credentials, ...rest } = body;
  return credentials === undefined ? rest : { ...rest, keyChange: credentials === null ? "removed" : "replaced" };
}

function loginResponse(r: auth.LoginResult): EndpointResult {
  if (r.kind === "session") return { data: { user: r.user }, setCookies: [sessionCookie(r.sessionToken, r.expiresAt)] };
  if (r.kind === "tokens") return { data: { user: r.user, accessToken: r.accessToken, refreshToken: r.refreshToken, expiresIn: r.expiresIn, tokenType: "Bearer" } };
  return { data: { twoFactorRequired: true, challengeToken: r.challengeToken } };
}

export const endpoints: EndpointDef[] = [
  /* ── System ── */
  endpoint({
    method: "GET", path: "/health", tag: "System", summary: "Liveness and dependency check", auth: "public",
    handler: async () => {
      const checks = { database: false, cache: false };
      try { await db().execute(sql`select 1`); checks.database = true; } catch { /* reported below */ }
      try { await kv().set("health", "1", 5); checks.cache = (await kv().get("health")) === "1"; } catch { /* reported below */ }
      const ok = checks.database && checks.cache;
      return { status: ok ? 200 : 503, data: { status: ok ? "ok" : "degraded", checks } };
    },
  }),
  endpoint({
    method: "GET", path: "/openapi.json", tag: "System", summary: "This API as an OpenAPI 3.1 document", auth: "public",
    handler: async () => ({ data: buildOpenApi(endpoints) }),
  }),

  /* ── Auth ── */
  endpoint({
    method: "POST", path: "/auth/register", tag: "Auth", summary: "Create an account and start a session", auth: "public",
    rateLimit: { max: 10, windowSec: 3600 },
    body: z.object({ name: z.string().trim().min(2, "Enter your name.").max(100), email, password: passwordSchema, client, device }),
    handler: async ({ body, req }) => {
      await auth.register(body, req);
      const r = loginResponse(await auth.login({ email: body.email, password: body.password, client: body.client, device: body.device }, req));
      return { ...r, status: 201 };
    },
  }),
  endpoint({
    method: "POST", path: "/auth/login", tag: "Auth", summary: "Log in. Web clients get a session cookie; mobile clients get access and refresh tokens", auth: "public",
    rateLimit: { max: 30, windowSec: 300 },
    body: z.object({ email, password: z.string().min(1, "Enter your password.").max(200), client, device }),
    handler: async ({ body, req }) => loginResponse(await auth.login(body, req)),
  }),
  endpoint({
    method: "POST", path: "/auth/2fa/verify", tag: "Auth", summary: "Complete a login that requires a two-factor code", auth: "public",
    rateLimit: { max: 20, windowSec: 300 },
    body: z.object({ challengeToken: z.string().min(10), code }),
    handler: async ({ body, req }) => loginResponse(await auth.completeTwoFactor(body.challengeToken, body.code, req)),
  }),
  endpoint({
    method: "POST", path: "/auth/refresh", tag: "Auth", summary: "Rotate a refresh token (mobile)", auth: "public",
    body: z.object({ refreshToken: z.string().min(10) }),
    handler: async ({ body, req }) => ({ data: { ...(await auth.refresh(body.refreshToken, req)), tokenType: "Bearer" } }),
  }),
  endpoint({
    method: "POST", path: "/auth/logout", tag: "Auth", summary: "End the current session", auth: "required", sessionOnly: true,
    handler: async ({ auth: a, req }) => {
      if (a.sessionId) await auth.logout(a.sessionId, a.userId, req);
      return { data: { ok: true }, setCookies: [clearSessionCookie()] };
    },
  }),
  endpoint({
    method: "POST", path: "/auth/verify-email", tag: "Auth", summary: "Confirm an email address with the emailed token", auth: "public",
    body: z.object({ token: z.string().min(10) }),
    handler: async ({ body, req }) => { await auth.verifyEmail(body.token, req); return { data: { ok: true } }; },
  }),
  endpoint({
    method: "POST", path: "/auth/resend-verification", tag: "Auth", summary: "Send the verification email again", auth: "required",
    rateLimit: { max: 3, windowSec: 3600 },
    handler: async ({ auth: a }) => { await auth.resendVerification(a.userId); return { data: { ok: true } }; },
  }),
  endpoint({
    method: "POST", path: "/auth/forgot-password", tag: "Auth", summary: "Request a password reset email. Always succeeds, to avoid revealing which emails exist", auth: "public",
    rateLimit: { max: 10, windowSec: 3600 },
    body: z.object({ email }),
    handler: async ({ body, req }) => {
      try { await auth.requestPasswordReset(body.email, req); } catch { /* same response whether limited, unknown or sent */ }
      return { data: { ok: true } };
    },
  }),
  endpoint({
    method: "POST", path: "/auth/reset-password", tag: "Auth", summary: "Set a new password with the emailed token. Ends all sessions", auth: "public",
    rateLimit: { max: 10, windowSec: 3600 },
    body: z.object({ token: z.string().min(10), password: passwordSchema }),
    handler: async ({ body, req }) => { await auth.resetPassword(body.token, body.password, req); return { data: { ok: true } }; },
  }),

  /* ── Current user ── */
  endpoint({
    method: "GET", path: "/me", tag: "Account", summary: "The signed-in user, profile, roles and permissions", auth: "required",
    handler: async ({ auth: a }) => ({ data: { user: await auth.toPublicUser(a.userId), profile: await getProfile(a.userId), impersonated: !!a.impersonatorId, isStaff: admin.isStaff(a) } }),
  }),
  endpoint({
    method: "PATCH", path: "/me", tag: "Account", summary: "Update profile preferences", auth: "required",
    body: z.object({ name: z.string().trim().min(2, "Name must be at least 2 characters.").max(100), timezone: z.string().max(64), defaultCountry: z.string().length(2).toUpperCase(), colorMode: z.enum(["light", "dark", "system"]) }).partial().refine((v) => Object.keys(v).length > 0, "Nothing to update."),
    handler: async ({ body, auth: a, req }) => ({ data: { profile: await updateProfile(a.userId, body, req) } }),
  }),
  endpoint({
    method: "POST", path: "/me/password", tag: "Account", summary: "Change password. Ends all other sessions", auth: "required", sessionOnly: true,
    rateLimit: { max: 10, windowSec: 3600 },
    body: z.object({ currentPassword: z.string().min(1).max(200), newPassword: passwordSchema }),
    handler: async ({ body, auth: a, req }) => { await auth.changePassword(a.userId, a.sessionId, body.currentPassword, body.newPassword, req); return { data: { ok: true } }; },
  }),
  endpoint({
    method: "GET", path: "/me/sessions", tag: "Account", summary: "Active sessions", auth: "required", sessionOnly: true,
    handler: async ({ auth: a }) => ({ data: await auth.listSessions(a.userId, a.sessionId) }),
  }),
  endpoint({
    method: "DELETE", path: "/me/sessions/:id", tag: "Account", summary: "Revoke one of your sessions", auth: "required", sessionOnly: true,
    handler: async ({ params, auth: a, req }) => { await auth.revokeSession(a.userId, uuid.parse(params.id), req); return { data: { ok: true } }; },
  }),
  endpoint({
    method: "GET", path: "/me/devices", tag: "Account", summary: "Devices that have signed in", auth: "required", sessionOnly: true,
    handler: async ({ auth: a }) => ({ data: await auth.listDevices(a.userId) }),
  }),
  endpoint({
    method: "DELETE", path: "/me/devices/:id", tag: "Account", summary: "Revoke a device and its sessions", auth: "required", sessionOnly: true,
    handler: async ({ params, auth: a, req }) => { await auth.revokeDevice(a.userId, uuid.parse(params.id), req); return { data: { ok: true } }; },
  }),
  endpoint({
    method: "POST", path: "/me/2fa/setup", tag: "Account", summary: "Start two-factor setup: returns the TOTP secret and otpauth URI", auth: "required", sessionOnly: true,
    handler: async ({ auth: a }) => ({ data: await auth.setupTwoFactor(a.userId) }),
  }),
  endpoint({
    method: "POST", path: "/me/2fa/enable", tag: "Account", summary: "Confirm setup with a code and turn two-factor on", auth: "required", sessionOnly: true,
    body: z.object({ code }),
    handler: async ({ body, auth: a, req }) => { await auth.enableTwoFactor(a.userId, body.code, req); return { data: { ok: true } }; },
  }),
  endpoint({
    method: "POST", path: "/me/2fa/disable", tag: "Account", summary: "Turn two-factor off (requires password)", auth: "required", sessionOnly: true,
    body: z.object({ password: z.string().min(1).max(200) }),
    handler: async ({ body, auth: a, req }) => { await auth.disableTwoFactor(a.userId, body.password, req); return { data: { ok: true } }; },
  }),
  endpoint({
    method: "GET", path: "/me/api-keys", tag: "Account", summary: "Your API keys (prefix only)", auth: "required", sessionOnly: true,
    handler: async ({ auth: a }) => ({ data: await auth.listApiKeys(a.userId) }),
  }),
  endpoint({
    method: "POST", path: "/me/api-keys", tag: "Account", summary: "Create an API key. The key is shown once", auth: "required", sessionOnly: true,
    rateLimit: { max: 10, windowSec: 3600 },
    body: z.object({ name: z.string().trim().min(1, "Give the key a name.").max(60), scopes: z.array(z.string().max(60)).max(20).default([]) }),
    handler: async ({ body, auth: a, req }) => ({ status: 201, data: await auth.createApiKey(a.userId, body.name, body.scopes, req) }),
  }),
  endpoint({
    method: "DELETE", path: "/me/api-keys/:id", tag: "Account", summary: "Revoke an API key", auth: "required", sessionOnly: true,
    handler: async ({ params, auth: a, req }) => { await auth.revokeApiKey(a.userId, uuid.parse(params.id), req); return { data: { ok: true } }; },
  }),
  endpoint({
    method: "GET", path: "/me/notifications", tag: "Account", summary: "Recent account notifications", auth: "required",
    handler: async ({ auth: a }) => ({ data: await listNotifications(a.userId) }),
  }),

  /* ── Keyword research ── */
  endpoint({
    method: "GET", path: "/keywords/capabilities", tag: "Keywords", summary: "Which kinds of keyword data are currently available", auth: "required",
    handler: async () => ({ data: await keywords.capabilities() }),
  }),
  endpoint({
    method: "GET", path: "/keywords/ideas", tag: "Keywords", summary: "Keyword ideas for a seed, filtered, sorted and paginated on the server", auth: "required",
    rateLimit: { max: 60, windowSec: 60 },
    query: kwQuery.extend({
      category: z.enum(CATEGORY_IDS).default("all"),
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(50),
      sort: z.string().max(200).regex(/^(keyword|volume|globalVolume|difficulty|cpc|competition|trafficPotential|trendChange|wordCount|updatedAt):(asc|desc)(,(keyword|volume|globalVolume|difficulty|cpc|competition|trafficPotential|trendChange|wordCount|updatedAt):(asc|desc))*$/, "Use field:asc or field:desc, comma-separated, with a sortable field.").optional(),
      include: csv, exclude: csv, intents: csv,
      wordsMin: z.coerce.number().int().min(1).max(20).optional(), wordsMax: z.coerce.number().int().min(1).max(20).optional(),
      questionsOnly: z.enum(["true", "false"]).optional(),
    }),
    handler: async ({ query, auth: a }) => {
      const sort = (query.sort ?? "volume:desc").split(",").map((p) => { const [id, dir] = p.split(":"); return { id: id as SortableColumn, desc: dir === "desc" }; });
      const filters = { ...EMPTY_FILTERS, include: query.include, exclude: query.exclude, intents: query.intents as Intent[], wordsMin: query.wordsMin, wordsMax: query.wordsMax, questionsOnly: query.questionsOnly === "true" };
      const r = await keywords.queryIdeas(a.userId, { emailVerified: a.emailVerified, q: query.q, country: query.country, category: query.category as IdeaCategory, filters, sort, page: query.page, pageSize: query.pageSize });
      return { data: r.rows, meta: { page: query.page, pageSize: query.pageSize, total: r.total, categoryCounts: r.categoryCounts, available: r.available, cap: r.cap, source: r.source, cached: r.cached, fetchedAt: r.fetchedAt } };
    },
  }),
  endpoint({
    method: "GET", path: "/keywords/ideas/dataset", tag: "Keywords", summary: "The complete idea set for a seed in one response, for clients that filter locally", auth: "required",
    rateLimit: { max: 30, windowSec: 60 },
    query: kwQuery,
    handler: async ({ query, auth: a }) => {
      const r = await keywords.loadIdeas(a.userId, { q: query.q, country: query.country, emailVerified: a.emailVerified });
      return { data: r.data, meta: { total: r.data.length, available: r.available, cap: r.cap, seed: r.seed, country: r.country, source: r.source, cached: r.cached, fetchedAt: r.fetchedAt } };
    },
  }),
  endpoint({
    method: "GET", path: "/keywords/history", tag: "Keywords", summary: "Your recent keyword searches", auth: "required",
    handler: async ({ auth: a }) => ({ data: await keywords.listHistory(a.userId) }),
  }),
  endpoint({
    method: "DELETE", path: "/keywords/history", tag: "Keywords", summary: "Clear your keyword search history", auth: "required",
    handler: async ({ auth: a }) => { await keywords.clearHistory(a.userId); return { data: { ok: true } }; },
  }),

  /* ── Keyword lists ── */
  endpoint({
    method: "GET", path: "/keywords/lists", tag: "Keywords", summary: "Your keyword lists", auth: "required",
    handler: async ({ auth: a }) => ({ data: await lists.listLists(a.userId) }),
  }),
  endpoint({
    method: "POST", path: "/keywords/lists", tag: "Keywords", summary: "Create a keyword list", auth: "required", body: listBody,
    handler: async ({ body, auth: a }) => ({ status: 201, data: await lists.createList(a.userId, body) }),
  }),
  endpoint({
    method: "GET", path: "/keywords/lists/:id", tag: "Keywords", summary: "One keyword list with its keywords, paginated", auth: "required",
    query: paging.extend({ search: z.string().trim().max(80).optional() }),
    handler: async ({ params, query, auth: a }) => { const r = await lists.getList(a.userId, uuid.parse(params.id), query); return { data: { list: r.list, items: r.items }, meta: { page: query.page, pageSize: query.pageSize, total: r.total } }; },
  }),
  endpoint({
    method: "PATCH", path: "/keywords/lists/:id", tag: "Keywords", summary: "Rename or describe a keyword list", auth: "required", body: listBody.partial(),
    handler: async ({ params, body, auth: a }) => ({ data: await lists.updateList(a.userId, uuid.parse(params.id), body) }),
  }),
  endpoint({
    method: "DELETE", path: "/keywords/lists/:id", tag: "Keywords", summary: "Delete a keyword list and its keywords", auth: "required",
    handler: async ({ params, auth: a }) => { await lists.deleteList(a.userId, uuid.parse(params.id)); return { data: { ok: true } }; },
  }),
  endpoint({
    method: "POST", path: "/keywords/lists/:id/items", tag: "Keywords", summary: "Add keywords to a list. With `seed`, metrics are looked up by the server and stored with their source and date", auth: "required",
    body: z.object({ keywords: z.array(kwText).min(1).max(MAX_KEYWORDS_PER_REQUEST), country: z.string().length(2).optional(), seed: z.string().trim().min(1).max(200).optional() }),
    handler: async ({ params, body, auth: a }) => ({ data: await lists.addItems(a.userId, uuid.parse(params.id), body, a.emailVerified) }),
  }),
  endpoint({
    method: "PATCH", path: "/keywords/lists/:id/items/:itemId", tag: "Keywords", summary: "Edit the note or tags of a saved keyword", auth: "required",
    body: z.object({ notes: z.string().trim().max(500).nullable(), tags: z.array(z.string().trim().toLowerCase().min(1).max(30)).max(10) }).partial(),
    handler: async ({ params, body, auth: a }) => ({ data: await lists.updateItem(a.userId, uuid.parse(params.id), uuid.parse(params.itemId), body) }),
  }),
  endpoint({
    method: "POST", path: "/keywords/lists/:id/items/remove", tag: "Keywords", summary: "Remove keywords from a list", auth: "required",
    body: z.object({ ids: z.array(uuid).min(1).max(MAX_KEYWORDS_PER_REQUEST) }),
    handler: async ({ params, body, auth: a }) => ({ data: await lists.removeItems(a.userId, uuid.parse(params.id), body.ids) }),
  }),

  /* ── Saved filters ── */
  endpoint({
    method: "GET", path: "/keywords/saved-filters", tag: "Keywords", summary: "Your saved filters for the keyword ideas table", auth: "required",
    handler: async ({ auth: a }) => ({ data: await lists.listSavedFilters(a.userId, "keyword_ideas") }),
  }),
  endpoint({
    method: "POST", path: "/keywords/saved-filters", tag: "Keywords", summary: "Save the current idea type, filters and sort under a name", auth: "required",
    body: z.object({ name: listName, view: viewSchema }),
    handler: async ({ body, auth: a }) => ({ status: 201, data: await lists.saveFilter(a.userId, { tool: "keyword_ideas", name: body.name, view: body.view }) }),
  }),
  endpoint({
    method: "DELETE", path: "/keywords/saved-filters/:id", tag: "Keywords", summary: "Delete a saved filter", auth: "required",
    handler: async ({ params, auth: a }) => { await lists.deleteSavedFilter(a.userId, uuid.parse(params.id)); return { data: { ok: true } }; },
  }),

  /* ── Exports ── */
  endpoint({
    method: "GET", path: "/keywords/exports", tag: "Keywords", summary: "Your recent exports and their status", auth: "required",
    handler: async ({ auth: a }) => ({ data: await exportsSvc.listExports(a.userId) }),
  }),
  endpoint({
    method: "POST", path: "/keywords/exports", tag: "Keywords", summary: "Start an export (CSV, XLSX or JSON) of keyword ideas or a list. It is built in the background; poll the export until it is ready", auth: "required",
    rateLimit: { max: 20, windowSec: 60 },
    body: z.object({ format: z.enum(exportsSvc.EXPORT_FORMATS), source: exportSource }),
    handler: async ({ body, auth: a }) => ({ status: 202, data: await exportsSvc.createExport(a.userId, body as { format: exportsSvc.ExportFormat; source: exportsSvc.ExportSource }, a.emailVerified) }),
  }),
  endpoint({
    method: "GET", path: "/keywords/exports/:id", tag: "Keywords", summary: "Status of one export", auth: "required",
    handler: async ({ params, auth: a }) => ({ data: await exportsSvc.getExport(a.userId, uuid.parse(params.id)) }),
  }),
  endpoint({
    method: "GET", path: "/keywords/exports/:id/download", tag: "Keywords", summary: "Download a ready export as a file", auth: "required",
    handler: async ({ params, auth: a }) => ({ data: null, file: await exportsSvc.downloadExport(a.userId, uuid.parse(params.id)) }),
  }),
  endpoint({
    method: "DELETE", path: "/keywords/exports/:id", tag: "Keywords", summary: "Delete an export and its file", auth: "required",
    handler: async ({ params, auth: a }) => { await exportsSvc.deleteExport(a.userId, uuid.parse(params.id)); return { data: { ok: true } }; },
  }),

  /* ── Admin (the rest of the admin API arrives in Stage 4) ── */
  endpoint({
    method: "GET", path: "/admin/providers", tag: "Admin", summary: "Data providers with health and last-24-hour figures", auth: "required", permission: "providers.read",
    handler: async () => ({ data: await providers.listProviders() }),
  }),
  endpoint({
    method: "GET", path: "/admin/providers/:identifier", tag: "Admin", summary: "One provider: configuration, accounts (never their credentials), health, statistics, recent errors", auth: "required", permission: "providers.read",
    handler: async ({ params }) => ({ data: await providers.getProvider(params.identifier) }),
  }),
  endpoint({
    method: "PATCH", path: "/admin/providers/:identifier", tag: "Admin", summary: "Change a provider's configuration and settings", auth: "required", permission: "providers.manage",
    body: z.object({
      enabled: z.boolean(), priority: z.number().int().min(1).max(1000), weight: z.number().int().min(1).max(100), timeoutMs: z.number().int().min(500).max(60_000),
      cacheTtlSec: z.number().int().min(0).max(30 * 86_400), costPerRequest: z.number().min(0).max(1000), countries: z.array(z.string().regex(/^[A-Za-z]{2}$/, "Use two-letter country codes.")).max(250),
      retryPolicy: z.object({ maxAttempts: z.number().int().min(1).max(5), baseDelayMs: z.number().int().min(0).max(5000) }), settings: z.record(z.string().max(60), z.unknown()),
    }).partial().refine((v) => Object.keys(v).length > 0, "Nothing to update."),
    handler: async ({ params, body, auth: a, req }) => {
      const row = await providers.updateProvider(params.identifier, body);
      await audit({ category: "admin", action: "provider.updated", actorId: a.userId, targetType: "provider", targetId: row.identifier, meta: body }, req);
      return { data: row };
    },
  }),
  endpoint({
    method: "POST", path: "/admin/providers/:identifier/test", tag: "Admin", summary: "Run a live health check on a provider account", auth: "required", permission: "providers.manage",
    rateLimit: { max: 20, windowSec: 60 },
    body: z.object({ accountId: uuid.optional() }),
    handler: async ({ params, body, auth: a, req }) => {
      const data = await providers.testProvider(params.identifier, body.accountId, a.userId);
      await audit({ category: "admin", action: "provider.tested", actorId: a.userId, targetType: "provider", targetId: params.identifier, meta: { ok: data.ok, account: data.account } }, req);
      return { data };
    },
  }),
  endpoint({
    method: "POST", path: "/admin/providers/:identifier/reset-circuit", tag: "Admin", summary: "Close the circuit breaker so the provider is tried again", auth: "required", permission: "providers.manage",
    handler: async ({ params, auth: a, req }) => {
      await providers.resetCircuit(params.identifier);
      await audit({ category: "admin", action: "provider.circuit_reset", actorId: a.userId, targetType: "provider", targetId: params.identifier }, req);
      return { data: { ok: true } };
    },
  }),
  endpoint({
    method: "POST", path: "/admin/providers/:identifier/accounts", tag: "Admin", summary: "Add an account. Credentials are encrypted and never returned", auth: "required", permission: "providers.manage",
    body: accountBody.extend({ label: z.string().trim().min(1).max(60) }),
    handler: async ({ params, body, auth: a, req }) => {
      const data = await providers.createAccount(params.identifier, body);
      await audit({ category: "admin", action: "provider.account_created", actorId: a.userId, targetType: "provider", targetId: params.identifier, meta: accountAudit(body) }, req);
      return { status: 201, data };
    },
  }),
  endpoint({
    method: "PATCH", path: "/admin/providers/:identifier/accounts/:accountId", tag: "Admin", summary: "Change an account or replace its credentials", auth: "required", permission: "providers.manage",
    body: accountBody.refine((v) => Object.keys(v).length > 0, "Nothing to update."),
    handler: async ({ params, body, auth: a, req }) => {
      const data = await providers.updateAccount(params.identifier, uuid.parse(params.accountId), body);
      await audit({ category: "admin", action: "provider.account_updated", actorId: a.userId, targetType: "provider", targetId: params.identifier, meta: { account: data.label, ...accountAudit(body) } }, req);
      return { data };
    },
  }),
  endpoint({
    method: "DELETE", path: "/admin/providers/:identifier/accounts/:accountId", tag: "Admin", summary: "Delete an account and its credentials", auth: "required", permission: "providers.manage",
    handler: async ({ params, auth: a, req }) => {
      await providers.deleteAccount(params.identifier, uuid.parse(params.accountId));
      await audit({ category: "admin", action: "provider.account_deleted", actorId: a.userId, targetType: "provider", targetId: params.identifier, meta: { accountId: params.accountId } }, req);
      return { data: { ok: true } };
    },
  }),
  endpoint({
    method: "GET", path: "/admin/routing", tag: "Admin", summary: "How providers are ordered for each capability", auth: "required", permission: "providers.read",
    handler: async () => ({ data: await providers.listRouting() }),
  }),
  endpoint({
    method: "PUT", path: "/admin/routing/:capability", tag: "Admin", summary: "Set the routing strategy and fallback depth for a capability", auth: "required", permission: "providers.manage",
    body: z.object({ strategy: z.enum(STRATEGIES), maxAttempts: z.number().int().min(1).max(10), manualProvider: z.string().max(60).nullish() }),
    handler: async ({ params, body, auth: a, req }) => {
      const data = await providers.setRouting(params.capability, body, a.userId);
      await audit({ category: "admin", action: "routing.updated", actorId: a.userId, targetType: "capability", targetId: params.capability, meta: body }, req);
      return { data };
    },
  }),
  endpoint({
    method: "GET", path: "/admin/provider-requests", tag: "Admin", summary: "Log of every call made to a data provider", auth: "required", permission: "providers.read",
    query: paging.extend({ status: z.enum(["success", "cache_hit", "error", "timeout", "rate_limited"]).optional() }),
    handler: async ({ query }) => {
      const { rows, total } = await keywords.adminProviderRequests(query.page, query.pageSize, query.status);
      return { data: rows, meta: { page: query.page, pageSize: query.pageSize, total } };
    },
  }),
  endpoint({
    method: "GET", path: "/admin/searches", tag: "Admin", summary: "Every keyword search made by users", auth: "required", permission: "logs.read",
    query: paging,
    handler: async ({ query }) => {
      const { rows, total } = await keywords.adminSearches(query.page, query.pageSize);
      return { data: rows, meta: { page: query.page, pageSize: query.pageSize, total } };
    },
  }),
  endpoint({
    method: "GET", path: "/admin/audit-logs", tag: "Admin", summary: "Audit log", auth: "required", permission: "audit.read",
    query: z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25), category: z.string().max(40).optional(), action: z.string().max(80).optional(), actorId: uuid.optional() }),
    handler: async ({ query }) => {
      const { rows, total } = await listAuditLogs(query);
      return { data: rows, meta: { page: query.page, pageSize: query.pageSize, total } };
    },
  }),

  /* ── Plans, subscription and usage (user) ── */
  endpoint({
    method: "GET", path: "/plans", tag: "Billing", summary: "Plans a user can choose, with their limits", auth: "required",
    handler: async () => ({ data: (await plans.listPlans({ publicOnly: true })).map((p) => ({ slug: p.slug, name: p.name, description: p.description, priceCents: p.priceCents, currency: p.currency, billingCycle: p.billingCycle, limits: p.limits })) }),
  }),
  endpoint({
    method: "GET", path: "/me/usage", tag: "Billing", summary: "Your limits and how much of each is used", auth: "required",
    handler: async ({ auth: a }) => ({ data: await getUsage(a.userId) }),
  }),
  endpoint({
    method: "GET", path: "/me/subscription", tag: "Billing", summary: "Your plan, usage and invoices", auth: "required",
    handler: async ({ auth: a }) => ({ data: await plans.mySubscription(a.userId) }),
  }),
  endpoint({
    method: "POST", path: "/me/subscription", tag: "Billing", summary: "Switch plan. Billing is simulated: no payment is taken", auth: "required", sessionOnly: true,
    rateLimit: { max: 10, windowSec: 3600 },
    body: z.object({ plan: slug }),
    handler: async ({ body, auth: a, req }) => {
      const data = await plans.subscribe(a.userId, body.plan);
      await audit({ category: "billing", action: "subscription.started", actorId: a.userId, targetType: "plan", targetId: body.plan, meta: { simulated: true } }, req);
      return { data };
    },
  }),
  endpoint({
    method: "POST", path: "/me/subscription/cancel", tag: "Billing", summary: "Cancel at the end of the current period", auth: "required", sessionOnly: true,
    handler: async ({ auth: a, req }) => {
      const data = await plans.cancelSubscription(a.userId);
      await audit({ category: "billing", action: "subscription.canceled", actorId: a.userId }, req);
      return { data };
    },
  }),

  /* ── Admin: overview ── */
  endpoint({
    method: "GET", path: "/admin/stats", tag: "Admin", summary: "Platform totals and daily series", auth: "required", permission: "stats.read",
    query: z.object({ days: z.coerce.number().int().refine((d) => [7, 30, 90].includes(d), "Use 7, 30 or 90.").default(30) }),
    handler: async ({ query }) => ({ data: await admin.stats(query.days) }),
  }),

  /* ── Admin: users ── */
  endpoint({
    method: "GET", path: "/admin/users", tag: "Admin", summary: "Search and list users", auth: "required", permission: "users.read",
    query: paging.extend({ search: z.string().trim().max(100).optional(), status: z.enum(["active", "suspended", "banned"]).optional(), role: slug.optional() }),
    handler: async ({ query }) => {
      const { rows, total } = await admin.listUsers(query);
      return { data: rows, meta: { page: query.page, pageSize: query.pageSize, total } };
    },
  }),
  endpoint({
    method: "GET", path: "/admin/users/:id", tag: "Admin", summary: "One user: roles, plan, usage, sessions, recent activity", auth: "required", permission: "users.read",
    handler: async ({ params }) => ({ data: await admin.getUser(uuid.parse(params.id)) }),
  }),
  endpoint({
    method: "POST", path: "/admin/users/:id/status", tag: "Admin", summary: "Suspend, ban or reactivate a user", auth: "required", permission: "users.suspend",
    body: z.object({ status: z.enum(["active", "suspended", "banned"]), until: z.coerce.date().nullish(), reason: z.string().trim().max(300).optional() }),
    handler: async ({ params, body, auth: a, req }) => { await admin.setUserStatus(a, uuid.parse(params.id), body, req); return { data: { ok: true } }; },
  }),
  endpoint({
    method: "POST", path: "/admin/users/:id/revoke-sessions", tag: "Admin", summary: "Sign a user out everywhere", auth: "required", permission: "users.sessions.revoke",
    handler: async ({ params, auth: a, req }) => { await admin.revokeUserSessions(a, uuid.parse(params.id), req); return { data: { ok: true } }; },
  }),
  endpoint({
    method: "PUT", path: "/admin/users/:id/roles", tag: "Admin", summary: "Replace a user's roles", auth: "required", permission: "roles.manage",
    body: z.object({ roles: z.array(slug).max(20) }),
    handler: async ({ params, body, auth: a, req }) => { await admin.setUserRoles(a, uuid.parse(params.id), body.roles, req); return { data: { ok: true } }; },
  }),
  endpoint({
    method: "PUT", path: "/admin/users/:id/plan", tag: "Admin", summary: "Assign a plan without billing, or remove it with plan: null", auth: "required", permission: "subscriptions.manage",
    body: z.object({ plan: slug.nullable(), periodEnd: z.coerce.date().nullish() }),
    handler: async ({ params, body, auth: a, req }) => { await admin.setUserPlan(a, uuid.parse(params.id), body.plan, body.periodEnd, req); return { data: { ok: true } }; },
  }),
  endpoint({
    method: "PUT", path: "/admin/users/:id/overrides/:key", tag: "Admin", summary: "Give one user a different value for a limit (null = unlimited)", auth: "required", permission: "limits.manage",
    body: z.object({ value: limitValue, expiresAt: z.coerce.date().nullish(), reason: z.string().trim().max(300).optional() }),
    handler: async ({ params, body, auth: a, req }) => { await admin.setUserOverride(a, uuid.parse(params.id), params.key, body, req); return { data: { ok: true } }; },
  }),
  endpoint({
    method: "DELETE", path: "/admin/users/:id/overrides/:key", tag: "Admin", summary: "Remove a user's limit override", auth: "required", permission: "limits.manage",
    handler: async ({ params, auth: a, req }) => { await admin.setUserOverride(a, uuid.parse(params.id), params.key, null, req); return { data: { ok: true } }; },
  }),
  endpoint({
    method: "POST", path: "/admin/users/:id/usage-reset", tag: "Admin", summary: "Reset a user's usage counters (one limit, or all)", auth: "required", permission: "limits.manage",
    body: z.object({ limit: limitKey.optional() }),
    handler: async ({ params, body, auth: a, req }) => { await admin.resetUserUsage(a, uuid.parse(params.id), body.limit, req); return { data: { ok: true } }; },
  }),

  /* ── Admin: roles ── */
  endpoint({
    method: "GET", path: "/admin/roles", tag: "Admin", summary: "Roles, their permissions and the permission catalog", auth: "required", permission: "users.read",
    handler: async () => ({ data: await admin.listRoles() }),
  }),
  endpoint({
    method: "POST", path: "/admin/roles", tag: "Admin", summary: "Create a custom role", auth: "required", permission: "roles.manage",
    body: z.object({ key: slug, name: z.string().trim().min(2).max(60), description: z.string().trim().max(200).optional(), permissions: z.array(z.string().max(60)).max(100) }),
    handler: async ({ body, auth: a, req }) => { await admin.createRole(a, body, req); return { status: 201, data: { ok: true } }; },
  }),
  endpoint({
    method: "PATCH", path: "/admin/roles/:key", tag: "Admin", summary: "Edit a custom role", auth: "required", permission: "roles.manage",
    body: z.object({ name: z.string().trim().min(2).max(60), description: z.string().trim().max(200), permissions: z.array(z.string().max(60)).max(100) }).partial(),
    handler: async ({ params, body, auth: a, req }) => { await admin.updateRole(a, params.key, body, req); return { data: { ok: true } }; },
  }),
  endpoint({
    method: "DELETE", path: "/admin/roles/:key", tag: "Admin", summary: "Delete a custom role that nobody holds", auth: "required", permission: "roles.manage",
    handler: async ({ params, auth: a, req }) => { await admin.deleteRole(a, params.key, req); return { data: { ok: true } }; },
  }),

  /* ── Admin: plans, limits, billing ── */
  endpoint({
    method: "GET", path: "/admin/plans", tag: "Admin", summary: "All plans with limits and subscriber counts", auth: "required", permission: "billing.read",
    handler: async () => ({ data: await plans.listPlans({ includeArchived: true }) }),
  }),
  endpoint({
    method: "POST", path: "/admin/plans", tag: "Admin", summary: "Create a plan", auth: "required", permission: "plans.manage",
    body: planBody,
    handler: async ({ body, auth: a, req }) => {
      const data = await plans.createPlan(body);
      await audit({ category: "billing", action: "plan.created", actorId: a.userId, targetType: "plan", targetId: body.slug, meta: body }, req);
      return { status: 201, data };
    },
  }),
  endpoint({
    method: "PATCH", path: "/admin/plans/:slug", tag: "Admin", summary: "Edit, archive or restore a plan", auth: "required", permission: "plans.manage",
    body: planBody.omit({ slug: true }).extend({ archived: z.boolean() }).partial().refine((v) => Object.keys(v).length > 0, "Nothing to update."),
    handler: async ({ params, body, auth: a, req }) => {
      const data = await plans.updatePlan(params.slug, body);
      await audit({ category: "billing", action: "plan.updated", actorId: a.userId, targetType: "plan", targetId: params.slug, meta: body }, req);
      return { data };
    },
  }),
  endpoint({
    method: "PUT", path: "/admin/plans/:slug/limits", tag: "Admin", summary: "Set a plan's limit values (null = unlimited, omitted = not included)", auth: "required", permission: "plans.manage",
    body: z.object({ limits: z.record(limitKey, limitValue) }),
    handler: async ({ params, body, auth: a, req }) => {
      const data = await plans.setPlanLimits(params.slug, body.limits);
      await audit({ category: "billing", action: "plan.limits_set", actorId: a.userId, targetType: "plan", targetId: params.slug, meta: body.limits }, req);
      return { data };
    },
  }),
  endpoint({
    method: "GET", path: "/admin/limits", tag: "Admin", summary: "Limit definitions", auth: "required", permission: "billing.read",
    handler: async () => ({ data: await plans.listLimits() }),
  }),
  endpoint({
    method: "POST", path: "/admin/limits", tag: "Admin", summary: "Define a new limit", auth: "required", permission: "limits.manage",
    body: limitBody,
    handler: async ({ body, auth: a, req }) => {
      const data = await plans.createLimit(body);
      await audit({ category: "admin", action: "limit.created", actorId: a.userId, targetType: "limit", targetId: body.key, meta: body }, req);
      return { status: 201, data };
    },
  }),
  endpoint({
    method: "PATCH", path: "/admin/limits/:key", tag: "Admin", summary: "Edit a limit definition", auth: "required", permission: "limits.manage",
    body: limitBody.omit({ key: true }).partial().refine((v) => Object.keys(v).length > 0, "Nothing to update."),
    handler: async ({ params, body, auth: a, req }) => {
      const data = await plans.updateLimit(params.key, body);
      await audit({ category: "admin", action: "limit.updated", actorId: a.userId, targetType: "limit", targetId: params.key, meta: body }, req);
      return { data };
    },
  }),
  endpoint({
    method: "DELETE", path: "/admin/limits/:key", tag: "Admin", summary: "Delete a limit definition with its plan values, overrides and counters", auth: "required", permission: "limits.manage",
    handler: async ({ params, auth: a, req }) => {
      await plans.deleteLimit(params.key);
      await audit({ category: "admin", action: "limit.deleted", actorId: a.userId, targetType: "limit", targetId: params.key }, req);
      return { data: { ok: true } };
    },
  }),
  endpoint({
    method: "GET", path: "/admin/billing/transactions", tag: "Admin", summary: "Transactions (all simulated in Phase 1)", auth: "required", permission: "billing.read",
    query: paging,
    handler: async ({ query }) => {
      const { rows, total } = await plans.adminBilling(query.page, query.pageSize);
      return { data: rows, meta: { page: query.page, pageSize: query.pageSize, total } };
    },
  }),

  /* ── Admin: plugins, settings, activity ── */
  endpoint({
    method: "GET", path: "/admin/plugins", tag: "Admin", summary: "Installed plugins", auth: "required", permission: "providers.read",
    handler: async () => ({ data: await admin.listPlugins() }),
  }),
  endpoint({
    method: "PATCH", path: "/admin/plugins/:id", tag: "Admin", summary: "Activate or deactivate a plugin", auth: "required", permission: "plugins.manage",
    body: z.object({ status: z.enum(["active", "inactive"]) }),
    handler: async ({ params, body, auth: a, req }) => ({ data: await admin.setPluginStatus(a, params.id, body.status, req) }),
  }),
  endpoint({
    method: "GET", path: "/admin/settings", tag: "Admin", summary: "System settings", auth: "required", permission: "settings.manage",
    handler: async () => ({ data: await listSettings() }),
  }),
  endpoint({
    method: "PUT", path: "/admin/settings/:key", tag: "Admin", summary: "Change a system setting", auth: "required", permission: "settings.manage",
    body: z.object({ value: z.union([z.boolean(), z.string().max(200), z.number()]) }),
    handler: async ({ params, body, auth: a, req }) => {
      const value = await setSetting(params.key, body.value, a.userId);
      await audit({ category: "admin", action: "setting.changed", actorId: a.userId, targetType: "setting", targetId: params.key, meta: { value } }, req);
      return { data: { key: params.key, value } };
    },
  }),
  endpoint({
    method: "GET", path: "/admin/jobs", tag: "Admin", summary: "Background jobs", auth: "required", permission: "jobs.read",
    query: paging.extend({ status: z.enum(["queued", "active", "completed", "failed"]).optional() }),
    handler: async ({ query }) => {
      const { rows, total } = await admin.listJobs(query.page, query.pageSize, query.status);
      return { data: rows, meta: { page: query.page, pageSize: query.pageSize, total } };
    },
  }),
  endpoint({
    method: "GET", path: "/admin/logins", tag: "Admin", summary: "Login attempts", auth: "required", permission: "logs.read",
    query: paging.extend({ success: z.enum(["true", "false"]).optional() }),
    handler: async ({ query }) => {
      const { rows, total } = await admin.listLogins(query.page, query.pageSize, query.success === undefined ? undefined : query.success === "true");
      return { data: rows, meta: { page: query.page, pageSize: query.pageSize, total } };
    },
  }),
];
