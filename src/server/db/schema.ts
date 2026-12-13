/**
 * PostgreSQL schema (Drizzle). One file so foreign keys read top to bottom.
 * Tables for later stages (plans, usage, providers, keyword data) are defined now so the
 * migration history starts complete; their services arrive in Stages 4–6.
 */
import { sql } from "drizzle-orm";
import { bigint, boolean, index, integer, jsonb, numeric, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const ts = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => ts("created_at").notNull().defaultNow();
const updatedAt = () => ts("updated_at").notNull().defaultNow().$onUpdate(() => new Date());

/* ───────────── Identity ───────────── */
export const userStatus = pgEnum("user_status", ["active", "suspended", "banned"]);

export const users = pgTable(
  "users",
  {
    id: id(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    status: userStatus("status").notNull().default("active"),
    suspendedUntil: ts("suspended_until"),
    emailVerifiedAt: ts("email_verified_at"),
    twoFactorSecretEnc: text("two_factor_secret_enc"),
    twoFactorEnabledAt: ts("two_factor_enabled_at"),
    lastLoginAt: ts("last_login_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: ts("deleted_at"),
  },
  (t) => [uniqueIndex("users_email_unique").on(sql`lower(${t.email})`), index("users_status_idx").on(t.status), index("users_created_idx").on(t.createdAt)],
);

export const userProfiles = pgTable("user_profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  timezone: text("timezone").notNull().default("UTC"),
  defaultCountry: text("default_country").notNull().default("US"),
  colorMode: text("color_mode").notNull().default("system"),
  tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
  internalNotes: text("internal_notes"),
  updatedAt: updatedAt(),
});

export const roles = pgTable("roles", {
  id: id(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  isSystem: boolean("is_system").notNull().default(false),
  createdAt: createdAt(),
});
export const permissions = pgTable("permissions", {
  key: text("key").primaryKey(), // "module.action", e.g. "users.suspend"
  module: text("module").notNull(),
  description: text("description").notNull(),
});
export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleId: uuid("role_id").notNull().references(() => roles.id, { onDelete: "cascade" }),
    permissionKey: text("permission_key").notNull().references(() => permissions.key, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permissionKey] })],
);
export const userRoles = pgTable(
  "user_roles",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    roleId: uuid("role_id").notNull().references(() => roles.id, { onDelete: "cascade" }),
    grantedBy: uuid("granted_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roleId] })],
);

export const devices = pgTable(
  "devices",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    fingerprint: text("fingerprint").notNull(), // hash of client-supplied device id, or of the user agent for browsers
    name: text("name").notNull(),
    platform: text("platform").notNull().default("web"), // web | ios | android
    appVersion: text("app_version"),
    pushToken: text("push_token"), // reserved for future push notifications
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    revokedAt: ts("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("devices_user_fingerprint_unique").on(t.userId, t.fingerprint)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    deviceId: uuid("device_id").references(() => devices.id, { onDelete: "set null" }),
    kind: text("kind").notNull().default("web"), // web (cookie) | mobile (bearer)
    tokenHash: text("token_hash").notNull().unique(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    impersonatorId: uuid("impersonator_id").references(() => users.id, { onDelete: "set null" }),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    expiresAt: ts("expires_at").notNull(),
    revokedAt: ts("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId, t.createdAt)],
);

export const refreshTokens = pgTable(
  "refresh_tokens",
  {
    id: id(),
    sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    familyId: uuid("family_id").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    usedAt: ts("used_at"),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("refresh_tokens_family_idx").on(t.familyId)],
);

export const emailTokens = pgTable(
  "email_tokens",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // verify_email | reset_password
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: ts("expires_at").notNull(),
    usedAt: ts("used_at"),
    createdAt: createdAt(),
  },
  (t) => [index("email_tokens_user_idx").on(t.userId, t.type)],
);

export const apiKeys = pgTable(
  "api_keys",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    prefix: text("prefix").notNull(), // first characters, shown in lists
    keyHash: text("key_hash").notNull().unique(),
    scopes: text("scopes").array().notNull().default(sql`'{}'::text[]`),
    lastUsedAt: ts("last_used_at"),
    expiresAt: ts("expires_at"),
    revokedAt: ts("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [index("api_keys_user_idx").on(t.userId)],
);

export const loginEvents = pgTable(
  "login_events",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    success: boolean("success").notNull(),
    reason: text("reason"), // bad_password | unknown_user | suspended | two_factor_failed | rate_limited
    ip: text("ip"),
    userAgent: text("user_agent"),
    isNewDevice: boolean("is_new_device").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("login_events_user_idx").on(t.userId, t.createdAt), index("login_events_email_idx").on(t.email, t.createdAt)],
);

/* ───────────── Plans, subscriptions, billing (Stage 4) ───────────── */
export const plans = pgTable("plans", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  kind: text("kind").notNull().default("recurring"), // free | trial | recurring | lifetime | one_time | credit | enterprise | addon
  priceCents: integer("price_cents").notNull().default(0),
  currency: text("currency").notNull().default("USD"),
  billingCycle: text("billing_cycle").notNull().default("monthly"), // monthly | quarterly | annual | lifetime | none
  trialDays: integer("trial_days").notNull().default(0),
  autoRenew: boolean("auto_renew").notNull().default(true),
  features: jsonb("features").$type<Record<string, unknown>>().notNull().default({}),
  enabledTools: text("enabled_tools").array().notNull().default(sql`'{}'::text[]`),
  isPublic: boolean("is_public").notNull().default(true),
  displayOrder: integer("display_order").notNull().default(0),
  archivedAt: ts("archived_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    planId: uuid("plan_id").notNull().references(() => plans.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("active"), // trialing | active | past_due | canceled | expired
    currentPeriodStart: ts("current_period_start").notNull().defaultNow(),
    currentPeriodEnd: ts("current_period_end"),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    credits: integer("credits").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("subscriptions_user_idx").on(t.userId, t.status), index("subscriptions_period_idx").on(t.currentPeriodEnd)],
);

export const invoices = pgTable(
  "invoices",
  {
    id: id(),
    number: text("number").notNull().unique(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    subscriptionId: uuid("subscription_id").references(() => subscriptions.id, { onDelete: "set null" }),
    status: text("status").notNull().default("open"), // draft | open | paid | void | refunded
    subtotalCents: integer("subtotal_cents").notNull(),
    discountCents: integer("discount_cents").notNull().default(0),
    taxCents: integer("tax_cents").notNull().default(0),
    totalCents: integer("total_cents").notNull(),
    currency: text("currency").notNull().default("USD"),
    lines: jsonb("lines").$type<{ description: string; amountCents: number; quantity: number }[]>().notNull().default([]),
    dueAt: ts("due_at"),
    paidAt: ts("paid_at"),
    createdAt: createdAt(),
  },
  (t) => [index("invoices_user_idx").on(t.userId, t.createdAt)],
);

export const transactions = pgTable(
  "transactions",
  {
    id: id(),
    invoiceId: uuid("invoice_id").references(() => invoices.id, { onDelete: "set null" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    type: text("type").notNull(), // payment | refund | manual
    status: text("status").notNull(), // succeeded | failed | pending
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull().default("USD"),
    gateway: text("gateway").notNull().default("simulated"),
    gatewayReference: text("gateway_reference"),
    createdAt: createdAt(),
  },
  (t) => [index("transactions_user_idx").on(t.userId, t.createdAt)],
);

/* ───────────── Usage limits (Stage 4) ───────────── */
export const limitDefinitions = pgTable("limit_definitions", {
  id: id(),
  key: text("key").notNull().unique(), // e.g. "keyword.searches"
  name: text("name").notNull(),
  description: text("description"),
  unit: text("unit").notNull().default("count"),
  period: text("period").notNull(), // request | minute | hour | day | week | month | billing_cycle | lifetime | rolling | custom
  periodSeconds: integer("period_seconds"), // for rolling / custom windows
  chargeOnCacheHit: boolean("charge_on_cache_hit").notNull().default(false),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});
export const planLimits = pgTable(
  "plan_limits",
  {
    planId: uuid("plan_id").notNull().references(() => plans.id, { onDelete: "cascade" }),
    limitId: uuid("limit_id").notNull().references(() => limitDefinitions.id, { onDelete: "cascade" }),
    value: bigint("value", { mode: "number" }), // null = unlimited
  },
  (t) => [primaryKey({ columns: [t.planId, t.limitId] })],
);
export const userLimitOverrides = pgTable(
  "user_limit_overrides",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    limitId: uuid("limit_id").notNull().references(() => limitDefinitions.id, { onDelete: "cascade" }),
    value: bigint("value", { mode: "number" }),
    expiresAt: ts("expires_at"),
    reason: text("reason"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.limitId] })],
);
export const usageCounters = pgTable(
  "usage_counters",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    limitId: uuid("limit_id").notNull().references(() => limitDefinitions.id, { onDelete: "cascade" }),
    periodStart: ts("period_start").notNull(),
    used: bigint("used", { mode: "number" }).notNull().default(0),
    reserved: bigint("reserved", { mode: "number" }).notNull().default(0),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.limitId, t.periodStart] })],
);
export const usageEvents = pgTable(
  "usage_events",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    limitId: uuid("limit_id").notNull().references(() => limitDefinitions.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // reserve | consume | release | refund | reset | grant
    amount: bigint("amount", { mode: "number" }).notNull(),
    reference: text("reference"), // idempotency / request id
    meta: jsonb("meta").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [index("usage_events_user_idx").on(t.userId, t.createdAt), uniqueIndex("usage_events_reference_unique").on(t.limitId, t.reference, t.type)],
);

/* ───────────── Plugins and providers (Stages 4–5) ───────────── */
export const plugins = pgTable("plugins", {
  id: text("id").primaryKey(), // manifest id
  name: text("name").notNull(),
  category: text("category").notNull(),
  version: text("version").notNull(),
  status: text("status").notNull().default("installed"), // installed | active | inactive
  manifest: jsonb("manifest").$type<Record<string, unknown>>().notNull(),
  installedAt: createdAt(),
  updatedAt: updatedAt(),
});
export const pluginSettings = pgTable("plugin_settings", {
  pluginId: text("plugin_id").primaryKey().references(() => plugins.id, { onDelete: "cascade" }),
  settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
  secretsEnc: text("secrets_enc"),
  updatedAt: updatedAt(),
});

export const providers = pgTable("providers", {
  id: id(),
  identifier: text("identifier").notNull().unique(),
  pluginId: text("plugin_id").references(() => plugins.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  baseUrl: text("base_url"),
  authMethod: text("auth_method").notNull().default("none"),
  enabled: boolean("enabled").notNull().default(true),
  priority: integer("priority").notNull().default(100),
  weight: integer("weight").notNull().default(1),
  timeoutMs: integer("timeout_ms").notNull().default(10000),
  cacheTtlSec: integer("cache_ttl_sec").notNull().default(86400),
  costPerRequest: numeric("cost_per_request", { precision: 12, scale: 6 }).notNull().default("0"),
  retryPolicy: jsonb("retry_policy").$type<{ maxAttempts: number; baseDelayMs: number }>().notNull().default({ maxAttempts: 2, baseDelayMs: 250 }),
  countries: text("countries").array().notNull().default(sql`'{}'::text[]`),
  searchEngines: text("search_engines").array().notNull().default(sql`'{}'::text[]`),
  settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});
export const providerCapabilities = pgTable(
  "provider_capabilities",
  {
    providerId: uuid("provider_id").notNull().references(() => providers.id, { onDelete: "cascade" }),
    capability: text("capability").notNull(),
  },
  (t) => [primaryKey({ columns: [t.providerId, t.capability] })],
);
export const providerAccounts = pgTable(
  "provider_accounts",
  {
    id: id(),
    providerId: uuid("provider_id").notNull().references(() => providers.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    credentialsEnc: text("credentials_enc"), // AES-256-GCM; never returned by any API
    status: text("status").notNull().default("active"),
    priority: integer("priority").notNull().default(100),
    rateLimitPerMin: integer("rate_limit_per_min"),
    dailyQuota: integer("daily_quota"),
    monthlyQuota: integer("monthly_quota"),
    creditsRemaining: numeric("credits_remaining", { precision: 14, scale: 4 }),
    expiresAt: ts("expires_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("provider_accounts_provider_idx").on(t.providerId, t.priority)],
);
export const providerHealth = pgTable("provider_health", {
  accountId: uuid("account_id").primaryKey().references(() => providerAccounts.id, { onDelete: "cascade" }),
  state: text("state").notNull().default("closed"), // circuit: closed | open | half_open
  consecutiveFailures: integer("consecutive_failures").notNull().default(0),
  cooldownUntil: ts("cooldown_until"),
  lastSuccessAt: ts("last_success_at"),
  lastFailureAt: ts("last_failure_at"),
  lastError: text("last_error"),
  avgLatencyMs: integer("avg_latency_ms"),
  updatedAt: updatedAt(),
});
export const providerRequests = pgTable(
  "provider_requests",
  {
    id: id(),
    traceId: text("trace_id").notNull(),
    providerId: uuid("provider_id").references(() => providers.id, { onDelete: "set null" }),
    accountId: uuid("account_id").references(() => providerAccounts.id, { onDelete: "set null" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    tool: text("tool").notNull(),
    capability: text("capability").notNull(),
    status: text("status").notNull(), // success | error | timeout | rate_limited | cache_hit
    attempt: integer("attempt").notNull().default(1),
    isFallback: boolean("is_fallback").notNull().default(false),
    latencyMs: integer("latency_ms"),
    cost: numeric("cost", { precision: 12, scale: 6 }).notNull().default("0"),
    errorCode: text("error_code"),
    createdAt: createdAt(),
  },
  (t) => [index("provider_requests_created_idx").on(t.createdAt), index("provider_requests_provider_idx").on(t.providerId, t.createdAt), index("provider_requests_trace_idx").on(t.traceId)],
);
/** How providers are ordered for one capability. One row per capability; without a row the default is priority order. */
export const routingRules = pgTable("routing_rules", {
  capability: text("capability").primaryKey(),
  strategy: text("strategy").notNull().default("priority"),
  maxAttempts: integer("max_attempts").notNull().default(3),
  manualProviderId: uuid("manual_provider_id").references(() => providers.id, { onDelete: "set null" }),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: updatedAt(),
});

/* ───────────── Keyword research (Stage 6) ───────────── */
export const keywordSearches = pgTable(
  "keyword_searches",
  {
    id: id(),
    cacheKey: text("cache_key").notNull().unique(), // hash of (capability, keyword, country, language, engine, device)
    keyword: text("keyword").notNull(),
    country: text("country").notNull(),
    language: text("language"),
    searchEngine: text("search_engine").notNull().default("google"),
    device: text("device").notNull().default("desktop"),
    providerIdentifier: text("provider_identifier").notNull(),
    resultCount: integer("result_count"),
    fetchedAt: ts("fetched_at").notNull().defaultNow(),
    expiresAt: ts("expires_at"),
  },
  (t) => [index("keyword_searches_keyword_idx").on(t.keyword, t.country)],
);
export const searchHistory = pgTable(
  "search_history",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    searchId: uuid("search_id").references(() => keywordSearches.id, { onDelete: "set null" }),
    keyword: text("keyword").notNull(),
    country: text("country").notNull(),
    tool: text("tool").notNull().default("keyword_research"),
    params: jsonb("params").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index("search_history_user_idx").on(t.userId, t.createdAt)],
);
export const keywordLists = pgTable(
  "keyword_lists",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("keyword_lists_user_name_unique").on(t.userId, sql`lower(${t.name})`)],
);
export const keywordListItems = pgTable(
  "keyword_list_items",
  {
    id: id(),
    listId: uuid("list_id").notNull().references(() => keywordLists.id, { onDelete: "cascade" }),
    keyword: text("keyword").notNull(),
    country: text("country").notNull(),
    metrics: jsonb("metrics").$type<Record<string, unknown>>().notNull().default({}), // snapshot incl. source + date
    notes: text("notes"),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("keyword_list_items_unique").on(t.listId, t.keyword, t.country), index("keyword_list_items_list_idx").on(t.listId, t.createdAt)],
);
export const savedFilters = pgTable(
  "saved_filters",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    tool: text("tool").notNull(),
    name: text("name").notNull(),
    filters: jsonb("filters").$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("saved_filters_unique").on(t.userId, t.tool, sql`lower(${t.name})`)],
);

/* ───────────── Operations ───────────── */
export const exportsTable = pgTable(
  "exports",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    tool: text("tool").notNull(),
    format: text("format").notNull(), // csv | xlsx | json
    scope: text("scope").notNull(),
    filename: text("filename").notNull(),
    params: jsonb("params").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status").notNull().default("queued"), // queued | processing | ready | failed | expired
    rowCount: integer("row_count"),
    storageKey: text("storage_key"),
    error: text("error"),
    expiresAt: ts("expires_at"),
    createdAt: createdAt(),
    completedAt: ts("completed_at"),
  },
  (t) => [index("exports_user_idx").on(t.userId, t.createdAt)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    data: jsonb("data").$type<Record<string, unknown>>(),
    readAt: ts("read_at"),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.createdAt)],
);

export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: id(),
    toEmail: text("to_email").notNull(),
    template: text("template").notNull(),
    subject: text("subject").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status").notNull().default("queued"), // queued | sent | failed
    attempts: integer("attempts").notNull().default(0),
    sentAt: ts("sent_at"),
    createdAt: createdAt(),
  },
  (t) => [index("email_outbox_status_idx").on(t.status, t.createdAt)],
);

export const backgroundJobs = pgTable(
  "background_jobs",
  {
    id: id(),
    queueJobId: text("queue_job_id"),
    name: text("name").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status").notNull().default("queued"), // queued | active | completed | failed
    attempts: integer("attempts").notNull().default(0),
    error: text("error"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    startedAt: ts("started_at"),
    finishedAt: ts("finished_at"),
  },
  (t) => [index("background_jobs_status_idx").on(t.status, t.createdAt), index("background_jobs_name_idx").on(t.name, t.createdAt)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    category: text("category").notNull(), // auth | admin | user | security | billing | system
    action: text("action").notNull(), // e.g. "auth.login"
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    impersonatorId: uuid("impersonator_id").references(() => users.id, { onDelete: "set null" }),
    targetType: text("target_type"),
    targetId: text("target_id"),
    ip: text("ip"),
    userAgent: text("user_agent"),
    requestId: text("request_id"),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index("audit_logs_created_idx").on(t.createdAt), index("audit_logs_actor_idx").on(t.actorId, t.createdAt), index("audit_logs_action_idx").on(t.action, t.createdAt)],
);

export const systemSettings = pgTable("system_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: updatedAt(),
});
