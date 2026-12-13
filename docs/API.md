# API

Status: **implemented (93 endpoints: accounts, keyword research, lists, exports, admin).** The authoritative reference is the OpenAPI 3.1 document at `GET /api/v1/openapi.json`, generated from the endpoint definitions in `src/server/http/endpoints.ts` — it cannot drift from the code.

## Conventions (all implemented unless marked)

- Base path `/api/v1`. JSON only.
- Auth: session cookie `rf_session` (web) or `Authorization: Bearer <token>` where the token is a mobile access token or an API key (`rfk_…`).
- Success: `{ "data": …, "meta": { "requestId": "…", "page": 1, "pageSize": 25, "total": 120 } }` (paging fields on lists).
- Error: `{ "error": { "code": "…", "message": "…", "details": { "field": "reason" }, "requestId": "…" } }`
- Error codes: `validation_failed` 422, `unauthenticated` 401, `forbidden` 403, `csrf_failed` 403, `account_suspended` 403, `not_found` 404, `method_not_allowed` 405, `conflict` 409, `rate_limited` 429, `limit_exceeded` 429, `provider_unavailable` 503, `internal_error` 500.
- Internal error messages and stack traces are never returned; the `requestId` (also in the `X-Request-Id` header) links a response to the server log.
- Cookie-authenticated writes must come from the app's own origin (`Origin` / `Sec-Fetch-Site` check). Bearer requests are exempt.
- Every response carries `X-RateLimit-Limit`, `-Remaining`, `-Reset`; `429` adds `Retry-After`. Defaults: 240 reads and 60 writes per minute per user (or per address when anonymous); sensitive endpoints are stricter.
- API keys act as their owner but cannot call account-security endpoints (sessions, password, two-factor, API keys). An endpoint that needs a permission (all admin endpoints) also needs that permission in the key's `scopes`; a scope is a permission key, and a key can only be given scopes its owner holds. Keys are revoked by a password reset and by an administrator's "sign out everywhere".
- Two-factor sign-in: a code is accepted once, and ten wrong codes lock code entry for that account for 15 minutes (`429`).
- The client address is read from `X-Forwarded-For` counting `TRUSTED_PROXY_HOPS` entries from the right (default 1).
- Request bodies over 100 KB are refused with `422`.
- `GET /keywords/ideas` takes `sort=field:asc,field:desc` and filter parameters (see the OpenAPI document).
- Planned, not implemented: `Idempotency-Key` on writes.

## Implemented endpoints (93)

| Area | Endpoints |
|---|---|
| System | `GET /health`, `GET /openapi.json` |
| Auth | `POST /auth/register`, `/auth/login`, `/auth/2fa/verify`, `/auth/refresh`, `/auth/logout`, `/auth/verify-email`, `/auth/resend-verification`, `/auth/forgot-password`, `/auth/reset-password` |
| Account | `GET` `PATCH /me`, `POST /me/password`, `GET /me/sessions`, `DELETE /me/sessions/{id}`, `GET /me/devices`, `DELETE /me/devices/{id}`, `POST /me/2fa/setup`, `/me/2fa/enable`, `/me/2fa/disable`, `GET` `POST /me/api-keys`, `DELETE /me/api-keys/{id}`, `GET /me/notifications` |
| Plans and usage | `GET /plans` (plans a user can choose), `GET /me/usage`, `GET` `POST /me/subscription` (switch plan; simulated billing), `POST /me/subscription/cancel` |
| Keywords | `GET /keywords/capabilities`, `GET /keywords/ideas` (`q`, `country`, `category`, `page`, `pageSize`, `sort=field:dir,…`, `include`, `exclude`, `intents`, `wordsMin`, `wordsMax`, `questionsOnly`), `GET /keywords/ideas/dataset` (whole idea set, for clients that filter locally), `GET` `DELETE /keywords/history` |
| Admin: overview | `GET /admin/stats?days=7\|30\|90` (`stats.read`) |
| Admin: users | `GET /admin/users` (`search`, `status`, `role`), `GET /admin/users/{id}` (`users.read`); `POST /admin/users/{id}/status` (`users.suspend`); `POST /admin/users/{id}/revoke-sessions` (`users.sessions.revoke`); `PUT /admin/users/{id}/roles` (`roles.manage`); `PUT /admin/users/{id}/plan` (`subscriptions.manage`); `PUT` `DELETE /admin/users/{id}/overrides/{limit}`, `POST /admin/users/{id}/usage-reset` (`limits.manage`) |
| Admin: roles | `GET /admin/roles` (`users.read`); `POST /admin/roles`, `PATCH` `DELETE /admin/roles/{key}` (`roles.manage`) |
| Admin: plans and limits | `GET /admin/plans`, `GET /admin/limits`, `GET /admin/billing/transactions` (`billing.read`); `POST /admin/plans`, `PATCH /admin/plans/{slug}`, `PUT /admin/plans/{slug}/limits` (`plans.manage`); `POST /admin/limits`, `PATCH` `DELETE /admin/limits/{key}` (`limits.manage`) |
| Keyword lists | `GET` `POST /keywords/lists`; `GET` `PATCH` `DELETE /keywords/lists/{id}` (`GET` takes `page`, `pageSize`, `search`); `POST /keywords/lists/{id}/items` (`keywords[]`, `country`, optional `seed` — with a seed the server looks up and stores the metrics, their source and date); `PATCH /keywords/lists/{id}/items/{itemId}` (`notes`, `tags`); `POST /keywords/lists/{id}/items/remove` (`ids[]`) |
| Saved filters | `GET` `POST /keywords/saved-filters` (`name`, `view` = `{category, filters, sort}`); `DELETE /keywords/saved-filters/{id}` |
| Exports | `POST /keywords/exports` (`format` csv, xlsx or json; `source` = `{type:"ideas", q, country, view, keywords?}` or `{type:"list", listId}`) answers `202` with the export, which is built in the background; `GET /keywords/exports`, `GET /keywords/exports/{id}` (poll until `status` is `ready` or `failed`); `GET /keywords/exports/{id}/download` returns the file itself, not the JSON envelope; `DELETE /keywords/exports/{id}` |
| Admin: providers and plugins | `GET /admin/providers`, `GET /admin/providers/{identifier}` (settings, accounts, health, 24 h / 7 d statistics, recent failures), `GET /admin/routing`, `GET /admin/provider-requests`, `GET /admin/plugins` (`providers.read`); `PATCH /admin/providers/{identifier}`, `POST /admin/providers/{identifier}/test`, `POST /admin/providers/{identifier}/reset-circuit`, `POST /admin/providers/{identifier}/accounts`, `PATCH` `DELETE /admin/providers/{identifier}/accounts/{accountId}`, `PUT /admin/routing/{capability}` (`providers.manage`); `PATCH /admin/plugins/{id}` (`plugins.manage`). Credentials are write-only: responses carry `hasCredentials` and the field names, never values. |
| Admin: system | `GET /admin/settings`, `PUT /admin/settings/{key}` (`settings.manage`); `GET /admin/audit-logs` (`audit.read`); `GET /admin/searches`, `GET /admin/logins` (`logs.read`); `GET /admin/jobs` (`jobs.read`) |

Keyword responses include `meta.source` (`providerId`, `providerName`, `isMock`), `meta.cached` and `meta.fetchedAt`. Metrics the source cannot supply are `null`. If every provider fails the answer is `503 provider_unavailable`.

**Limits.** A new keyword search takes one unit of `keyword.searches`. When none is left the answer is `429` with code `limit_exceeded` and `details` `{ limit, allowed, used, resetsAt }` (different from `rate_limited`, which is about request speed). `meta.cap` is the plan's rows-per-search cap and `meta.available` is how many rows were found before the cap. In limit values `null` means unlimited; a limit missing from a plan is not included in it.

**Rules the admin API enforces besides permissions:** nobody can change their own status, roles or sessions through it; only a super administrator can change a super administrator or grant that role; built-in roles cannot be edited or deleted; a custom role can only contain permissions its author holds and cannot be deleted while assigned; an archived plan cannot be assigned; the default plan must be an active plan. Every change writes an audit entry.

Login for web (`"client": "web"`, default) sets the cookie. Login for mobile (`"client": "mobile"`) returns `accessToken`, `refreshToken`, `expiresIn`. If the account has two-factor on, login returns `{ twoFactorRequired, challengeToken }` and the client calls `/auth/2fa/verify`.

Lists, saved filters and exports belong to their owner; another user's id answers `404`. Their plan limits (`keyword.lists`, `keyword.list_keywords`, `keyword.saved_filters`, `keyword.exports`) answer `429 limit_exceeded` with `details.limit`, `allowed` and `used`.

## Planned endpoints

| Area | Endpoints | Stage |
|---|---|---|
| Admin | impersonation, user creation and profile editing, job retry | not scheduled |
| Keywords | `GET /keywords/overview`, `/keywords/serp`, `POST /keywords/bulk` | not scheduled (need a metrics / search-results source) |
| Search | a `language` parameter on keyword lookups (the server always uses English today) | not scheduled |

## Adding an endpoint

Add one `endpoint({ method, path, tag, summary, auth, permission?, rateLimit?, body?, query?, handler })` entry. Validation, authentication, permission check, rate limiting, error handling and documentation follow from the declaration. Handlers call a service in `src/server/*` or `src/modules/*`; they contain no business rules.
