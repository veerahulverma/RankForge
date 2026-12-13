import type { IdeaCategory, Intent, SerpFeature } from "./types";

export const COUNTRIES = [
  { code: "US", name: "United States", flag: "🇺🇸", factor: 1, currency: "USD" },
  { code: "IN", name: "India", flag: "🇮🇳", factor: 0.62, currency: "INR" },
  { code: "GB", name: "United Kingdom", flag: "🇬🇧", factor: 0.31, currency: "GBP" },
  { code: "CA", name: "Canada", flag: "🇨🇦", factor: 0.17, currency: "CAD" },
  { code: "AU", name: "Australia", flag: "🇦🇺", factor: 0.12, currency: "AUD" },
  { code: "DE", name: "Germany", flag: "🇩🇪", factor: 0.2, currency: "EUR" },
  { code: "FR", name: "France", flag: "🇫🇷", factor: 0.16, currency: "EUR" },
  { code: "JP", name: "Japan", flag: "🇯🇵", factor: 0.22, currency: "JPY" },
  { code: "AE", name: "United Arab Emirates", flag: "🇦🇪", factor: 0.05, currency: "AED" },
  { code: "BR", name: "Brazil", flag: "🇧🇷", factor: 0.19, currency: "BRL" },
  { code: "ES", name: "Spain", flag: "🇪🇸", factor: 0.11, currency: "EUR" },
] as const;

export const SEARCH_ENGINES = [
  { id: "google", name: "Google", available: true },
  { id: "bing", name: "Bing", available: true },
  { id: "youtube", name: "YouTube", available: false },
  { id: "amazon", name: "Amazon", available: false },
] as const;

export const LANGUAGES = ["English", "Hindi", "German", "French", "Japanese", "Arabic", "Spanish", "Portuguese"] as const;

export const INTENT_META: Record<Intent, { label: string; short: string; description: string }> = {
  informational: { label: "Informational", short: "I", description: "The searcher wants to learn something." },
  navigational: { label: "Navigational", short: "N", description: "The searcher is looking for a specific site or page." },
  commercial: { label: "Commercial", short: "C", description: "The searcher is comparing options before buying." },
  transactional: { label: "Transactional", short: "T", description: "The searcher is ready to buy or take an action." },
};

export const SERP_FEATURE_META: Record<SerpFeature, { label: string; short: string }> = {
  featured_snippet: { label: "Featured snippet", short: "FS" },
  people_also_ask: { label: "People also ask", short: "PAA" },
  video: { label: "Video", short: "Vid" },
  images: { label: "Image pack", short: "Img" },
  local_pack: { label: "Local pack", short: "Loc" },
  shopping: { label: "Shopping results", short: "Shop" },
  sitelinks: { label: "Sitelinks", short: "SL" },
  ai_overview: { label: "AI overview", short: "AI" },
  top_stories: { label: "Top stories", short: "News" },
};

export const CATEGORY_META: { id: IdeaCategory; label: string; hint: string }[] = [
  { id: "all", label: "All keywords", hint: "Every idea found for this seed." },
  { id: "broad", label: "Broad match", hint: "Contains all seed words, in any order." },
  { id: "phrase", label: "Phrase match", hint: "Contains the seed phrase in the same order." },
  { id: "exact", label: "Exact match", hint: "The seed itself and its close variants." },
  { id: "related", label: "Related", hint: "Topically related terms that do not contain the seed phrase." },
  { id: "questions", label: "Questions", hint: "Ideas phrased as a question." },
  { id: "long_tail", label: "Long-tail", hint: "Four or more words." },
  { id: "suggestions", label: "Suggestions", hint: "Seed plus one modifier." },
  { id: "autocomplete", label: "Autocomplete", hint: "Search-box completions." },
  { id: "people_also_ask", label: "People also ask", hint: "Questions shown in PAA boxes." },
  { id: "trending", label: "Trending", hint: "Volume up 30%+ over the last 3 months." },
  { id: "new", label: "Newly discovered", hint: "First seen in the last 30 days." },
  { id: "commercial", label: "Commercial", hint: "Commercial-investigation intent." },
  { id: "transactional", label: "Transactional", hint: "Purchase or action intent." },
  { id: "informational", label: "Informational", hint: "Learning intent." },
  { id: "navigational", label: "Navigational", hint: "Looking for a specific site." },
];

export const METRIC_HELP = {
  volume: "Average monthly searches in the selected country over the last 12 months.",
  globalVolume: "Sum of average monthly searches across all countries the provider covers.",
  difficulty:
    "Estimate (0–100) of how hard it is to rank in the top 10. Each data provider calculates this differently, so scores from different providers are not comparable.",
  cpc: "Average price advertisers pay per click for this keyword.",
  competition: "Density of advertisers bidding on this keyword (0 = none, 1 = very high).",
  trafficPotential: "Estimated monthly organic visits the current #1 page gets from all the keywords it ranks for.",
  clicks: "Estimated monthly clicks on search results for this keyword.",
  cps: "Clicks per search: average number of results clicked per search. Below 1 means many searches end without a click.",
  parentTopic: "The broader topic you could target to also rank for this keyword.",
  intent: "The likely purpose behind the search.",
  trend: "Search volume over the last 12 months.",
  serpFeatures: "Special result types that appear on the results page for this keyword.",
  authority: "Provider-specific 0–100 estimate of a site's overall link strength.",
} as const;

/** Difficulty bands, lowest first. The badge and the filter presets both read this list. */
export const KD_BANDS = [
  { label: "Easy", min: 0, max: 29, tone: "good" as const, plain: "Easy to rank for" },
  { label: "Medium", min: 30, max: 49, tone: "warning" as const, plain: "Possible with good content" },
  { label: "Hard", min: 50, max: 69, tone: "serious" as const, plain: "Needs strong content and links" },
  { label: "Very hard", min: 70, max: 100, tone: "critical" as const, plain: "Dominated by established sites" },
];
export function difficultyBand(kd: number | null) {
  if (kd == null) return { label: "Unknown", tone: "muted" as const, plain: "No difficulty data" };
  const b = KD_BANDS.find((x) => kd <= x.max) ?? KD_BANDS[KD_BANDS.length - 1];
  return { label: b.label, tone: b.tone, plain: b.plain };
}
