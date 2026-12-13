# Database

Status: **implemented (Stages 3–8).** PostgreSQL, Drizzle ORM. Schema: `src/server/db/schema.ts`. Migrations: `drizzle/` (SQL, generated with `npm run db:generate`, applied with `npm run db:migrate`).

## Tables (40)

| Area | Tables | Used by code today |
|---|---|---|
| Identity | `users`, `user_profiles`, `roles`, `permissions`, `role_permissions`, `user_roles`, `sessions`, `devices`, `refresh_tokens`, `api_keys`, `email_tokens`, `login_events` | Yes |
| Operations | `audit_logs`, `background_jobs`, `email_outbox`, `notifications`, `system_settings` | Yes, except writes to `notifications` (no feature creates them yet) |
| Plans and billing | `plans`, `subscriptions`, `invoices`, `transactions` | Yes (Stage 4) |
| Usage | `limit_definitions`, `plan_limits`, `user_limit_overrides`, `usage_counters`, `usage_events` | Yes (Stage 4) |
| Plugins | `plugin_settings` | Yes (Stage 4) |
| Plugins (part) and providers | `plugins`, `providers`, `provider_capabilities`, `provider_accounts`, `provider_health`, `provider_requests`, `routing_rules` | Yes (Stage 5). `provider_accounts.credentials` is AES-256-GCM ciphertext; `routing_rules` has one row per capability (strategy, max attempts, manual provider) and was added by migration `0001` |
| Keyword research | `keyword_searches`, `search_history` | Yes |
| Keyword research | `keyword_lists`, `keyword_list_items` (`metrics` is a snapshot: numbers, source, date, seed), `saved_filters` (`filters` holds the whole view: idea type, filters, sort), `exports` (`params` holds the source and the usage charge; `storage_key` points at the file) | Yes (Stage 6, no schema change) |

In use since Stage 4: `plans`, `limit_definitions`, `plan_limits`, `subscriptions`, `user_limit_overrides`, `usage_counters` (one row per user, limit and period start; the atomic limit check runs on it), `usage_events`, `invoices`, `transactions`, `system_settings`, `plugins`. `db:migrate` creates three starter plans and two limits when both tables are empty.

The remaining tables for later stages were designed and created early so the relationships could be reviewed as a whole. They hold no data and no code reads them yet; they may still change before their stage, through new migrations.

Not created yet (from the earlier draft): `plan_prices`, `subscription_addons`, `invoice_lines`, `coupons`, `tax_rates`, `plugin_logs`, `table_preferences`, `feature_flags`, `webhook_events`. They are added in the stage that needs them.

## Rules in force

- UUID primary keys; `created_at` on every table and `updated_at` where rows change; soft delete on `users` (`deleted_at`).
- Foreign keys with explicit `ON DELETE` behaviour.
- `users.email` is unique case-insensitively (unique index on `lower(email)`).
- Plans, limits and providers are rows, and every check reads them from the database. The only place code names them is the first-install seed (`src/server/billing/plans.ts`: three starter plans, six limits and their starting values) and the `billing.default_plan` default (`free`). An administrator can change or delete all of them afterwards; the seed never runs twice.
- Secrets at rest: passwords are Argon2id hashes; session, refresh, email and API-key tokens are SHA-256 hashes (the raw value exists only in the response that issues it); TOTP secrets are AES-256-GCM encrypted with `ENCRYPTION_KEY`. Provider credentials use the same encryption.
- State changes that must not happen twice use a conditional update that returns the row (email tokens, refresh tokens), so two concurrent requests cannot both succeed.
- `audit_logs.meta` is redacted before insert.

## Not done yet

- Monthly partitioning of the large log tables. Retention is done: the hourly cleanup deletes `provider_requests`, `login_events`, `usage_events` and finished `background_jobs` older than the `logs.retention_days` setting (default 90, minimum 35). `audit_logs` are never deleted.
- Old `email_outbox` rows keep their recipient and subject, but the link inside is removed after 7 days.

## SEO data

Keyword metrics and SERP snapshots are **not** copied per user. A search stores its parameters and a reference to the cached provider response (`cache_key`, provider, fetched-at). List items store the keyword, country and the metrics as they were when saved, with their source and date.

When data volume requires it, keyword and SERP facts move to a columnar store behind the same repository interface (assumption; see RESEARCH.md §4.4).
