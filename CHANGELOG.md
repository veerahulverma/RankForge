# Changelog

## 0.8.0 — 2026-12-12 · Stage 8: final review

### Fixed — security
- **Nonsense keywords could switch the live source off for everyone.** An empty answer was treated as a provider fault; three in a row opened the circuit and the searches were refunded. "Nothing found" is now a normal, cached, charged answer.
- **Two-factor codes could be guessed without limit** by anyone who knew the password, and a code could be reused inside its 30-second window. Ten wrong codes now lock code entry for the account for 15 minutes, and a code is accepted once.
- **API-key scopes were stored but ignored.** A key now needs the endpoint's permission among its scopes, and can only be given scopes its owner holds.
- **A role manager could hand out a role with more permissions than their own.** Assigning a role now follows the same rule as writing one.
- **API keys and older reset links survived a password reset.** Both are now cancelled; an admin's "sign out everywhere" also revokes API keys.
- A non-super administrator could change a super administrator's plan, limit overrides and usage. Now refused.
- The client address was the left-most (client-supplied) `X-Forwarded-For` entry. It is now counted from the right by `TRUSTED_PROXY_HOPS`.
- Keyword-search charging depended on the search history (clearing it, or two simultaneous first searches, changed what was charged). It now uses its own atomic marker.
- An export that could not be queued, or whose job never finished, kept the user's allowance. It is now marked failed and refunded.
- Request bodies are cut off at 100 KB while being read; a malformed path or cookie answers 4xx instead of 500; a CSV cell with a lone carriage return is quoted.

### Fixed — interface and rules
- The search form offered a language, a device and Bing, none of which reached the server, and a "Multiple keywords" tab that opened only the first keyword. The real app now shows only what works.
- Volume, difficulty, CPC, SERP-feature and brand filters, and the "Trending", "Newly discovered" and "People also ask" types, emptied the table on live data. They are shown as unavailable when the data source cannot answer them.
- The "Live data" badge appeared over sample data during a fallback, and on pages with no data. It now follows the data on screen.
- Group totals showed volume 0 on live data; the overview showed a dash for volume, difficulty and CPC whatever the source returned. Both now use the data.
- Plan limits such as keyword lists read "Up to 3 per search".
- Browser confirmation pop-ups replaced by one in-place confirm button used for every destructive action.

### Added
- Log retention: the hourly cleanup deletes provider-request, sign-in, usage and finished-job rows older than `logs.retention_days` (default 90). The audit log is kept. Links inside emails older than 7 days are removed.
- `TRUSTED_PROXY_HOPS` environment variable.
- `tests/security.test.ts` (14 tests). API tests: 157.

### Changed
- Shared constants (`src/modules/platform/constants.ts`) and formatters replace copies kept separately by the server and the admin screens.
- Documentation corrected where it still described finished work as planned.

## 0.7.0 — 2026-12-09 · Stage 7: integration testing

### Fixed (found by this round of testing)
- **Capacity limits could be passed by simultaneous requests.** Twelve "create list" requests at once made ten lists on a plan that allows three, because the count and the insert were separate steps. Lists, keywords per list and saved filters now check and insert under a per-owner lock; the limit is read before the lock so waiting requests cannot exhaust the connection pool.
- **Registering one email twice at the same moment** created one account (correct) but answered 500 to the others. They now get 409 like any duplicate.
- **No security headers.** Every page and API response now carries `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security` and a content policy that forbids framing, plugins and foreign form targets; `X-Powered-By` is no longer sent.

### Added
- `scripts/integration-e2e.js` (38 checks): every endpoint in the API document refused to anonymous callers (84) and every admin endpoint refused to ordinary users (42); cross-site request blocked; error shapes without internals; security headers and cookie flags; signed-out redirects; 17 real pages × 3 widths × light and dark (102 page views) for overflow, headings, named controls, labelled fields and colour mode; dark-mode contrast; header drag-to-reorder; keyboard-only search and list creation; exports while the worker is stopped and after it returns; account suspension taking effect on a live session; hashed passwords and tokens; logs free of passwords, tokens, keys and upstream addresses.
- `scripts/concurrency-check.js`: limits and unique constraints under simultaneous requests, and read latency.
- Two API tests for the concurrency fixes (142 in total).

### Verified without code changes
- A new, empty database installs and re-installs cleanly (40 tables, 3 plans, 6 limits, 4 providers, 7 roles, 20 permissions) and all browser suites pass on it.
- The app works without Redis (in-memory cache and login throttle, exports built inline).
- `npm audit --omit=dev`: 0 known vulnerabilities.

### Still open
- The content policy does not restrict scripts yet (needs per-request nonces).
- `GET /openapi.json` wraps the document in the standard `{data, meta}` envelope; tools that expect a bare OpenAPI file need the `data` field.
- No load test beyond a short probe; no automated accessibility engine (axe) — package installation is not permitted in the build environment; no real screen-reader pass; only Chromium.

## 0.6.0 — 2026-12-09 · Stage 6: Keyword Research — lists, saved filters, shareable links, exports, table

### Added
- **Keyword lists.** Create, rename and delete lists; add keywords from Keyword ideas (selection or row menu) or by typing them; search, add notes, remove. When keywords come from a search, the server looks the numbers up itself and stores them with their source and date — numbers sent by a client are ignored. Keywords typed by hand are stored without numbers. Pages: `/keywords/lists`, `/keywords/lists/{id}`.
- **Saved filters.** Save the idea type, filters and sort under a name; apply it to any keyword; delete it.
- **Shareable links.** The idea type, filters and sort live in the URL (`type`, `sort`, `inc`, `exc`, `vmin` …). "Copy link" copies it; opening it restores the view. Invalid values in a link are ignored instead of breaking the page.
- **Exports as background jobs:** CSV, Excel (XLSX) and JSON, of the filtered view, of a selection, or of a whole list. The file is built by the worker, stored under `STORAGE_DIR`, downloaded through the API by its owner only, and deleted after `exports.retention_hours` (new system setting, default 24). Text is never written as a formula; unknown numbers are empty, never 0; every file says where the data came from and whether it is sample data. Page: `/keywords/exports`.
- **Table:** columns can be resized (drag the edge, or arrow keys on the handle; double-click resets) and reordered (Columns panel, or drag a header); page sizes up to 500, with only the rows near the viewport rendered on long pages. Columns, widths, density and page size are remembered in the browser.
- **Four limits, as rows:** `keyword.lists`, `keyword.list_keywords`, `keyword.saved_filters` (capacity) and `keyword.exports` (per day; a failed export is given back). Added once per installation with starting values for the starter plans; editable in the admin panel like every other limit.
- 16 endpoints (93 in total) under `/keywords/lists`, `/keywords/saved-filters`, `/keywords/exports`. The API framework can now return a file.
- Hourly housekeeping is scheduled by the worker (expired sessions, tokens and export files).
- `tests/keyword-tools.test.ts` (22 tests) and `scripts/keywords-e2e.js` (55 browser checks).

### Changed
- The clipboard CSV names the real data source (it used to say "mock" for every row).
- Admin → Settings can edit number settings.
- Navigation: "Keyword lists" and "Exports" are real pages.

### Fixed
- A keyword with punctuation (for example a question mark) is saved to a list exactly as the source wrote it, so its numbers are found.

### Not included
- No SERP data and no volume, difficulty or CPC: no data source for them is connected (needs owner approval of a paid API). The SERP panel says so.
- No new dependencies: installing packages was not permitted in the build environment, so the XLSX writer and the table windowing are small in-house modules. Generated XLSX files were checked with an independent reader (openpyxl) and `unzip -t`, not opened in Excel itself.
- Table preferences are per browser, not per account. Files are on local disk (one server, or a shared volume). Lists have no sharing, tags UI, or "refresh numbers". Saved filters cannot be renamed. No bulk keyword analysis.

## 0.5.0 — 2026-12-08 · Stage 5: provider architecture

### Added
- **Provider accounts with encrypted credentials.** A provider can have several accounts; each has its own credentials (AES-256-GCM at rest, write-only: the API reports only whether credentials are saved and which fields), daily and monthly quota, per-minute rate limit, expiry date and paused state. The last account of a provider cannot be deleted.
- **Routing rules** (`routing_rules`, migration `0001`): per capability, a strategy (priority, round robin, weighted, lowest cost, fastest, highest remaining quota, manual) and the maximum number of providers tried per request. Country coverage is always applied.
- **Failure handling:** error classes `auth_failed`, `quota_exhausted`, `unsupported`, `invalid_input` added to timeout / rate limit / upstream / bad response. Transient faults are retried on the same provider per its retry policy; other faults move to the next provider; `invalid_input` returns 422 and tries nobody else; `unsupported` carries no health penalty.
- **Circuit breaker per account:** three faults in a row pause the account for 60 s (refused credentials 10 min, exhausted quota 5 min, at once); after the pause one trial request decides. Staff can resume an account by hand.
- **Health and statistics:** on-demand health check that bypasses the cache; per provider, requests, success rate, average and p95 latency and cost for 24 hours and 7 days; recent failures.
- **Two sample-data providers**, `sim-alpha` (needs an API key beginning `sim_`) and `sim-beta` (three countries, cheaper, slower), both disabled by default and labelled as sample data. They exist to exercise routing, failover and recovery without a paid API. Mock and both sample providers have simulation controls: latency, failure rate, failure type.
- **Admin → Providers** rebuilt: provider table with kind, health and 24-hour success; routing section; provider panel with settings, simulation controls, accounts, health check, recent failures.
- 8 new endpoints (77 in total): provider detail, test, reset-circuit, accounts create / update / delete, routing list and set.
- `tests/providers.test.ts` (22 tests) and `scripts/providers-e2e.js` (29 browser checks).

### Changed
- `PATCH /admin/providers/{identifier}` validates settings against the fields the plugin declares.
- The live-suggestions provider's expansion and concurrency are now settings.
- Audit records for account changes say that a key was replaced or removed, never the key.

### Not included
- No real paid provider, and no SERP or metrics provider (needs owner approval). No asynchronous (task-based) providers or webhooks, no scheduled health checks, no idempotency keys, no encryption-key rotation.

## 0.4.0 — 2026-12-08 · Stage 4: admin panel, plans, usage limits, simulated billing

### Added
- **Usage-limit engine** (`src/server/billing/usage.ts`). Limits are rows (`limit_definitions`) with a period (request, minute, hour, day, week, month, billing cycle, lifetime); values come from the user's plan or a per-user override; `null` means unlimited and a limit the plan does not list is not included. The check and the increment are one SQL statement, so parallel requests cannot pass a limit. Usage is given back when every provider fails.
- **Plans and subscriptions** (`src/server/billing/plans.ts`): plans are rows that admins create, price, hide and archive; a default plan (a setting) applies to users without a subscription; users can switch plan and cancel. **Billing is simulated**: no payment is taken, a sample invoice and a transaction with gateway `simulated` are recorded.
- First-run data: three starter plans (Free, Pro, Business) and two limits (`keyword.searches` per day, `keyword.results_per_search`), created only when the tables are empty and editable afterwards.
- Keyword research now enforces both limits. Re-opening a search from the last 24 hours is not counted again. Results beyond the per-search cap are cut and the response says how many were found.
- **Admin panel** at `/admin` (Theme A), with tabs shown by permission: Overview (totals and daily charts), Users (search, filters, detail panel with suspend / ban / reactivate, sign out everywhere, roles, plan, limit overrides, usage reset), Roles (custom roles), Plans & limits, Providers & plugins, Activity (searches, provider requests, audit log, sign-in attempts, background jobs), Settings.
- **System settings** stored in the database: allow registration, default plan, require a verified email to search.
- **Plugins:** provider plugins can be activated and deactivated; a deactivated plugin's provider is skipped at once.
- User pages: "Plan & usage" tab in Settings (usage meters, plan choice, invoices), usage card on the dashboard, clear messages when a limit is reached or results are capped.
- 34 new API endpoints (69 in total); 25 new API tests (96 in total); a 52-check browser test for this stage.

### Changed
- `GET /me` adds `isStaff`. Keyword responses add `meta.available` and `meta.cap`.
- The admin entry in the navigation appears for staff only.
- User search in the admin API matches `_` and `%` literally.

### Not built in this stage
- Impersonation, creating users from the admin panel, editing a user's profile, tags or notes.
- Real payment gateways, automatic renewal, refunds, coupons, taxes, invoice PDFs. A paid plan simply ends at its period end and the user returns to the default plan.
- Installing, updating, configuring or uninstalling plugins; plugin dependencies. Only activate / deactivate exists.
- Retrying a failed job from the panel; a viewer for server logs (stdout logs are not stored in the database).

## 0.3.0 — 2026-12-08 · Live keyword ideas through the provider pipeline

Built on the owner's request ahead of the planned order (Stage 4 is still pending).

### Added
- Provider layer (`src/server/providers`): plugin interface, registry synced to the `providers` tables, manager with priority order, fallback, per-provider circuit breaker, caching and a `provider_requests` row for every attempt.
- **Live search suggestions** provider: real keyword ideas per country from Google's public suggestion service, with no API key. About 50 small requests per new seed, cached for 24 hours.
- Mock provider as a plugin; used only as a labelled fallback when the live provider fails or is disabled.
- Keyword API: `GET /keywords/ideas` (server-side filter, sort, pagination), `/keywords/ideas/dataset`, `/keywords/capabilities`, `GET` `DELETE /keywords/history`.
- Tracking: every lookup is stored in `search_history` and `keyword_searches`; admin endpoints `/admin/searches`, `/admin/provider-requests`, `/admin/providers` (list, enable / disable, priority).
- The real app's keyword pages now load from the server. Recent searches come from server history.

### Changed
- `KeywordRow.trendChange` can be null. Rows with equal sort values keep the provider's order.
- The browser never contacts a data source directly and API responses carry no upstream address.

### Not built
- **Search results (SERP).** Google does not return results to a plain server request (it answers with a "turn on JavaScript" page), and getting past that means defeating its bot checks, which this project does not do. The SERP section says results are unavailable.
- Search volume, difficulty, CPC, trends: the suggestion service does not provide them. They stay empty.

## 0.2.0 — 2026-12-07 · Stage 3: core infrastructure

Theme A "Professional Enterprise" selected as the production theme.

### Added
- PostgreSQL schema (39 tables) and first migration with Drizzle ORM; migration and admin-creation scripts.
- Authentication: registration, login, logout, email verification, password reset, password change, TOTP two-factor, web sessions (HttpOnly cookie), mobile access + rotating refresh tokens with reuse detection, devices, API keys.
- Roles and permissions: catalog of 20 permissions, 7 system roles, permission check on endpoints.
- `/api/v1` REST API (26 endpoints) with one response envelope, Zod validation, CSRF protection, rate limiting and an OpenAPI 3.1 document generated from the endpoint definitions.
- Redis cache with concurrent-miss de-duplication, rate limiter, BullMQ job queue mirrored in the database, worker process, structured logging with secret redaction, audit log.
- Real application pages in Theme A: login (with two-factor step), registration, forgot / reset password, email confirmation, dashboard, settings (profile, appearance, password, two-factor, sessions, API keys). Keyword screens are reachable from the real app as a clearly labelled mock-data preview.
- 60 automated tests (Vitest, real PostgreSQL and Redis) and a 44-check browser test.

### Changed
- `/` now opens the app (login or dashboard). The five-theme preview moved to `/themes`.
- ORM decision: Drizzle (was "Prisma or Drizzle").

### Removed
- Static export of the theme preview (`npm run preview:static`). The app now needs a server and database; the preview still runs at `/themes`.

### Not yet built
Admin panel, plans and usage limits, billing, provider manager, plugins, server-side keyword API, lists, exports. See `docs/PROGRESS.md`.

## 0.1.0 — 2026-12-07 · Stages 1–2

### Added
- Competitor and user research (`docs/RESEARCH.md`).
- Five interactive theme prototypes (A Professional Enterprise, B Data Analytics, C Modern SaaS, D Minimal & Beginner Friendly, E Premium Hybrid) behind one preview page with theme, screen, viewport and colour-mode switching.
- Prototype screens shared by all themes: dashboard, keyword search, keyword overview with charts, results table with filters and groups, login, registration, settings, admin dashboard.
- Token-based design system with light and dark values per theme and small / default / large control sizes.
- Normalized keyword schema, pure query engine (filter, multi-sort, paginate, category counts, groups, CSV with formula-injection protection) and deterministic mock generator.
- Responsive audit and functional smoke scripts.
- Project documentation set.

### Not yet built
Database, authentication, real API, admin functionality, provider manager, plugins, usage engine, billing, exports as background jobs, keyword lists. See `docs/PROGRESS.md`.
