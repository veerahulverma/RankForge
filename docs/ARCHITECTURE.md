# Architecture

Status: **target design**. Only the parts marked *implemented* exist today.

## Shape

```
Web app (Next.js App Router)      Future Android / iOS apps
            │                               │
            └────────────┬──────────────────┘
                         ▼
              REST API  /api/v1  (OpenAPI)
                         │
            Application services (modules)
                         │
   ┌──────────┬──────────┼───────────┬────────────┐
   ▼          ▼          ▼           ▼            ▼
PostgreSQL  Redis     Job queue   Provider     Object storage
(ORM)      (cache,    (exports,   manager      (export files)
            limits)    bulk)      → plugins
```

Rules:
- Business logic never imports React or Next.js. Platform services (auth, permissions, audit, cache, jobs, HTTP) live in `src/server/*` *(implemented)*; SEO domain logic lives in `src/modules/*`.
- One API handler (`src/server/http`) takes a web `Request` and returns a `Response`. Next.js only forwards to it, so the API can be tested without a server and moved to another runtime unchanged *(implemented)*.
- Endpoints are declared once (`endpoint({...})`): the declaration drives validation, authentication, permission, rate limit and the OpenAPI document *(implemented)*.
- Route handlers and React components only validate input (Zod), call a module service, and shape the response.
- The web app calls the same `/api/v1` endpoints the mobile apps will call.

## Modules

| Module | Responsibility |
|---|---|
| core | Config, errors, result types, IDs, clock, request context |
| auth | Registration, login, sessions, refresh-token rotation, 2FA, password reset, devices |
| users | Profiles, preferences, tags, notes |
| permissions | Roles, permissions, policy checks |
| admin | Admin-only orchestration; impersonation |
| billing | Invoices, transactions, coupons, taxes, payment-gateway plugins (simulated in Phase 1) |
| subscriptions | Plans, subscriptions, add-ons, per-user overrides |
| usage | Limit definitions, counters, reserve / consume / release / refund |
| plugins | Manifest validation, lifecycle, dependency checks, settings |
| themes | Token sets and layout recipes — *implemented (prototype)* |
| providers | Provider interface, manager, router, health, circuit breaker, request log |
| keyword-research | Schema, query engine, sample generator, search service, lists, saved filters, exports — *implemented* |
| notifications | In-app and email; push later |
| reports, exports | Export jobs, formats, history, expiry |
| cache | Keyed cache with TTL and freshness metadata |
| jobs | Queue, workers, retries |
| audit | Audit log with redaction |
| developer-api | API keys, scopes, rate limits |

Adding an SEO tool = a new module + provider capabilities + routes + a plugin manifest. No other module changes.

## Provider pipeline

*Implemented in Stage 5 for the `keyword_ideas` capability: accounts with encrypted credentials, seven routing strategies, country filter, retry, failover, per-account circuit breaker, quotas and rate limits, cache, request log, health check, statistics. Not implemented: asynchronous (task-based) providers, scheduled health checks, idempotency keys. See PROVIDER-DEVELOPMENT.md for exact behaviour; the list below is the full target.*

`SEO tool → Provider Manager → Provider Router → Provider Plugin → Normalized response → Cache → Application`

- **Interface:** capabilities such as `keyword.overview`, `keyword.suggestions`, `keyword.volume`, `keyword.difficulty`, `keyword.history`, `serp.analysis`, `keyword.related`, `keyword.bulk`. New modules register new capabilities.
- **Sync and async:** research shows providers are either synchronous or task-based (submit, poll or webhook). The interface supports both.
- **Routing strategies:** priority, round robin, weighted, lowest cost, fastest, highest remaining quota, capability, country, manual.
- **Failover triggers:** rate limit, quota or credits exhausted, auth failure, unavailable, timeout, retryable 5xx, unsupported operation. Invalid user input is never retried elsewhere.
- **Protection:** circuit breaker, exponential backoff, cooldown, health checks, max fallback attempts, request tracing, idempotency keys to avoid double billing.
- **Normalization:** one internal schema; each value keeps provider, metric definition, timestamp, country, device, engine, currency. Unavailable metrics are `null`.
- Provider switching is for resilience and cost control within each provider's terms, not to get around contractual limits.

## Exports and file storage

`POST /keywords/exports` checks ownership, takes one unit of `keyword.exports`, records the export and queues a `keywords.export` job. The worker rebuilds the rows on the server from the same view definition the table and the shareable link use (`src/modules/keyword-research/view.ts`), writes the file through `src/server/storage` (local disk under `STORAGE_DIR`; callers only see keys, so an object store can replace it), and marks the export ready with an expiry from the `exports.retention_hours` setting. A failed export is marked failed, refunded and not retried. Downloads go through the API and are limited to the owner. Expired files are removed when their owner lists exports and by the hourly cleanup job.

## Usage accounting

Implemented in `src/server/billing/usage.ts`; every tool charges through it by limit key.

1. **Resolve** the value for the user: an unexpired per-user override, else the active plan's value, else not included (0). `null` is unlimited. The active plan is the user's current subscription or, without one, the plan named by the `billing.default_plan` setting.
2. **Consume** before the work starts with one statement: insert the period's counter or add to it only where `used + n <= limit`. PostgreSQL decides, so parallel requests cannot go past the limit. A refusal is `limit_exceeded` with the reset time.
3. **Refund** when the work fails (every provider failed) or when the answer came from cache and the limit is set not to count cached answers.
4. **Reset** by an admin, per limit or for all of a user's limits.

Internal retries and provider fallbacks happen inside one charge, so a user is charged once. Limits with period `request` are caps read by the tool (for example rows per search), not counters. Each consume, refund and reset is also written to `usage_events`. The earlier draft kept counters in Redis; PostgreSQL was chosen because the counter and the audit trail then cannot disagree.

## Data loading (web)

TanStack Query per section, so each panel loads, fails and retries on its own; request cancellation on filter change; deduplication by query key; stale-while-revalidate with a visible "updated" date; filter, sort and pagination run in the shared query engine: the web app loads one dataset per search (capped by the plan) and filters it in the browser, and `GET /keywords/ideas` runs the same engine on the server for API and mobile clients.

## Security

*Implemented in Stage 3 unless marked planned.* Argon2id password hashing; HttpOnly, SameSite=Lax cookies for web (Secure when `APP_URL` is https); rotating refresh tokens for mobile; CSRF protection on cookie-authenticated writes; Zod validation at every boundary; parameterized queries through the ORM; provider credentials encrypted at rest and never returned by any API; redaction in logs; ownership checks in every query that takes an id from the client. Session tokens, refresh tokens, email tokens and API keys are stored as SHA-256 hashes; TOTP secrets are encrypted with AES-256-GCM. Login is limited per email + address and per email. Error responses never contain internal messages. The app refuses to start in production with the placeholder secrets.

Known limits: the client address is read from `X-Forwarded-For` at the position given by `TRUSTED_PROXY_HOPS` (default 1 proxy), so that setting must match the real number of proxies; the rate limiter is fixed-window.

## Assumptions (not verified facts about competitors)

See RESEARCH.md §4.4. In short: PostgreSQL is enough for Phase 1; a columnar store can be added behind the repository interface when real data volumes require it.

## Technology

Implemented: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Radix primitives with shadcn/ui conventions, Recharts 3, lucide icons, PostgreSQL 16, Drizzle ORM, Redis (ioredis), BullMQ, Zod 4, TanStack Query, Argon2id, jose (JWT), otpauth (TOTP), Vitest, Playwright.

ORM choice: Drizzle rather than Prisma. Reasons: schema and queries are plain TypeScript with no code-generation step or separate engine binary, SQL migrations are readable and reviewable, and atomic statements such as "mark this token used only if it is still unused" are easy to write, which the usage-limit engine will depend on.

The keyword table is built in-house (column resize, reorder and row windowing); TanStack Table is not used. Planned: object storage for exports.
