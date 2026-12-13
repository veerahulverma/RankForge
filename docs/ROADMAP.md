# Roadmap

One module at a time. Nothing beyond the current stage starts without approval.

## Phase 1 — platform core + Keyword Research

| Stage | Scope | Status |
|---|---|---|
| 1 | Research and competitor analysis | Done |
| 2 | Five interactive theme prototypes | Done — Theme A selected |
| 3 | Core infrastructure: database, authentication, permissions, app layout, design system, API architecture, cache, background jobs, logging | Done |
| 4 | Admin panel: users, subscriptions and plans, usage limits, billing (simulated), plugins, providers, settings, logs, roles | Done |
| 5 | Provider architecture: interface, mock provider, two simulated providers, manager, router, strategies, circuit breaker, monitoring | Done. No paid, SERP or task-based provider |
| 6 | Keyword Research: search, overview, ideas, filters, table, groups, lists, saved filters, exports | Done. No search-results (SERP) view and no volume / difficulty / CPC: both need a data source |
| 7 | Integration and testing across modules and screen sizes | Done. Three defects found and fixed |
| 8 | Review: working app, docs, test results, known limitations | Done — **Phase 1 complete, waiting for your review**. Two independent reviews (security; rules, UI and docs); findings fixed or listed in PROGRESS.md |

## Future SEO modules (preserved; none are built in Phase 1)

The architecture must let each of these be added as a module plus provider capabilities, without changing unrelated modules.

**Keywords**
- Keyword Research *(Phase 1)*
- Keyword Overview *(Phase 1)*
- Keyword Explorer *(Phase 1)*
- Keyword Gap
- Keyword Clustering
- Keyword Lists *(Phase 1)*
- Keyword Rank Tracking

**Domains and competitors**
- Domain Overview
- Organic Research
- Traffic Analytics
- Competitor Analysis

**Links**
- Backlink Analytics
- Backlink Gap
- Backlink Monitoring

**Site health**
- Site Audit
- Technical SEO

**Content**
- Content Explorer
- Content Gap
- Content Optimization

**SERP, local and paid**
- SERP Analysis
- Local SEO
- Advertising Research
- AI Search Visibility

**Workspace**
- Project Management
- SEO Reports
- Bulk Analysis
- Public Developer API

## Suggested order after Phase 1

Based on the research (keyword research and rank tracking are the most-used features; competitor-first workflows need domain data):

1. Keyword Rank Tracking
2. Domain Overview + Organic Research (unlocks Keyword Gap)
3. Site Audit + Technical SEO
4. Backlink Analytics, Gap, Monitoring
5. Keyword Clustering, Content tools
6. AI Search Visibility
7. Reports, Bulk Analysis, Public Developer API

This order is a recommendation; the owner decides.

## Native apps

Android and iOS apps come after the web platform. Requirements are kept in [MOBILE-APP-PLAN.md](MOBILE-APP-PLAN.md). The backend is designed for them from Stage 3.
