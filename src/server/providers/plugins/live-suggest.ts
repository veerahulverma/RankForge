import { createHash } from "node:crypto";
import type { Intent, IdeaCategory, KeywordRow } from "@/modules/keyword-research/types";
import { ProviderError, type KeywordIdeasInput, type ProviderContext, type ProviderPlugin } from "../types";

/**
 * Live keyword ideas from Google's public search-suggestion service. No API key is involved.
 *
 * What it gives: the real phrases people are offered while typing, per country and language.
 * What it does not give: search volume, difficulty, CPC or trends. Those stay null.
 * Intent is our own rule-based estimate, not provider data.
 *
 * The service is unofficial and can throttle or change without notice, so calls are few,
 * slow-paced and cached, and a failure falls through to the next provider.
 */
const ENDPOINT = "https://suggestqueries.google.com/complete/search";
const QUESTIONS = ["how", "what", "why", "when", "where", "which", "who", "can", "is", "are", "does"];
const PREPOSITIONS = ["for", "with", "without", "near", "vs", "like", "to", "and", "or"];
const MODIFIERS = ["best", "top", "cheap", "buy", "free", "online"];
const LETTERS = "abcdefghijklmnopqrstuvwxyz".split("");

async function suggest(query: string, input: KeywordIdeasInput, signal: AbortSignal): Promise<string[]> {
  const url = `${ENDPOINT}?client=firefox&ie=utf8&oe=utf8&hl=${encodeURIComponent(input.language)}&gl=${encodeURIComponent(input.country.toLowerCase())}&q=${encodeURIComponent(query)}`;
  let res: Response;
  try {
    res = await fetch(url, { signal, headers: { Accept: "application/json" } });
  } catch (e) {
    throw new ProviderError(signal.aborted ? "timeout" : "upstream_error", e instanceof Error ? e.message : "request failed");
  }
  if (res.status === 429 || res.status === 403) throw new ProviderError("rate_limited", `upstream status ${res.status}`);
  if (!res.ok) throw new ProviderError("upstream_error", `upstream status ${res.status}`);
  const body: unknown = await res.json().catch(() => null);
  if (!Array.isArray(body) || !Array.isArray(body[1])) throw new ProviderError("bad_response", "unexpected response shape");
  return (body[1] as unknown[]).filter((s): s is string => typeof s === "string");
}

/** Runs tasks a few at a time so the upstream service sees a trickle, not a burst. */
async function pool<T>(items: T[], size: number, run: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) await run(items[i++]);
  }));
}

export function estimateIntent(keyword: string): Intent {
  const k = ` ${keyword} `;
  if (/ (buy|price|prices|cheap|deal|deals|discount|coupon|order|for sale|on sale|near me|shop|store|subscription|pricing|hire|book|download) /.test(k)) return "transactional";
  if (/ (best|top|review|reviews|vs|versus|compare|comparison|alternative|alternatives|affordable|rated) /.test(k)) return "commercial";
  if (/ (login|log in|sign in|signin|website|official|app|contact|customer care|customer service|phone number) /.test(k)) return "navigational";
  return "informational";
}
const QUESTION_RE = /^(how|what|why|when|where|which|who|whom|whose|can|could|is|are|does|do|did|will|should)\b/;

export function toRow(keyword: string, seed: string, country: string, now: string): KeywordRow {
  const words = keyword.split(/\s+/).filter(Boolean);
  const seedWords = seed.split(/\s+/).filter(Boolean);
  const isQuestion = QUESTION_RE.test(keyword);
  const intent = estimateIntent(keyword);
  const categories: IdeaCategory[] = ["all", "autocomplete", "suggestions", intent];
  if (keyword === seed) categories.push("exact");
  if (keyword.includes(seed)) categories.push("phrase");
  if (seedWords.every((w) => words.includes(w))) categories.push("broad");
  else categories.push("related");
  if (isQuestion) categories.push("questions");
  if (words.length >= 4) categories.push("long_tail");
  return {
    id: createHash("sha1").update(`${country}|${keyword}`).digest("hex").slice(0, 16),
    keyword,
    country,
    intent,
    volume: null,
    globalVolume: null,
    difficulty: null,
    cpc: null,
    competition: null,
    trafficPotential: null,
    clicks: null,
    clicksPerSearch: null,
    trend: [],
    trendChange: null,
    serpFeatures: [],
    wordCount: words.length,
    parentTopic: seed,
    updatedAt: now,
    categories,
    terms: words.filter((w) => !seedWords.includes(w) && w.length > 1),
    isQuestion,
    isBranded: false,
  };
}

export const liveSuggestProvider: ProviderPlugin = {
  manifest: {
    id: "live-suggest",
    name: "Live search suggestions",
    version: "1.1.0",
    description: "Real keyword ideas from public search suggestions. Ideas only: no volume, difficulty or CPC.",
    capabilities: ["keyword_ideas"],
    authMethod: "none",
    settingsFields: [
      { key: "expand", label: "Expand each seed", help: "Also ask for the seed with letters, question words and modifiers (about 50 extra small requests per new seed).", type: "boolean", default: true },
      { key: "concurrency", label: "Requests at a time", help: "How many of those requests run together. Lower is gentler on the source.", type: "number", default: 4, min: 1, max: 8 },
    ],
    defaults: { priority: 10, timeoutMs: 25_000, cacheTtlSec: 86_400 },
  },
  source: {
    providerId: "live-suggest",
    providerName: "Live search suggestions",
    isMock: false,
    difficultyDefinition: "This source does not provide keyword difficulty.",
    currency: "USD",
    unsupportedCategories: ["people_also_ask", "trending", "new"],
  },
  async keywordIdeas(input: KeywordIdeasInput, ctx: ProviderContext) {
    const { seed } = input;
    const concurrency = Math.min(8, Math.max(1, Number(ctx.settings.concurrency) || 4));
    const deep = ctx.settings.expand !== false;
    const found = new Map<string, true>();
    const add = (list: string[]) => {
      for (const s of list) {
        const k = s.toLowerCase().replace(/\s+/g, " ").trim();
        if (k && k.length <= 120) found.set(k, true);
      }
    };
    // The plain seed must succeed; expansions are best-effort.
    add(await suggest(seed, input, ctx.signal));
    if (deep) {
      const queries = [
        ...LETTERS.map((l) => `${seed} ${l}`),
        ...PREPOSITIONS.map((p) => `${seed} ${p} `),
        ...QUESTIONS.map((q) => `${q} ${seed}`),
        ...MODIFIERS.map((m) => `${m} ${seed}`),
      ];
      let failures = 0;
      await pool(queries, concurrency, async (q) => {
        if (failures >= 5 || ctx.signal.aborted) return; // being throttled: stop asking
        try {
          add(await suggest(q, input, ctx.signal));
        } catch {
          failures++;
        }
      });
    }
    const now = new Date().toISOString();
    return [...found.keys()].map((k) => toRow(k, seed, input.country, now));
  },
  /** One small request, so a health check does not cost a full expansion. */
  async healthCheck(ctx: ProviderContext) {
    await suggest("test", { seed: "test", country: "US", language: "en" }, ctx.signal);
  },
};
