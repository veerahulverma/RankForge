# Mobile app plan (Android and iOS)

Native apps are **not** built in Phase 1. This document preserves their requirements so the backend supports them from Stage 3.

## Principle

Web and mobile share one backend: the same REST API, subscriptions, permissions, usage limits and SEO data. No business rule may live only in the web front end.

## Backend requirements

Status after Stage 3: every row marked stage 3 is implemented and tested through the API (`tests/tokens.test.ts`), except cursor pagination (no feed endpoints exist yet) and reset "by code" (reset and verification use a link token; a mobile app can open the link or submit the token to the same endpoint). Mobile clients send `"client": "mobile"` at login and receive `accessToken` (15 minutes) and `refreshToken` (60 days, rotated on every use).

| Requirement | Design | Stage |
|---|---|---|
| Versioned REST API | `/api/v1/...`; breaking changes go to `/v2` | 3 |
| Centralized business logic | `src/modules/*`, framework-free | 3 |
| Token authentication | Short-lived access token + rotating refresh token; reuse of an old refresh token revokes the whole token family | 3 |
| Mobile-compatible auth flows | Email + password, 2FA challenge step, email verification and password reset by code or link; OAuth with PKCE later | 3 |
| Device management | Device registered at login (name, platform, app version, last seen); user and admin can revoke | 3–4 |
| Session management | List and revoke sessions; web cookies and mobile tokens share one session table | 3 |
| API permissions | Same RBAC and plan checks as the web | 3 |
| Standard responses | One envelope: `{ data, meta }` or `{ error: { code, message, details, requestId } }` | 3 |
| Pagination | `page` + `pageSize` for tables; cursor for feeds; totals in `meta` | 3 |
| Rate limiting | Per user, per token and per IP; `429` with `Retry-After` | 3 |
| API documentation | OpenAPI document generated from the Zod schemas | 3 |
| Push notifications (future) | `devices.push_token` column and a notification channel abstraction; no sender yet | later |
| Deep linking (future) | Stable resource URLs (`/keywords/overview?kw=…&country=…`) that map to app routes; universal / app link files added when apps exist | later |

## Client considerations (for later)

- Small payloads: field selection and compact list endpoints.
- Offline tolerance: idempotency keys on writes; ETags on reads.
- Long work (exports, bulk analysis) is a job the app can poll or be notified about. Exports work this way since Stage 6 (`POST /keywords/exports`, then poll `GET /keywords/exports/{id}`); push notification on completion is not built.
- Secure token storage in Keychain / Keystore.
- Minimum supported app version reported by the API, to force upgrades when needed.

## Screens the first app version would need

Login and 2FA, dashboard with usage, keyword search, keyword overview, keyword ideas with filters, keyword lists, export history, notifications, account and devices.

The phone layouts in the theme prototypes are the reference for these screens.

## Out of scope until approved

Building the native apps, app-store accounts, push infrastructure.
