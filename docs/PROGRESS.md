# Progress

Last updated: 2026-12-12 · **Stages 1–8 complete. Phase 1 is finished and waiting for the owner's review.** Production theme: A "Professional Enterprise".

## Completed

**Stage 1 — Research**
- `docs/RESEARCH.md`: feature comparison, metric definitions, pricing and limits, user complaints, workflows, provider API conventions, architectural assumptions.
- Caveat: sources were read as search excerpts; vendor sites were not reachable from the build sandbox. Open verification items are listed at the end of that document.

**Stage 2 — Theme prototypes**
- Preview page with theme (A–E), screen, viewport (320–2560px or fit) and light / dark / system switching.
- Eight screens per theme, sharing data and behaviour: dashboard, keyword search, keyword overview + charts, results table + filters, login, registration, settings, admin dashboard.
- Working in the prototype: keyword search (single and multiple), country switch, recent searches (reuse, clear), 16 idea categories with counts, filters (volume, difficulty, CPC, word count, intent, include / exclude with any / all, SERP features, questions, branded), active chips, groups panel (select, hide, sort), multi-column sort, pagination, page size, row selection, select all matching, column visibility, density toggle, CSV download and clipboard copy (formula-injection safe), SERP sheet, loading and empty states, form validation, session revocation (local), admin date range.
- Verified: 75/75 functional checks across five themes; no horizontal page overflow and no console errors at 320, 375, 390, 430, 768, 1024, 1280, 1440, 1920 and 2560px in light and dark.

**Stage 3 — Core infrastructure**
- **Database:** PostgreSQL schema of 39 tables with Drizzle ORM and a first migration; `db:migrate` also syncs permissions and system roles. Tables for Stages 4–6 exist but are unused (see DATABASE.md).
- **Authentication:** registration, login, logout, email verification, resend, forgot / reset password, change password, TOTP two-factor (setup, enforce at login, disable), web sessions in an HttpOnly cookie, mobile access tokens with rotating refresh tokens and reuse detection, device records, session and device revocation, API keys.
- **Permissions:** catalog of 20 `module.action` permissions, 7 system roles (super admin, admin, support, billing manager, developer, analyst, user), enforced per endpoint. Suspended and banned accounts are locked out of login and of existing sessions.
- **API architecture:** one framework-free handler for `/api/v1` (26 endpoints), declarative endpoint definitions, Zod validation, standard envelope and error codes, CSRF protection, per-endpoint rate limits, request ids, OpenAPI 3.1 document generated from the definitions.
- **Cache:** Redis key-value store with in-memory fallback, read-through cache that de-duplicates concurrent misses and never caches failures, fixed-window rate limiter.
- **Background jobs:** BullMQ queue mirrored in `background_jobs` (status, attempts, error), retry with backoff, separate worker process, email outbox job, cleanup job (runs hourly).
- **Logging:** structured JSON logs and an audit log, both with secret redaction.
- **Application layout and design system:** Theme A applied to real routes — login with two-factor step, registration, forgot / reset password, email confirmation, guarded app shell, dashboard, settings (profile, appearance, password, two-factor, sessions, API keys). Colour mode is saved to the profile.
- **Verified:** 60/60 API and unit tests against real PostgreSQL and Redis; 44/44 browser checks; 75/75 theme-preview checks; typecheck, lint and build clean. Details in TESTING.md.

**Live keyword ideas (2026-12-08, requested ahead of Stages 4–5)**
- Provider layer with plugin interface, database-driven enable / priority, fallback, circuit breaker, cache and a log of every provider call.
- Live search suggestions provider (keyless, Google's public suggestion service) and the mock provider as a labelled fallback.
- Keyword API with server-side filter, sort and pagination; search history; admin tracking endpoints.
- Real app keyword pages load from the server; the browser contacts only our API.
- Verified: 71/71 API tests, 50/50 browser checks with real suggestions.

**Stage 4 — Admin panel, plans and usage limits**
- **Usage limits:** limit definitions, plan values, per-user overrides, usage counters and events; atomic enforcement on the backend; refund when a provider fails; reset by an admin. Outside the first-install seed, nothing in code names a plan or a limit value.
- **Plans and subscriptions:** admin-managed plans, default plan as a setting, user plan switch and cancel, expiry back to the default plan, simulated invoices and transactions.
- **Admin panel** (`/admin`): overview with totals and charts, user management, custom roles, plans and limits, providers and plugins, activity views, system settings. Each tab and action is tied to a permission; the API checks the same permission again.
- **User side:** Plan & usage page, usage card on the dashboard, limit and cap messages on keyword pages.
- **Verified:** 96/96 API tests; 52/52 browser checks for this stage and 50/50 for the earlier app test; 75/75 theme-preview checks; typecheck, lint and build clean.

### Stage 8 — final review (2026-12-12)

Two independent reviews of the whole codebase (security; rule compliance, UI and documentation), each finding checked in the code before it was fixed.

- **Security fixes:** an empty answer from the live source no longer counts as a provider fault (a user could keep the source switched off for everyone by sending nonsense keywords); two-factor codes work once and ten wrong codes lock code entry for the account; API-key scopes are enforced; assigning a role needs the permissions that role carries; a password reset revokes API keys and other reset links; only a super admin can change a super admin's plan, limits or usage; the client address is read from the trusted end of `X-Forwarded-For`; a keyword search is charged once however the history is used; an export that cannot be queued or never finishes is refunded; old log rows and old email links are deleted on a schedule; oversized bodies are cut off while reading; malformed paths and cookies answer 4xx.
- **Honest interface:** the search form offers only what the server acts on; filters and idea types the current data source cannot answer are shown as unavailable, not as empty results or zero; the data badge follows the data on screen (never "Live" over sample data); the overview shows any metric the answering source provides; unused permissions are labelled "Not used yet"; plan limits read "Up to 3 lists", not "per search"; all destructive actions use one confirm button.
- **Less duplication:** billing cycles, limit periods, routing strategies, the per-request keyword cap, difficulty bands and money / limit formatting each live in one place.
- **Documentation corrected** where it described earlier stages as still planned.
- **Verified:** 157/157 API tests; browser checks 53/53, 52/52, 29/29, 55/55 and 38/38; 75/75 theme-preview checks; typecheck, lint and production build clean.

## Current functionality

A working application with real accounts. A person can register, confirm their email (link from the worker log or `email_outbox` — no email is delivered yet), log in, protect the account with two-factor, manage sessions and API keys, edit their profile and switch colour mode. Everything persists in PostgreSQL.

Keyword search returns **real keyword ideas** (several hundred per seed) through the server. Volume, difficulty, CPC and trend are empty because the free source does not have them. Every search and every provider call is recorded.

Each account is on a plan with limits. The starter data gives the Free plan 10 new searches a day and 100 results per search; staff can change every number, add plans and limits, override a single user, and see what is happening on the platform from `/admin`. Billing is simulated: switching plan takes no money.

Behind keyword search there is now a full provider layer (Stage 5): several providers and several accounts per provider, encrypted credentials, seven routing strategies, retry, failover, a circuit breaker per account, quotas and rate limits per account, health checks and statistics, all managed from Admin → Providers. Verified with 22 API tests and 29 browser checks. The only real source is still the keyless suggestion service; the two extra providers are sample-data stand-ins, disabled by default.

**Not built in Stage 5:** a real paid provider; SERP or metrics data; asynchronous (task-based) providers and webhooks; scheduled health checks (health comes from real traffic and the on-demand check); idempotency keys; encryption-key rotation; a log row when an account is skipped for its own quota. The provider admin screens were checked at 1366 px and 360 px in light mode only.

Keyword Research (Stage 6) now covers the working loop: search → filter and sort → save the view or share it as a link → select keywords into lists → export the view, a selection or a list as CSV, XLSX or JSON. Exports are built by the worker and kept for a limited time; lists, saved filters and exports each have a plan limit stored as a row. The table supports column resize and reorder and pages of up to 500 rows. Verified with 22 API tests and 55 browser checks (140 API tests and 261 browser and preview checks in total).

**Not built in Stage 6:** SERP data and volume / difficulty / CPC (no data source connected; the screens say so); bulk keyword analysis; list sharing, tags in the UI, refreshing saved numbers; renaming a saved filter; account-level table preferences (they are per browser); object storage for export files (local disk only). Header drag-to-reorder was tested by hand through the Columns panel path only; the new pages were checked at 1366 px and 360 px in light mode, not in dark mode or at tablet width. The XLSX writer is in-house (package installation was not permitted) and was checked with an independent reader, not with Excel itself.

**Stage 7 — Integration testing (2026-12-09).** Every suite was run on a newly created database: 142 API tests, 224 browser checks across five suites on the real app, 75 preview checks, and the responsive audit of the preview in light and dark. Three defects were found and fixed: capacity limits passable by simultaneous requests, a 500 on simultaneous duplicate registration, and missing security headers. Details in CHANGELOG 0.7.0 and TESTING.md.

**Not tested:** browsers other than Chromium; a real screen reader; an automated accessibility engine; sustained load; real email delivery (none is configured); a real payment gateway (billing is simulated); a paid data provider (none is connected); restore from backup; multi-server deployment.

## Pending

- Owner review of Phase 1. No further SEO tool is started without approval.
- All later SEO modules in `ROADMAP.md`.

## Known issues and limitations

- **No email delivery.** Verification and reset emails are only written to `email_outbox`. In development the worker logs the link; in production messages stay queued. An email provider is needed before real users can verify or reset.
- **Billing is simulated.** No payment gateway, no automatic renewal, no refunds, coupons, taxes or invoice PDFs. A paid plan ends at its period end and the user returns to the default plan.
- **Admin gaps:** no impersonation, no creating users or editing their profile from the panel, no job retry, no viewer for server logs. The first administrator is still created with `npm run admin:create`.
- **Plugins can only be switched on and off.** Install, update, configure and uninstall are not built; plugins are code shipped with the app.
- **A user at their search limit cannot open a result another user already cached**, because the limit is checked before the lookup. A limit can be set to not count cached answers (Plans & limits → the limit → "Count answers served from cache").
- The default plan's limits are shown to users even if that plan is hidden; a default plan with no limits listed gives no searches.
- **Keyword metrics are missing.** Only phrases are live. Volume, difficulty, CPC, competition, trend and SERP features need a metrics provider (an official, usually paid, API), which needs the owner's approval.
- **No SERP results.** Google returns no results to plain server requests and this project does not build ways around its bot checks. A SERP provider (official API) is needed.
- **The live source is unofficial.** No uptime promise; Google may throttle or change it, and automated use may breach its terms. It can be disabled through `PATCH /admin/providers/live-suggest`.
- **Language is not selectable.** Lookups use English for the chosen country; the search form says so. Device and search engine are not selectable either (Google only). Bulk (multi-keyword) analysis is not built.
- Brand detection is not available for live rows (`isBranded` is always false). Intent is a wording-based estimate.
- The preview at `/themes` still shows sample plan and admin data, labelled as mock; the real app shows real data.
- Two-factor setup shows a setup key and an `otpauth://` link, not a QR code. No backup codes yet.
- Changing the account email address is not available.
- The client address depends on `TRUSTED_PROXY_HOPS` matching the real number of proxies (DEPLOYMENT.md).
- The rate limiter uses fixed windows, so a short burst across a window boundary can reach twice the limit.
- `Idempotency-Key` is documented as planned but not implemented.
- **Review findings left open, on purpose:**
  - Starter plans, their prices and starting limit values are written in the first-install seed (they are rows an admin can change afterwards). Endpoint rate limits, circuit-breaker thresholds, the 24-hour "same search" window and the 1,000-keyword request cap are constants in code, not admin settings. The country list is a constant, not provider coverage data.
  - The per-email sign-in cap (20 attempts in 15 minutes) lets someone who knows an email address lock that account's sign-in for up to 15 minutes. Removing the cap would allow password guessing from many addresses, so it stays.
  - Monthly usage counters are keyed on the subscription's start, so cancelling and subscribing again starts a fresh period. This matters only with real billing.
  - Four permissions (`users.create`, `users.update`, `users.impersonate`, `billing.manage`) guard features that are not built; they are labelled "Not used yet" in Admin → Roles.
  - "Copy" on the ideas table copies rows to the clipboard in the browser and is not counted as an export; file exports are counted.
  - The keyword table, the admin table and the list / export tables are separate components (same design tokens, three pager implementations). There are three error-state components for three contexts (page, panel, plan limit).
  - The search-results card on the overview is fixed text; it does not ask the server whether a search-results source exists.
  - The disabled "Planned" entries stay in the navigation, labelled as planned.
  - Verification and reset links are logged by the development worker (there is no mail transport); in production they are neither logged nor sent.
- Large append-only tables are not partitioned yet.
- The static, server-less copy of the theme preview was removed; the previously shared preview link is a snapshot of Stage 2.
- Not tested: browsers other than Chromium, real touch devices, load.
- Carried over from Stage 2: multi-keyword search opens ideas for the first keyword only; shadcn/ui components are hand-written to shadcn conventions; mock keyword phrases can read oddly; research prices and limits are unverified against live pages.

## Architectural decisions

| # | Decision | Reason |
|---|---|---|
| 1 | A theme is a token set plus a layout recipe; screens are shared | Lets the five themes be compared on identical data and behaviour, and makes the chosen theme a configuration, not a fork |
| 2 | Components reference semantic tokens only; control heights come from `--control-h-*` | One place to change brand colours, radius, density and typography; equal-purpose controls stay the same size |
| 3 | Normalized keyword schema with nullable metrics and a `DataSource` | Providers differ; missing data must never look like zero; difficulty scales are not comparable |
| 4 | Query engine is pure TypeScript with no framework imports | Same code will run behind the REST API for web and mobile |
| 5 | Mock generator is deterministic (hash-seeded) and lives under `keyword-research/mock` | Stable pagination, sorting and exports; becomes the Mock Provider plugin in Stage 5 |
| 6 | Preview renders each theme in an iframe | Real viewport per theme, so responsive behaviour is tested truthfully |
| 7 | Self-hosted fonts via npm packages | No runtime dependency on a font CDN |
| 8 | Chart series use one validated categorical palette in every theme | Colour-blind-safe and consistent; themes change chrome, not data colours |
| 9 | Platform services in `src/server`, one framework-free `/api/v1` handler | The web app and future mobile apps use the same API; it is tested without a running server |
| 10 | Endpoints are declarations; OpenAPI is generated from them | Documentation, validation and permission checks cannot drift apart |
| 11 | Drizzle ORM | Plain TypeScript schema, readable SQL migrations, easy atomic conditional updates |
| 12 | Opaque session tokens for web; short JWT access token + opaque rotating refresh token for mobile; all stored hashed | Sessions can be revoked instantly; a database leak does not expose usable tokens |
| 13 | Same shell and screens for the real app and the theme preview, behind one context | No duplicated UI; the preview stays an honest picture of the product |
| 14 | Email goes through an outbox table and a job | Callers do not change when a real email provider is plugged in |

## Next steps

1. **Owner reviews Phase 1** (results in TESTING.md; run `npm test` and `npm run test:e2e` with the app and the worker running).
2. Decide where the repository should live — it currently exists only in the build environment.
3. Decide which official API, if any, to add for volume, difficulty, CPC and SERP data — paid APIs need approval.
4. Choose the next module from ROADMAP.md. Nothing further is built without approval.
