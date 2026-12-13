# Provider development

Status: **implemented in Stage 5 (2026-12-08)** for the `keyword_ideas` capability. `serp` is declared as a capability but no provider serves it. No paid API is integrated.

## What exists

| Piece | File |
|---|---|
| Plugin interface (`ProviderPlugin`, `Capability`, `ProviderContext`, `SettingField`, `ProviderError`) | `src/server/providers/types.ts` |
| Registry and database sync | `src/server/providers/registry.ts` |
| Manager: routing, accounts, retry, failover, circuit breaker, cache, request log, health | `src/server/providers/manager.ts` |
| Admin operations (settings, accounts, routing, statistics) | `src/server/providers/admin.ts` |
| Live search suggestions | `plugins/live-suggest.ts` |
| Mock provider | `plugins/mock.ts` |
| Sample providers `sim-alpha`, `sim-beta` and shared simulation controls | `plugins/simulated.ts`, `plugins/simulation.ts` |

## Writing a provider

1. Implement `ProviderPlugin`:
   - `manifest`: `id`, `name`, `version`, `description`, `capabilities`, `authMethod` (`none` or `api_key`), optional `credentialFields` (secret fields of an account), optional `settingsFields` (admin-editable settings: number, select or boolean with default and bounds), `simulated` for sample-data providers, and `defaults` (`priority`, `timeoutMs`, `cacheTtlSec`, optional `enabled`, `costPerRequest`, `countries`). Defaults are used only when the provider row is first created; afterwards the database row is the truth.
   - `source`: what clients are told about the origin of the data. Never an upstream address. `isMock: true` for sample data.
   - `keywordIdeas(input, ctx)`: return rows in the normalized schema. Metrics the source lacks are `null`, never 0.
   - `healthCheck(ctx)` (optional): a cheap call proving the provider answers. Without it a small real request is used.
2. `ctx` gives `signal` (abort on timeout — pass it to `fetch`), `settings` and `credentials` (decrypted, in server memory only; never log or return them).
3. Throw `ProviderError` with the right code (table below). Anything else is treated as `upstream_error`.
4. Call `registerProvider()` in the registry and run `npm run db:migrate`. The provider appears in Admin → Providers with one default account.

Tools ask for a capability and never name a provider.

## Error codes and what the manager does

| Code | Meaning | Manager |
|---|---|---|
| `timeout`, `upstream_error` | Transient fault | Retried on the same provider per its retry policy, then next provider; counts toward the circuit |
| `rate_limited`, `bad_response` | Throttled or unusable answer | Next provider; counts toward the circuit |
| `auth_failed` | Credentials refused | Next provider; account paused 10 minutes at once |
| `quota_exhausted` | Provider says quota or credits are used up | Next provider; account paused 5 minutes at once |
| `unsupported` | Provider cannot serve this country, language or operation | Next provider; no health penalty |
| `invalid_input` | The request itself is wrong | 422 to the caller; no other provider is tried |

## Manager behaviour

- **Candidates:** enabled providers whose plugin is active, that have the capability and cover the country (an empty country list means all).
- **Order:** by the capability's routing rule — `priority`, `round_robin`, `weighted` (random order, biased by each provider's weight), `lowest_cost`, `fastest` (running average of each account's response time), `highest_quota` (remaining account quota), `manual` (one named provider first). At most `maxAttempts` providers are tried (default 3).
- **Empty answers:** a provider that answers "nothing found" has answered. The empty result is returned and cached like any other; it is not a fault, does not open the circuit and does not trigger failover. `source.unsupportedCategories` lists idea types a provider has no data for, so the interface shows them as unavailable instead of zero.
- **Accounts:** a provider's accounts are tried in account priority order. An account is skipped when paused, expired, over its daily or monthly quota (successful requests counted), over its per-minute rate limit, or while its circuit is open. Being skipped for our own limits is not a provider fault and does not use up an attempt.
- **Circuit breaker, per account:** three faults in a row pause it for 60 seconds; after the pause one trial request is allowed; success closes the circuit, failure pauses again. Staff can resume by hand.
- **Cache:** successful answers are cached for the provider's cache time. The health check bypasses the cache.
- **Log:** every attempt is a row in `provider_requests` (status, error code, latency, cost, cached). Cost is the provider's configured cost per request, not a figure reported by an upstream API.
- Provider switching is for resilience and cost control within each provider's terms, not to get around contractual limits.

## Sample providers and simulation controls

`mock`, `sim-alpha` and `sim-beta` return generated data labelled as sample data. Their settings include latency, failure rate (0–100 %) and failure type, so routing, failover and recovery can be shown and tested. `sim-alpha` needs an API key beginning `sim_` (any other key is refused, as a real provider would). Both `sim-*` providers are disabled by default and should stay disabled in production.

## Not implemented

Asynchronous (task-based: submit, then poll or webhook) providers; scheduled health checks; idempotency keys; cost reported by the upstream; credit balance; encryption-key rotation; SERP and metrics capabilities; any paid API.

### Live search suggestions: what to know

- It calls Google's public suggestion service, the one behind the search box. It is keyless but **unofficial**: there is no contract or uptime promise, Google can throttle or change it at any time, and automated use may be against Google's terms of service. That risk is the owner's decision; the provider can be switched off with one API call and the app falls back to labelled mock data.
- It supplies phrases only. Volume, difficulty, CPC, competition and trend are null. Intent is estimated by our own wording rules and labelled as an estimate.
- Outbound traffic goes from the server to `suggestqueries.google.com` only.

## Reference notes on real APIs

See RESEARCH.md §4.2 (DataForSEO, Semrush, Ahrefs conventions). No paid API is integrated without approval.

