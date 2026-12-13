# Research: Ahrefs, Semrush and Ubersuggest

Stage 1 deliverable. Researched December 2026.

## How far to trust this document

- **Sources were read as search-result excerpts, not full pages.** The research sandbox could not open `ahrefs.com`, `semrush.com`, `neilpatel.com`, their help centres or Reddit directly. Every claim below traces to an excerpt of the cited page; none was checked against the live page or the logged-in product.
- **Prices and plan limits conflict between sources** and change often. Treat every number as indicative and re-check the live pricing page before using it for positioning or plan design.
- Three labels are used throughout:
  - no label: found in an excerpt of the cited public source
  - **UNVERIFIED**: could not be confirmed from a public source
  - **ASSUMPTION**: our own architectural inference, not a fact about a competitor
- No Reddit thread was read. Community sentiment comes from G2, Capterra and Trustpilot summaries and from third-party blogs.

## 1. Executive summary

1. **Keyword research is the anchor feature.** It is the most-mentioned feature in G2 SEO-software reviews (33%), ahead of rank tracking (about 19%). Starting Phase 1 with it is the right call.
2. **Pricing mechanics are the main source of user anger**, more than data quality: Ahrefs' credits, Semrush's add-ons and per-seat fees, Ubersuggest's daily caps. A transparent, admin-configurable limit engine with visible reset times is a real differentiator, not just plumbing.
3. **"Keyword difficulty" is three different metrics.** Ahrefs KD is link-only; Semrush KD% is a weighted, country-calibrated composite; Ubersuggest SD is undocumented. Our normalized schema must store difficulty per provider with its definition and must never average or map them.
4. **The three products occupy clear UX positions**: Ahrefs is a dense, top-nav, table-first analyst tool; Semrush is a sidebar of toolkits with card dashboards; Ubersuggest is a simple sidebar with a handful of plain metrics. Themes A, B and D are modelled on those positions; C and E are our own.
5. **Freshness is shown, not hidden.** Ahrefs greys out KD when the SERP is 20+ days old and meters manual refreshes. We should stamp every metric with its date and source and make refresh an explicit, metered action.
6. **Large exports are background jobs** at Ahrefs, with per-report and per-month row quotas. That matches the export design in the brief.

## 2. Product-by-product findings

### 2.1 Navigation and dashboard

| | Ahrefs | Semrush | Ubersuggest |
|---|---|---|---|
| Primary navigation | Horizontal top bar; tools in an "All tools" dropdown, starred tools pin to the bar ([help](https://help.ahrefs.com/en/articles/11070550-how-to-customize-the-new-all-tools-menu)) | Left sidebar organised into "Toolkits" (SEO, Content, AI, Social, Advertising, Local, Traffic & Market) ([announcement](https://www.semrush.com/news/402397-semrush-introduces-toolkits-a-smarter-ai-powered-all-in-one-platform-for-marketers/)) | Fixed left sidebar ([third-party review](https://www.experte.com/seo/ubersuggest)); exact labels UNVERIFIED |
| Project concept | Projects with folders and starring; verified vs non-verified projects ([help](https://help.ahrefs.com/en/articles/647189-how-to-organize-projects-in-your-ahrefs-dashboard)) | Per-domain projects / folders | A project is a domain |
| Home | Project list | Home with a toolkit filter | Dashboard with competitor data; details UNVERIFIED |

**Why they look this way.** Ahrefs users live in one report for a long time, so it spends horizontal space on tables and keeps navigation to one thin bar. Semrush sells many toolkits, so it needs a sidebar that can hold dozens of entries without overwhelming, hence grouping. Ubersuggest targets non-specialists, so it shows few items and few numbers.

**Takeaway for us.** With roughly 25 planned modules, a flat menu will not scale. Use grouped, collapsible navigation (the brief already requires it) and let users pin favourites later.

### 2.2 Keyword research workflow

| | Ahrefs | Semrush | Ubersuggest |
|---|---|---|---|
| Seed input | Up to 10,000 keywords per search ([help](https://help.ahrefs.com/en/articles/1346260-how-to-bulk-search-keywords-in-keywords-explorer)) | One seed in Keyword Magic Tool; up to 100 in Keyword Overview bulk analysis ([KB](https://www.semrush.com/kb/257-keyword-overview)) | Single seed; bulk UNVERIFIED |
| Country databases | 217 or 226 locations depending on the page | 142 ([stats](https://www.semrush.com/stats/)) | Country + language selector; count UNVERIFIED |
| Database size claim | 28.7B filtered keywords ([big data](https://ahrefs.com/big-data/)) | 28.8B–29.5B depending on the page | UNVERIFIED |
| Engines | Google; free YouTube and Bing tools exist; in-app list UNVERIFIED | Google only | Google; others UNVERIFIED |

### 2.3 Metric definitions (not interchangeable)

| Metric | Ahrefs | Semrush | Ubersuggest |
|---|---|---|---|
| Difficulty | **KD**, 0–100, non-linear, based only on referring domains to the top-10 pages ([help](https://help.ahrefs.com/en/articles/72265-what-does-kd-stand-for-in-keywords-explorer)) | **KD%**, 0–100, weighted composite: median referring domains, Authority Score, volume, follow ratio, SERP features, per-country calibration ([blog](https://www.semrush.com/blog/most-accurate-keyword-difficulty/)). Six named bands ([KB](https://www.semrush.com/kb/1158-what-is-kd)). Separate per-domain **Personal KD%** | **SEO Difficulty (SD)**; formula not published |
| Volume | 12-month average | 12-month average | Shown for the five most relevant locations |
| Clicks / CPS | Clicks, and Clicks Per Search = clicks ÷ volume | Not found | Not found |
| Traffic potential | Traffic the #1 page gets from all its keywords | "Potential Traffic": an AI forecast for *your* domain | Not found |
| Parent topic | Query sending most traffic to the #1 page | Topic clustering via Keyword Strategy Builder | Not found |
| Intent | I / N / C / T plus Branded and Local attributes | I / N / C / T | No published taxonomy |
| Paid | CPC | CPC, Competitive Density 0–1 | CPC, Paid Difficulty |

**Takeaway for us.** Two metrics with the same name can mean different things (Ahrefs "Traffic Potential" is observed traffic of a page; Semrush "Potential Traffic" is a forecast for your site). The normalized schema therefore carries, per metric, the provider and its definition, and the UI shows the definition in the tooltip. This is implemented from the first prototype (`DataSource.difficultyDefinition`).

### 2.4 Keyword ideas reports

- **Ahrefs:** Matching terms (Terms match / Phrase match, Questions toggle), Related terms (Also rank for / Also talk about), Search suggestions; clustering by Parent Topic and by terms ([help](https://help.ahrefs.com/en/articles/5331899-how-to-use-the-keyword-ideas-reports-in-keywords-explorer)).
- **Semrush Keyword Magic Tool:** All / Questions; Broad, Phrase, Exact, Related; a groups sidebar built from shared words, sortable by number or volume, with an eye icon to hide a group; totals above the table recalculate as you filter ([KB](https://www.semrush.com/kb/617-keyword-magic-tool-manual)).
- **Ubersuggest:** five tabs — Suggestions, Related, Questions, Prepositions, Comparisons.

**Takeaway for us.** Our 16 idea categories are a superset. The Semrush groups panel (click to filter, eye to exclude, sort by count or volume) is the best-documented grouping pattern and is what the prototype implements.

### 2.5 Tables, filters and SERP overview

- **Ahrefs filters confirmed:** KD, Volume, Lowest DR (e.g. DR ≤ 30 in top 5), Target not ranking, Intents, Include (any word), Exclude. SERP overview columns: DR, UR, backlinks, referring domains, traffic, traffic value, keywords, top keyword.
- **Semrush filters:** Volume, KD%, Intent, CPC, Include/Exclude, Language; advanced: word count, SERP features, Competitive Density. SERP analysis columns: Page AS, referring domains, backlinks, search traffic, URL keywords.
- **Ubersuggest filters:** Volume, SEO Difficulty, CPC, include/exclude words.
- UNVERIFIED for all three: saved filter presets, any/all logic details, column reordering.

### 2.6 Lists and exports

- Ahrefs: CSV; export rows capped per report and per month, pooled across tools; large exports are produced in the background ([help](https://help.ahrefs.com/en/articles/4934988-where-is-my-exported-file)).
- Semrush: XLSX, CSV, semicolon CSV; a "first N rows" picker; export with or without groups.
- Ubersuggest: CSV respecting filters; 2,000–10,000 rows per report by plan (older snapshot).

### 2.7 Pricing and how limits are shown

Indicative only; sources conflict.

| | Entry | Mid | Top self-serve | Limit model |
|---|---|---|---|---|
| Ahrefs | Lite $129 (Starter $29 also listed) | Standard $249 | Advanced $449 | Credits on low tiers (one per report open / filter change; pagination and sorting free); rows per report; export rows per month; extra seats $40–$80 |
| Semrush | Pro $139.95 | Guru $249.95 | Business $499.95 | Requests per day (3,000 / 5,000 / 10,000); results per report (10k / 30k / 50k); one seat included, extras $45–$100; add-on toolkits |
| Ubersuggest | Individual $29 | Business $49 | Enterprise $99 | Searches per day (150 / 300 / 900); lifetime plans ($290–$990) |

### 2.8 Data freshness

- Ahrefs refreshes SERPs by popularity (from several times a day to every 1–2 months), updates volume at least monthly, greys KD when the SERP is 20+ days old, and meters manual SERP refreshes.
- Semrush meters "keyword metric updates" per plan (250 / 1,000 / 5,000 per month).
- Ubersuggest: nothing public found (UNVERIFIED).

### 2.9 AI search visibility (future module)

All three now sell it: Ahrefs Brand Radar (from $199/month per AI platform), Semrush AI Visibility Toolkit ($99/month, bundled in Semrush One), Ubersuggest AI Search Visibility (launched September 2025). It is on our roadmap; nothing is built in Phase 1.

## 3. What users need and complain about

### 3.1 Usage

- G2 review mentions (Jan 2025–Jan 2026): keyword research 33%, rank tracking about 19% ([G2](https://learn.g2.com/seo-software-features)). These are mention shares, not usage telemetry.
- No authoritative survey ranks features per persona. The working order "keyword research > rank tracking > site audit > backlinks / competitor analysis" is an inference.

### 3.2 Recurring complaints

| Product | Complaint | Source |
|---|---|---|
| Ahrefs | Credit system is confusing and runs out with moderate use; high price; weak support | [G2 summary](https://learn.g2.com/is-ahrefs-worth-it) |
| Ahrefs | Features moved to higher tiers or add-ons | [AirOps round-up](https://www.airops.com/blog/ahrefs-reviews) |
| Semrush | Many features are paid add-ons (top "cons" tag, about 540 reviews); confusing pricing | [G2](https://www.g2.com/products/semrush/reviews) |
| Semrush | Cancelling the base plan did not stop add-on billing; cancel flow hard to find | [Trustpilot](https://ca.trustpilot.com/review/semrush.com), [Capterra](https://www.capterra.com/p/151962/SEMrush/reviews?page=2) |
| Semrush | Per-seat pricing | third-party pricing guides |
| Ubersuggest | Volume, difficulty and backlink data less reliable and less current than rivals | [G2](https://www.g2.com/products/Ubersuggest/reviews), [Capterra](https://www.capterra.com/p/229169/Ubersuggest/reviews/) |
| Ubersuggest | No API, messy exports, no white label | [G2](https://www.g2.com/products/Ubersuggest/reviews) |

"Semrush is cluttered and slow" is commonly said but we found no source for it this round: UNVERIFIED.

### 3.3 Wished-for features (inferred from complaints)

Predictable flat pricing; included seats; AI visibility bundled; API access on cheaper plans; clean exports; one-click cancellation; built-in SERP-based clustering.

### 3.4 How practitioners pick keywords

Metrics used consistently in vendor and practitioner guides: volume, difficulty, intent, traffic potential / parent topic, CPC, SERP features, authority of ranking sites.

Documented filter recipes:

- Phrase-match ideas with KD < 10 ([Ahrefs](https://ahrefs.com/blog/low-competition-keywords))
- "Lowest DR": a site with DR ≤ 30 ranking in the top 5 or 10 ([Ahrefs Academy](https://ahrefs.com/academy/how-to-use-ahrefs/keywords-explorer/matching-terms))
- Informational intent through include-any modifiers (how, what, guide)
- KD < 30 with volume > 100, word count ≥ 3, questions toggle: standard, but not sourced this round (UNVERIFIED)

Practitioners stress that difficulty is a guideline and candidates need a manual SERP check.

### 3.5 Typical workflows

- **Discovery:** seeds from customer language → expand → filter by volume / difficulty / intent → SERP check on the shortlist → cluster → save to a list → brief per cluster.
- **Competitor-first:** competitor domain → top pages / organic keywords → difficulty filter → gap against own site → list. (Needs Domain Overview and Keyword Gap, which are future modules.)

## 4. How these platforms handle data

### 4.1 Publicly documented

- **Ahrefs:** OCaml for data processing; in-house storage; adopted ClickHouse and maintains a fork; MySQL and Elasticsearch also in the stack ([Ahrefs](https://ahrefs.com/big-data/), [ClickHouse](https://clickhouse.com/blog/how-clickhouse-powers-ahrefs-the-worlds-most-active-web-crawler)).
- **Semrush:** ClickHouse used widely for analytics, PostgreSQL for transactional work; GKE and Cloud Spanner named in a Google Cloud case study.
- **DataForSEO Labs:** keyword data refreshed monthly; SERPs every 30–90 days by popularity.
- **Mangools:** rolling 24-hour quotas; duplicate API requests within 24 hours are not counted, which implies a 24-hour cache.

### 4.2 Provider API conventions (for future provider plugins)

| | DataForSEO v3 | Semrush API | Ahrefs API v3 |
|---|---|---|---|
| Auth | HTTP Basic | `key` query parameter (v3); `Authorization` header or OAuth2 (v4) | Bearer token |
| Modes | Task queue (post → ready → get), Priority, Live | Synchronous | Synchronous |
| Cost model | USD per task; Live costs more than queued | API units per line or per request; partial result if units run short | Units = max(50, per-row cost × rows) |
| Rate limit | 2,000 requests/min general | 10 requests/sec | 60 requests/min |
| Cost reporting | `cost` in the response body | units balance endpoint | response headers |

Consequences for our provider interface: it must support synchronous and task-based asynchronous providers, estimate cost before a call, read actual cost after it, keep a rate limiter per provider account, and handle partial results.

### 4.3 Not publicly documented

Internal report and export queue designs, cache TTLs, internal credit metering, Semrush's keyword-store engine, and Ahrefs' SERP refresh scheduling beyond "by popularity".

### 4.4 Our architectural assumptions

All ASSUMPTION, labelled as such in `ARCHITECTURE.md`:

1. Keyword and SERP facts belong in a columnar store when volumes demand it; accounts, lists and billing belong in PostgreSQL. Phase 1 uses PostgreSQL only, behind a repository interface.
2. Metrics refresh on a schedule; SERPs refresh by popularity plus a metered user-triggered refresh served by a queue.
3. Every metric carries a timestamp and source, shown in the UI.
4. Large exports are queue jobs writing to object storage, with quotas enforced at enqueue time.
5. Usage is decremented in a fast counter store and reconciled into the database.
6. Identical queries are cached and, by default, not re-billed (configurable per the brief).

## 5. Feature comparison and our plan

| Capability | Ahrefs | Semrush | Ubersuggest | Phase 1 plan |
|---|---|---|---|---|
| Idea match types | Terms / Phrase / Questions / Related / Suggestions | Broad / Phrase / Exact / Related / Questions | 5 tabs | 16 categories with live counts |
| Groups sidebar | Parent topic, terms | Shared words, hide group | No (UNVERIFIED) | Terms now; parent topic, intent, modifiers in Stage 6 |
| Include / exclude any-all | Any word confirmed | UNVERIFIED | Basic | Any / all for both |
| Saved filter presets | UNVERIFIED | UNVERIFIED | UNVERIFIED | Stage 6 |
| Multi-column sort | UNVERIFIED | UNVERIFIED | UNVERIFIED | Yes (Shift+click) |
| Difficulty source label | Own metric | Own metric | Own metric | Per-provider definition on every score |
| Missing metrics | n/a | "n/a" | Greyed | Shown as "—", never 0; excluded by numeric filters |
| Freshness | Grey KD, metered refresh | Metered refresh | UNVERIFIED | Date on every row; metered refresh in Stage 6 |
| Exports | CSV, background | XLSX / CSV | CSV | CSV / XLSX / JSON / clipboard, background jobs, injection-safe |
| Limits shown to user | Limits & usage page | Subscription info page | Account & billing | Dashboard meters + usage page with reset times |

## 6. Proposed improvements over the incumbents

1. **Transparent limits.** One usage page with total, used, remaining and exact reset time for every limit; no hidden credit maths. Pagination, sorting and cached repeats do not consume a search (admin-configurable).
2. **Honest metrics.** Provider name and definition on every difficulty score; "—" for unavailable data; a visible mock-data badge while no real provider is connected.
3. **Two depths in one product.** Plain-language verdicts and one-tap presets for beginners; dense tables, multi-sort and full filters for analysts.
4. **A real phone experience.** Card rows, bottom-sheet filters and bottom navigation instead of a shrunken desktop table.
5. **Clean exports.** Column selection and order, formula-injection protection, background processing with history.
6. **No lock-in to one data vendor.** Provider plugins with routing and fallback keep cost and coverage under our control.

## 7. Implementation recommendations

- Build keyword research first, then rank tracking and site audit (see `ROADMAP.md`).
- Keep the query engine pure and server-side (already done in `src/modules/keyword-research/query.ts`) so the web app, the REST API and future mobile apps share one implementation.
- Design the provider interface around the three API styles in 4.2 before writing the first real plugin.
- Model limits as data (definitions, plan values, per-user overrides) from the first migration.
- Re-verify section 2.7 against live pricing pages before plan design in Stage 4.

## 8. Open items to verify by hand

1. Live pricing and limits for all three vendors.
2. Ahrefs: in-app search-engine list and the full filter list.
3. Semrush: include/exclude logic and whether Keyword Magic Tool has an "Updated" column.
4. Ubersuggest: current sidebar labels, country count, list limits, update policy.
5. Hands-on review of loading, empty and error states in each product (not observable from public pages).
