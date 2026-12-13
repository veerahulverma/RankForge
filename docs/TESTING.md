# Testing

## Commands

| Check | Command | Needs |
|---|---|---|
| Types | `npm run typecheck` | — |
| Lint | `npm run lint` | — |
| Build | `npm run build` | `.env.local` |
| API, security and unit tests | `npm test` | PostgreSQL database `rankforge_test` and Redis (settings in `.env.test`). The test database is dropped and rebuilt from the real migrations on every run; the runner refuses any database whose name does not end in `_test` |
| Browser end-to-end | `npm run test:e2e` | The built app on port 3100 (`npx next start -p 3100`) using the development database. Runs `scripts/app-e2e.js`, `scripts/admin-e2e.js`, `scripts/providers-e2e.js`, `scripts/keywords-e2e.js`, then `scripts/integration-e2e.js` (the last two also need the worker running: `npm run worker`; the integration test stops and restarts it). Both register several accounts; a third run within an hour meets the registration rate limit |
| Theme preview smoke | `npm run test:smoke` | Same server |
| Theme preview responsive audit | `npm run test:responsive` | Same server. `WIDTHS`, `MODES`, `THEMES`, `SHOTS=1` select the matrix |

## Results — 2026-12-12 (after Stage 8)

- `npm test`: **157 / 157** passed. Tests call the real API handler with real `Request` objects against real PostgreSQL and Redis; only the upstream suggestion service is stubbed.
- `npm run test:e2e`: **53 / 53** (`app-e2e.js`; 52 when the sign-ins fall in different 30-second windows), **52 / 52** (`admin-e2e.js`) **29 / 29** (`providers-e2e.js`) **55 / 55** (`keywords-e2e.js`) and **38 / 38** (`integration-e2e.js`) passed in Chromium, with keyword ideas fetched live through the server.
- `npm run test:smoke`: **75 / 75** passed.
- Typecheck, lint and production build: clean.

### What the 157 API tests cover

| File | Covers |
|---|---|
| `tests/auth.test.ts` | Registration, cookie flags, hashed storage of passwords and tokens, duplicate and invalid input, identical response for wrong password and unknown email, logout, email verification (single use), CSRF (cross-site, missing origin, same origin, bearer exemption), login rate limit per address and per account, suspended user (login and existing session), expired suspension, password reset (single use, ends all sessions, no email for unknown address), password change |
| `tests/tokens.test.ts` | Mobile tokens, refresh rotation, reuse detection revoking the session, two simultaneous refreshes (exactly one wins), tampered token, session list and revoke, device revoke, no access to another user's session, two-factor setup / enforce / wrong code / single-use challenge / lock after five wrong codes / disable, API keys (shown once, hashed, blocked from security endpoints, revoke) |
| `tests/platform.test.ts` | Unauthorized admin access (anonymous, ordinary user, wrong role, API key), role grants, catalog consistency, audit records and redaction, response envelope, 404 / 405, malformed JSON, no internal details in 500 responses, rate-limit headers, OpenAPI document, cache (hit, concurrent-miss de-duplication, invalidation, failures not cached) on both memory and Redis stores, rate limiter, encryption round trip and tamper detection, log redaction, background worker delivering email, job retry after failure |
| `tests/keywords.test.ts` | Live provider row mapping (unknown metrics null), intent estimate, de-duplication, country passed upstream, no upstream address in responses, cache hit on repeat, search and provider-call tracking, fallback to mock when throttled or empty, circuit breaker, 503 when nothing is enabled, server-side filter / sort / pagination, input validation, admin-only tracking views, audited provider enable / disable. The upstream service is stubbed, so these tests never use the network |
| `tests/billing.test.ts` | Starter plans and limits, default plan for new users, a search counted once and not again on repeat, refusal at the limit with nothing sent upstream, re-opening an earlier search at the limit, admin usage reset, refund when every provider fails, cached answers counted or not by the limit's setting, per-search result cap, 25 parallel consumes stopping exactly at the limit, unlimited and expired overrides, plan switch with simulated invoice and transaction, cancel then expiry back to the default plan, plan create / limits / hidden / assign / archive, a new limit defined at runtime and enforced, disabled and deleted limits, registration switch, default-plan validation, verified-email switch, plugin deactivate and reactivate with audit |
| `tests/admin.test.ts` | Every admin endpoint refused to an ordinary user (403) and to an anonymous caller (401), each staff role limited to its area, user list / search / role filter / detail without secret fields, suspend ends sessions and blocks login, reactivate, sign out everywhere, no self-changes, super administrators protected, role assignment only with `roles.manage`, custom role create / edit taking effect at once / delete blocked while assigned, built-in roles immutable, unknown permissions rejected, statistics series length |
| `tests/providers.test.ts` | Sample providers off by default and labelled; credentials stored encrypted and never returned or audited; refused key fails over; transient fault retried; maximum attempts respected; circuit opens, allows one trial, closes or re-opens; manual resume; country coverage; account daily quota, rate limit, paused and expired accounts; ordering for each strategy; routing set through the API; health check; statistics; settings validation; timeout; permissions |
| `tests/keyword-tools.test.ts` | Link encoding round trip and tolerance of invalid values; list create / rename / delete, duplicate names, server-side metric snapshot (client numbers ignored), no extra search charge, typed keywords, duplicates, search with `%` and `_`, notes, tags, removal; one user cannot read, change, export or delete another's list, saved filter or export; plan limits on lists, keywords per list and saved filters; XLSX package structure, text never a formula, empty cells for unknown values; CSV rows equal the filtered and sorted view, formula neutralised; JSON of a selection; sample data labelled; export counted and refunded on failure, no internal error text shown; expiry deletes the file; retention setting; input validation |
| `tests/keyword-engine.test.ts` | Mock determinism and labelling, missing metrics stay null, pagination, sorting with missing values last, combined filters, unknown metric never passes a filter, select all matching, CSV formula-injection protection |

| `tests/security.test.ts` | Stage 8 review fixes: two-factor lockout across challenges and single use of a code, API-key scopes, API keys and other reset links cancelled by a password reset, keys revoked by an admin sign-out, role assignment limited to the assigner's own permissions, super-admin protection on plan / limit / usage changes, client address from the trusted end of `X-Forwarded-For`, malformed path and cookie, oversized body, CSV cell with a lone carriage return, no second charge after clearing history, closing and refunding an unfinished export, reserved permissions matching the endpoints |

### What the browser tests cover

**`integration-e2e.js` (Stage 7):** access rules for every endpoint in the API document; cross-site request blocking; error shapes; security headers and cookie flags; signed-out redirects; 102 page views (17 real pages at 360, 768 and 1280 px, light and dark) checked for horizontal overflow, a single `h1`, named controls, labelled fields and the right colour mode; dark-mode contrast of heading, link and muted text; header drag-to-reorder; keyboard-only search and list creation, visible focus; an export waiting while the worker is stopped and finishing when it returns; suspension refusing a live session and appearing in the audit log; hashed passwords and session tokens; logs free of passwords, tokens, provider keys and upstream addresses.

**Stage 7 run (2026-12-09), on a newly created database:** all of the above passed, plus installation and re-installation from empty, the app without Redis, `npm audit --omit=dev` (0 vulnerabilities) and `scripts/concurrency-check.js` (12 simultaneous list creations on a 3-list plan → 3; 15 simultaneous new searches on a 10-a-day plan → 10; 9 simultaneous exports on a 5-a-day plan → 5; 6 simultaneous registrations of one address → one 201, five 409; 200 list reads, 10 at a time, on the build machine: median 24 ms, 95th percentile 42 ms).

**`keywords-e2e.js` (Stage 6):** navigation; a link with filters and sort opens that view; table changes update the link; Copy link; invalid link values ignored; save, apply and duplicate-name refusal of a saved filter; add a selection and a single row to a list; typed keywords, note, search, removal; XLSX, CSV and JSON downloads built by the worker and their contents; Exports page, re-download, delete; usage counted; column move, keyboard and drag resize, 500-row page rendering only nearby rows, preferences surviving a reload, reset; plan limit message; another user shut out; rename and delete; four pages at 360 px without horizontal overflow; no browser errors.

**`providers-e2e.js` (Stage 5):** provider table and kinds; enabling a sample provider; adding an account key (never shown again); simulated failures causing failover visible to a searching user; circuit pause and manual resume; routing strategy change; health check; 360 px layout without horizontal overflow.

**`admin-e2e.js` (Stage 4):** ordinary user kept out of `/admin` (page, navigation, API); plan and usage on the dashboard; plan switch, simulated invoice, cancel; admin overview totals, charts and period; user search and detail; limit overrides, then the user hitting the result cap and the search limit and re-opening an earlier search; usage reset; suspend signing the user out; reactivate; role assignment; custom role create and delete; built-in role read-only; plan create with limits, offered to users at once, archive; limit create and delete; simulated transactions; plugin off and on; registration closed and reopened; audit log, provider requests and searches views; support role seeing only its tabs; no horizontal overflow at 360px on nine pages; user panel inside a 360px screen; no console errors.

**`app-e2e.js`:** 
Route protection, login and registration validation, generic credential error, session cookie flags, email verification from the outbox link, resend, real user in the account menu, no admin link, keyword pages loading from the URL with the data-source notice, profile save persisting after reload, dark mode persisting after reload, second session revoke, password change, two-factor setup and login, API key create / use / revoke, sign out, password reset by link (single use), no horizontal overflow at 360px on five signed-in pages and at 320px on three sign-in pages, mobile drawer, no console errors.

## Not tested

- The full 800-page responsive matrix of the theme preview was not repeated after Stage 3 (the shell changed in three small places; the smoke test and the 360px checks above passed).
- Only Chromium. No Firefox / Safari, no real touch devices, no landscape.
- How the live suggestion service behaves under sustained use (throttling thresholds) is unknown; only a handful of real lookups were made.
- Languages other than English are not wired to the search form yet (one Hindi lookup was checked directly against the provider).
- No load or soak tests. Rate-limit and concurrency behaviour is tested for correctness, not throughput.
- The `maintenance.cleanup` job: log retention and closing of unfinished exports are tested; session and token clean-up are not.
- Limit periods other than `day`, `month` and `request` (minute, hour, week, billing cycle, lifetime) share one code path but have no test of their own; the reset at a period boundary was not tested by moving the clock.
- Admin screens were checked at 1366px and 360px only, in light mode only.
- Email delivery (there is no real transport yet).

## Scenarios required before Phase 1 is complete

| Scenario | Status |
|---|---|
| Invalid input · suspended user · unauthorized admin access · mobile navigation · dark mode | Covered against the real backend |
| Successful search · empty results · multiple filters · large datasets · sorting with pagination · bulk selection | Covered: engine tests, API tests and `keywords-e2e.js` |
| Exporting filtered results | Covered: CSV, XLSX and JSON export jobs (`tests/keyword-tools.test.ts`, `keywords-e2e.js`) |
| Exhausted limits · expired subscription | Covered (`tests/billing.test.ts`, `admin-e2e.js`) |
| Provider timeout · quota exhaustion · automatic switching · recovery | Done (Stage 5, `tests/providers.test.ts`) |
