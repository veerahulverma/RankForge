# RankForge — all-in-one SEO platform

Working name. The name and logo are set in code for now (there is no branding setting yet). An enterprise-grade SEO SaaS built one module at a time. Phase 1 covers the platform core and the Keyword Research tool.

**Current stage: 8 of 8 complete — Phase 1 is built (core, admin with plans and limits, provider architecture, Keyword Research), integration-tested and reviewed. Billing is simulated and no paid data source is connected. Waiting for the owner's review; no further module is started without approval.** See `docs/PROGRESS.md` for what works, what was left open and why.

> Keyword ideas in the real app are live search suggestions (keyless, unofficial source). No volume, difficulty, CPC or SERP data is connected and no paid API is used; where sample data appears it is labelled as mock.

## Run it

Needs Node 20+, PostgreSQL 14+ and Redis 6+ (Redis is optional in development: without `REDIS_URL` the cache and rate limiter run in memory and jobs run inline).

```bash
npm install
cp .env.example .env.local      # then set SESSION_SECRET and ENCRYPTION_KEY to long random values
npm run db:migrate              # creates tables, permissions and system roles
npm run admin:create -- you@example.com 'A-Strong-Passw0rd' "Your Name"   # optional: a super administrator
npm run dev                     # http://localhost:3000
npm run worker                  # second terminal: background jobs (exports, email, cleanup) — needed for exports
```

Email is not delivered anywhere yet. Verification and reset links are written to the worker log and the `email_outbox` table.

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build && npm start` | Production build (refuses to start with the placeholder secrets) |
| `npm run worker` | Background job worker |
| `npm run db:generate` / `npm run db:migrate` | Create a migration from schema changes / apply migrations |
| `npm run admin:create -- <email> <password> [name]` | Create or promote a super administrator |
| `npm run typecheck` / `npm run lint` | Static checks |
| `npm test` | API, security and unit tests against a real test database (`.env.test`) |
| `npm run test:e2e` | Browser tests of the real app and the admin panel (need it running on port 3100 against the dev database) |
| `npm run test:smoke` / `npm run test:responsive` | Checks of the five-theme preview at `/themes` |

## What is here

| Path | Contents |
|---|---|
| `src/app/(auth)`, `src/app/(app)` | The real application: sign-in pages and the signed-in area (Theme A) |
| `src/app/api/v1` | One route file that hands every request to the API handler in `src/server/http` |
| `src/server` | Platform services, framework-free: auth, permissions, audit, cache, jobs, billing and usage limits, settings, admin, providers, database schema, HTTP endpoints |
| `src/features` | Client code for the real app: auth forms, app provider, dashboard, settings, plan and usage, admin panel |
| `src/app/themes`, `src/app/preview` | The five-theme preview from Stage 2, kept for reference at `/themes` |
| `src/themes/registry.ts` | The five themes: token set + layout recipe |
| `src/app/globals.css` | Design tokens for every theme, light and dark |
| `src/components/ui` | Shared UI primitives (shadcn/ui conventions on Radix) |
| `src/prototype` | Shell, screens, filters and charts shared by the real app and the theme preview |
| `src/modules/keyword-research` | Normalized keyword schema, query engine, mock generator |
| `tests/`, `scripts/` | Vitest suites; migration, admin and browser-test scripts |
| `docs/` | Research, architecture, roadmap and the rest of the project docs |

## Documentation

[Research](docs/RESEARCH.md) · [Architecture](docs/ARCHITECTURE.md) · [Roadmap](docs/ROADMAP.md) · [Progress](docs/PROGRESS.md) · [Design system](docs/DESIGN-SYSTEM.md) · [Database](docs/DATABASE.md) · [API](docs/API.md) · [Plugins](docs/PLUGIN-DEVELOPMENT.md) · [Providers](docs/PROVIDER-DEVELOPMENT.md) · [Mobile plan](docs/MOBILE-APP-PLAN.md) · [Testing](docs/TESTING.md) · [Deployment](docs/DEPLOYMENT.md) · [Changelog](CHANGELOG.md)
