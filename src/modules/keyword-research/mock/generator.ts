/**
 * Deterministic mock keyword data.
 *
 * Same (seed, country) always yields the same rows; different seeds/countries differ.
 * In Stage 5 this file becomes the engine behind the Mock Provider plugin, so nothing
 * outside the provider layer may import it directly once the provider manager exists.
 */
import { COUNTRIES } from "../constants";
import type { DataSource, IdeaCategory, Intent, KeywordOverview, KeywordRow, SerpFeature, SerpResult } from "../types";

export const MOCK_SOURCE: DataSource = {
  providerId: "mock",
  providerName: "Mock Provider",
  isMock: true,
  difficultyDefinition: "Synthetic 0–100 score generated for testing. Not comparable to any real provider's difficulty metric.",
  currency: "USD",
};

/** Fixed "today" so mock dates never drift between renders or sessions. */
const REFERENCE_DATE = Date.UTC(2026, 11, 1);
const DAY = 86_400_000;

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PREFIXES = [
  "best", "top", "cheap", "free", "affordable", "buy", "online", "local", "professional", "simple", "easy",
  "advanced", "small business", "enterprise", "diy", "custom", "modern", "ai", "automated", "open source",
  "beginner", "premium", "fast", "low cost", "discount", "used", "new", "luxury", "portable", "organic",
];
const SUFFIXES = [
  "for beginners", "for small business", "near me", "online", "software", "tools", "app", "services", "agency",
  "company", "course", "tutorial", "guide", "tips", "examples", "template", "checklist", "strategy", "pricing",
  "cost", "reviews", "alternatives", "comparison", "jobs", "salary", "certification", "meaning", "definition",
  "ideas", "trends", "statistics", "case study", "pdf", "free trial", "for ecommerce", "for startups",
  "for wordpress", "for students", "for kids", "for women", "for men", "at home", "on a budget", "step by step",
  "best practices", "mistakes", "benefits", "vs", "coupon", "deals", "sale", "delivery", "rental", "repair",
  "login", "official site", "acme", "globex", "initech", "books",
];
const QUESTIONS = [
  "how to do {s}", "what is {s}", "why is {s} important", "how does {s} work", "is {s} worth it",
  "how much does {s} cost", "can you learn {s} yourself", "which {s} is best", "when to use {s}", "who needs {s}",
  "how to start {s}", "how to improve {s}", "what are {s} examples", "how long does {s} take", "is {s} dead",
  "how to choose {s}", "where to buy {s}", "what is the best {s}", "how to measure {s}", "why does {s} fail",
  "are {s} safe", "does {s} really work", "how to learn {s} fast", "what does {s} mean", "how to get {s} free",
  "should i use {s}", "how often should you do {s}", "what {s} do experts use",
];
const AUTOCOMPLETE = [
  "agency", "analytics", "basics", "blog", "calculator", "careers", "dashboard", "expert", "framework", "glossary",
  "hacks", "insights", "journal", "kit", "lab", "manager", "newsletter", "optimizer", "plan", "quiz", "report",
  "specialist", "training", "updates", "video", "workshop", "youtube", "zone",
];
const BRAND_TERMS = new Set(["acme", "globex", "initech"]);
const TRANSACTIONAL = new Set(["buy", "cheap", "affordable", "discount", "pricing", "cost", "coupon", "deals", "sale", "delivery", "rental", "free trial", "near me", "low cost", "used", "repair"]);
const COMMERCIAL = new Set(["best", "top", "reviews", "alternatives", "comparison", "vs", "software", "tools", "app", "services", "agency", "company", "premium", "luxury"]);
const NAVIGATIONAL = new Set(["login", "official site", "acme", "globex", "initech"]);
const FEATURES: SerpFeature[] = ["featured_snippet", "people_also_ask", "video", "images", "local_pack", "shopping", "sitelinks", "ai_overview", "top_stories"];

function niceRound(n: number) {
  if (n < 10) return 0;
  const mag = Math.pow(10, Math.floor(Math.log10(n)) - 1);
  return Math.round(n / mag) * mag;
}

function intentFor(mods: string[], isQuestion: boolean): Intent {
  if (mods.some((m) => NAVIGATIONAL.has(m))) return "navigational";
  if (mods.some((m) => TRANSACTIONAL.has(m))) return "transactional";
  if (mods.some((m) => COMMERCIAL.has(m))) return "commercial";
  if (isQuestion) return "informational";
  return "informational";
}

interface Candidate {
  keyword: string;
  mods: string[];
  kind: "seed" | "prefix" | "suffix" | "combo" | "question" | "autocomplete" | "related" | "variant";
  parent: string;
}

function buildCandidates(seed: string): Candidate[] {
  const out: Candidate[] = [];
  const words = seed.split(" ");
  const head = words[words.length - 1];
  out.push({ keyword: seed, mods: [], kind: "seed", parent: seed });
  out.push({ keyword: seed.endsWith("s") ? seed.slice(0, -1) : `${seed}s`, mods: [], kind: "variant", parent: seed });
  if (words.length > 1) out.push({ keyword: [...words].reverse().join(" "), mods: [], kind: "variant", parent: seed });
  for (const p of PREFIXES) out.push({ keyword: `${p} ${seed}`, mods: [p], kind: "prefix", parent: seed });
  for (const s of SUFFIXES) out.push({ keyword: `${seed} ${s}`, mods: [s], kind: "suffix", parent: seed });
  for (const q of QUESTIONS) {
    out.push({ keyword: q.replace("{s}", seed), mods: [q.split(" {s}")[0].split(" ")[0]], kind: "question", parent: seed });
  }
  for (const a of AUTOCOMPLETE) out.push({ keyword: `${seed} ${a}`, mods: [a], kind: "autocomplete", parent: seed });
  for (const p of PREFIXES) {
    for (const s of SUFFIXES) {
      if (hash(`${seed}|${p}|${s}`) % 5 > 2) continue;
      out.push({ keyword: `${p} ${seed} ${s}`, mods: [p, s], kind: "combo", parent: hash(p + s) % 2 ? `${seed} ${s}` : `${p} ${seed}` });
    }
  }
  // "Related" ideas do not contain the full seed phrase.
  const POOL = ["digital", "web", "content", "business", "home", "smart", "mobile", "creative"];
  const relatedHeads = words.length > 1 ? [head, words[0]] : [POOL[hash(seed) % POOL.length], POOL[(hash(seed) + 3) % POOL.length]];
  for (const h of relatedHeads) {
    for (const s of SUFFIXES) {
      if (hash(`${seed}|rel|${h}|${s}`) % 3 !== 0) continue;
      const kw = `${h} ${s}`;
      if (kw.includes(seed)) continue;
      out.push({ keyword: kw, mods: [s], kind: "related", parent: h });
    }
  }
  return out;
}

const cache = new Map<string, KeywordRow[]>();

export function normalizeSeed(input: string) {
  return input.toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, " ").replace(/\s+/g, " ").trim();
}

export function generateKeywordIdeas(rawSeed: string, country: string): KeywordRow[] {
  const seed = normalizeSeed(rawSeed);
  if (!seed) return [];
  const key = `${seed}|${country}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const factor = COUNTRIES.find((c) => c.code === country)?.factor ?? 0.1;
  // "zzz…" style seeds simulate an empty provider response.
  if (/^(zz+|xx+|qq+)/.test(seed)) {
    cache.set(key, []);
    return [];
  }
  const seedRand = rng(hash(`seed|${seed}`));
  const baseVolume = Math.pow(10, 3.2 + seedRand() * 2) * factor;
  const baseKd = 25 + seedRand() * 50;
  const baseCpc = 0.3 + seedRand() * 6;
  const phase = seedRand() * Math.PI * 2;
  const seedWords = seed.split(" ");

  const seen = new Set<string>();
  const rows: KeywordRow[] = [];
  for (const c of buildCandidates(seed)) {
    if (seen.has(c.keyword)) continue;
    seen.add(c.keyword);
    const r = rng(hash(`${c.keyword}|${country}`));
    const wordCount = c.keyword.split(" ").length;
    const isQuestion = c.kind === "question";
    const intent = intentFor(c.mods, isQuestion);
    const depth = c.kind === "seed" ? 0 : c.kind === "variant" ? 0.4 : c.kind === "combo" ? 1.9 : 1;
    const volume = niceRound(baseVolume * Math.pow(10, -(depth * (0.5 + r() * 1.1))));
    const kdNoise = (r() - 0.5) * 36;
    const difficulty = Math.max(0, Math.min(100, Math.round(baseKd - depth * 12 + Math.log10(volume + 10) * 5 - 12 + kdNoise)));
    const intentBoost = intent === "transactional" ? 2.2 : intent === "commercial" ? 1.6 : intent === "navigational" ? 0.5 : 0.7;
    const cpcRaw = Math.round(baseCpc * intentBoost * (0.4 + r() * 1.2) * 100) / 100;
    const competition = Math.round(Math.min(1, (intent === "transactional" ? 0.55 : intent === "commercial" ? 0.4 : 0.1) + r() * 0.45) * 100) / 100;
    // ~4% of rows have no paid data — exercises "missing metric" rendering.
    const noPaid = c.kind !== "seed" && r() < 0.04;
    const slope = (r() - 0.45) * 0.9;
    const amp = 0.08 + r() * 0.3;
    const kwPhase = phase + (r() - 0.5) * 5;
    const trend = Array.from({ length: 12 }, (_, i) => {
      const season = 1 + amp * Math.sin((i / 12) * Math.PI * 2 + kwPhase);
      const growth = 1 + slope * ((i - 5.5) / 11);
      return Math.max(0, niceRound(volume * season * growth * (0.92 + r() * 0.16)));
    });
    const last3 = trend.slice(9).reduce((a, b) => a + b, 0);
    const prev3 = trend.slice(6, 9).reduce((a, b) => a + b, 0);
    const trendChange = prev3 === 0 ? 0 : Math.round(((last3 - prev3) / prev3) * 100);
    const cps = Math.round((0.35 + r() * 0.75) * 100) / 100;
    const features = FEATURES.filter((f, i) => {
      const p = f === "people_also_ask" ? 0.6 : f === "shopping" ? (intent === "transactional" ? 0.6 : 0.05) : f === "local_pack" ? (c.mods.includes("near me") ? 0.95 : 0.06) : f === "ai_overview" ? (intent === "informational" ? 0.5 : 0.15) : 0.22;
      return rng(hash(`${c.keyword}|f${i}`))() < p;
    });
    const share = factor / 3.2;
    const isNew = hash(`${c.keyword}|new`) % 17 === 0;
    const isBranded = c.mods.some((m) => BRAND_TERMS.has(m));
    const containsPhrase = c.keyword.includes(seed);
    const containsAll = seedWords.every((w) => c.keyword.split(" ").includes(w));

    const categories: IdeaCategory[] = ["all"];
    if (containsAll) categories.push("broad");
    if (containsPhrase) categories.push("phrase");
    if (c.kind === "seed" || c.kind === "variant") categories.push("exact");
    if (c.kind === "related") categories.push("related");
    if (isQuestion) categories.push("questions");
    if (wordCount >= 4) categories.push("long_tail");
    if (c.kind === "prefix" || c.kind === "suffix") categories.push("suggestions");
    if (c.kind === "autocomplete" || (c.kind === "suffix" && hash(c.keyword) % 3 === 0)) categories.push("autocomplete");
    if (isQuestion && hash(c.keyword) % 2 === 0) categories.push("people_also_ask");
    if (trendChange >= 30 && volume >= 10) categories.push("trending");
    if (isNew) categories.push("new");
    categories.push(intent);

    rows.push({
      id: hash(key + c.keyword).toString(36),
      keyword: c.keyword,
      country,
      intent,
      volume,
      globalVolume: niceRound(volume / Math.max(0.02, share * (0.7 + r() * 0.6))),
      difficulty,
      cpc: noPaid ? null : cpcRaw,
      competition: noPaid ? null : competition,
      trafficPotential: niceRound(volume * (1.1 + r() * 5)),
      clicks: niceRound(volume * cps),
      clicksPerSearch: cps,
      trend,
      trendChange,
      serpFeatures: features,
      wordCount,
      parentTopic: c.parent,
      updatedAt: new Date(REFERENCE_DATE - (isNew ? hash(c.keyword) % 20 : hash(c.keyword) % 60) * DAY).toISOString(),
      categories,
      terms: c.mods,
      isQuestion,
      isBranded,
    });
  }
  cache.set(key, rows);
  return rows;
}

const MOCK_DOMAINS = [
  "wikipedia-like.example", "bigguide.example", "expertreview.example", "howto-hub.example", "marketleader.example",
  "nichepro.example", "dailyinsights.example", "toolstack.example", "learnfast.example", "community-forum.example",
  "shopdirect.example", "trusted-news.example", "videoportal.example", "smallblog.example", "academy.example",
];

export function generateOverview(rawKeyword: string, country: string): KeywordOverview | null {
  const keyword = normalizeSeed(rawKeyword);
  const rows = generateKeywordIdeas(keyword, country);
  const row = rows[0];
  if (!row) return null;
  const r = rng(hash(`overview|${keyword}|${country}`));
  const growth = (r() - 0.35) * 0.8;
  const history = Array.from({ length: 48 }, (_, i) => {
    const d = new Date(REFERENCE_DATE);
    d.setUTCMonth(d.getUTCMonth() - (47 - i));
    const seasonal = row.trend[d.getUTCMonth() % 12] / Math.max(1, row.volume ?? 1);
    const scale = 1 - growth + (growth * i) / 47;
    return { month: d.toISOString().slice(0, 7), volume: niceRound((row.volume ?? 0) * seasonal * scale * (0.95 + r() * 0.1)) };
  });
  const raw = COUNTRIES.map((c) => ({ country: c.code, volume: generateKeywordIdeas(keyword, c.code)[0]?.volume ?? 0 }));
  const sum = raw.reduce((a, b) => a + b.volume, 0) || 1;
  const countries = raw.map((c) => ({ ...c, share: c.volume / sum })).sort((a, b) => b.volume - a.volume);
  const serp: SerpResult[] = Array.from({ length: 10 }, (_, i) => {
    const domain = MOCK_DOMAINS[(hash(`${keyword}|d${i}`) + i) % MOCK_DOMAINS.length];
    const authority = Math.max(4, Math.min(96, Math.round((row.difficulty ?? 40) + 30 - i * 3 + (r() - 0.5) * 40)));
    const referringDomains = Math.round(Math.pow(authority, 1.7) * (0.2 + r()) * 0.6);
    return {
      position: i + 1,
      domain,
      url: `https://${domain}/${keyword.replace(/\s+/g, "-")}${i % 3 === 0 ? "" : `-${["guide", "tips", "review"][i % 3]}`}`,
      title: [`${cap(keyword)}: The Complete Guide`, `What Is ${cap(keyword)}? Definition and Examples`, `10 Best ${cap(keyword)} Options Compared`, `${cap(keyword)} Explained for Beginners`, `How ${cap(keyword)} Works (With Examples)`][hash(`${keyword}|t${i}`) % 5],
      authority,
      pageAuthority: Math.max(1, Math.round(authority * (0.3 + r() * 0.5))),
      referringDomains,
      backlinks: Math.round(referringDomains * (1.5 + r() * 6)),
      traffic: niceRound(((row.trafficPotential ?? 0) * (1 + r() * 0.3)) / Math.pow(i + 1, 1.15)),
      keywords: Math.round(20 + r() * 900),
      features: i === 0 && row.serpFeatures.includes("featured_snippet") ? ["featured_snippet"] : i < 3 && r() < 0.4 ? ["sitelinks"] : [],
    };
  });
  return { row, source: MOCK_SOURCE, history, countries, serp, serpUpdatedAt: row.updatedAt };
}

function cap(s: string) {
  return s.replace(/\b\p{L}/gu, (m) => m.toUpperCase());
}
