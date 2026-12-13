# Deployment

Status: the app can be run for development and staging. It is **not production-ready**: there is no real email delivery, no admin panel, and no production-readiness review has been done.

## Processes

| Process | Command | Notes |
|---|---|---|
| Web + API | `npm run build && npm start` | Stateless; can run several instances |
| Worker | `npm run worker` | Background jobs. Run at least one |
| Migrations | `npm run db:migrate` | Run as a release step before starting the new version. Also syncs permissions and system roles |

## Requirements

Node 20+, PostgreSQL 14+ (developed on 16), Redis 6+.

Without `REDIS_URL` the app falls back to an in-memory cache and rate limiter and runs jobs inline. That is for local development only: with more than one instance, limits and cache would not be shared.

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `REDIS_URL` | production: yes | Cache, rate limits, two-factor challenges, job queue |
| `APP_URL` | yes | Public origin. Used in email links and the CSRF check. With `https://` the session cookie is marked `Secure` |
| `SESSION_SECRET` | yes | 32+ random characters. Signs mobile access tokens |
| `STORAGE_DIR` | no | Directory for export files, default `./storage`. The web server and the worker must see the same directory (one machine, or a shared volume). Not served directly: files are downloaded through the API by their owner. |
| `ENCRYPTION_KEY` | yes | 32+ random characters. Encrypts two-factor secrets and provider account credentials. Changing it makes existing encrypted values unreadable |
| `TRUSTED_PROXY_HOPS` | no | Number of reverse proxies in front of the app, default `1`. See "Proxy" below |
| `LOG_LEVEL` | no | `debug`, `info` (default), `warn`, `error`, `silent` |

The app refuses to start in production mode with the placeholder secrets from `.env.example`. Secrets never go in the repository; `.env*` files are git-ignored except `.env.example`.

## Operational notes

- **Proxy:** the client address for rate limiting and audit is read from `X-Forwarded-For`, counting `TRUSTED_PROXY_HOPS` entries from the right. Set it to the number of reverse proxies in front of the app (default 1; with a CDN in front of a load balancer, 2). If it is too high, a client can fake its address; if it is too low, every user shares the proxy's address and its rate limit. 0 ignores the header.
- **Outbound access:** the server must be able to reach `suggestqueries.google.com` over HTTPS for live keyword ideas. If outbound traffic must use an HTTP proxy, start Node with `NODE_USE_ENV_PROXY=1` and `HTTPS_PROXY` set (Node 22.21+); without access the app serves labelled mock data instead.
- **Health:** `GET /api/v1/health` returns 200 when PostgreSQL and the cache answer, 503 otherwise.
- **Logs:** one JSON object per line on stdout / stderr, secrets redacted, each API line carries the `requestId` returned to the client.
- **Email:** messages are written to `email_outbox`. In development the worker logs the link and marks the message sent. In production nothing is delivered and messages stay `queued` (with a warning in the log) until an email provider is added, planned as a plugin. Until then, verification and password-reset emails do not reach users.
- **First administrator:** `npm run admin:create -- <email> <password> [name]`, then sign in and open `/admin`.
- **Plans and limits:** the first `db:migrate` on an empty database creates starter plans (Free, Pro, Business) and six limits. Review the prices and values in Admin → Plans & limits before opening registration; they are sample numbers.
- **Billing:** simulated. Do not sell plans until a payment gateway is added.

## Still to do before production

Email provider · payment gateway and subscription renewal · object storage for exports · backups and restore test · monitoring and alerting · load test · an independent security review (the Stage 8 review was done in-house) · table partitioning.

Log retention is a setting: Admin → Settings → `logs.retention_days` (default 90, minimum 35). The audit log is never deleted.

## Worker (required since Stage 6)

`npm run worker` must run alongside the web server whenever `REDIS_URL` is set: it builds exports, sends queued email and runs hourly housekeeping (expired sessions, tokens and export files). Without it exports stay in "Waiting". Without `REDIS_URL` (single-node development) jobs run inside the web process instead.

## Security headers

Set in `next.config.ts` for every response: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security` and a content policy limited to `frame-ancestors`, `base-uri`, `form-action` and `object-src`. Open work: a script policy with per-request nonces. Serve the site over HTTPS only; the session cookie is marked `Secure` when `APP_URL` starts with `https://`.
