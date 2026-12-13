/**
 * Normalized internal keyword schema.
 *
 * Every SEO tool consumes this shape regardless of which data provider produced it.
 * Rules:
 *  - A metric a provider cannot supply is `null`, never 0.
 *  - Provider-specific metrics (e.g. keyword difficulty) carry their source so the UI
 *    never presents two providers' scales as equivalent.
 */
export type Intent = "informational" | "navigational" | "commercial" | "transactional";

export type SerpFeature =
  | "featured_snippet"
  | "people_also_ask"
  | "video"
  | "images"
  | "local_pack"
  | "shopping"
  | "sitelinks"
  | "ai_overview"
  | "top_stories";

export type IdeaCategory =
  | "all"
  | "broad"
  | "phrase"
  | "exact"
  | "related"
  | "questions"
  | "long_tail"
  | "suggestions"
  | "autocomplete"
  | "people_also_ask"
  | "trending"
  | "new"
  | "commercial"
  | "transactional"
  | "informational"
  | "navigational";

export interface DataSource {
  providerId: string;
  providerName: string;
  isMock: boolean;
  /** How this provider defines keyword difficulty — shown in tooltips. */
  difficultyDefinition: string;
  currency: string;
  /** Idea types this source has no data for. They are shown as unavailable, not as zero. */
  unsupportedCategories?: IdeaCategory[];
}

export interface KeywordRow {
  id: string;
  keyword: string;
  country: string;
  intent: Intent | null;
  volume: number | null;
  globalVolume: number | null;
  difficulty: number | null;
  cpc: number | null;
  competition: number | null;
  trafficPotential: number | null;
  clicks: number | null;
  clicksPerSearch: number | null;
  /** Last 12 months of search volume, oldest first. */
  trend: number[];
  /** % change of the last 3 months vs the 3 months before them. Null when the provider has no trend data. */
  trendChange: number | null;
  serpFeatures: SerpFeature[];
  wordCount: number;
  parentTopic: string;
  updatedAt: string;
  categories: IdeaCategory[];
  /** Modifier terms (words that are not part of the seed) used for grouping. */
  terms: string[];
  isQuestion: boolean;
  isBranded: boolean;
}

export interface SerpResult {
  position: number;
  url: string;
  title: string;
  domain: string;
  authority: number;
  pageAuthority: number;
  referringDomains: number;
  backlinks: number;
  traffic: number;
  keywords: number;
  features: SerpFeature[];
}

export interface KeywordOverview {
  row: KeywordRow;
  source: DataSource;
  /** 48 months, oldest first. */
  history: { month: string; volume: number }[];
  countries: { country: string; volume: number; share: number }[];
  serp: SerpResult[];
  serpUpdatedAt: string;
}

export type TextMatchMode = "any" | "all";

export interface KeywordFilters {
  include: string[];
  includeMode: TextMatchMode;
  exclude: string[];
  excludeMode: TextMatchMode;
  volumeMin?: number;
  volumeMax?: number;
  kdMin?: number;
  kdMax?: number;
  cpcMin?: number;
  cpcMax?: number;
  wordsMin?: number;
  wordsMax?: number;
  intents: Intent[];
  serpFeatures: SerpFeature[];
  questionsOnly: boolean;
  branded: "any" | "branded" | "non_branded";
  /** Selected group term (from the groups panel). */
  group?: string;
  excludedGroups: string[];
}

export interface SortSpec {
  id: SortableColumn;
  desc: boolean;
}

export type SortableColumn =
  | "keyword"
  | "volume"
  | "globalVolume"
  | "difficulty"
  | "cpc"
  | "competition"
  | "trafficPotential"
  | "trendChange"
  | "wordCount"
  | "updatedAt";

export interface KeywordQuery {
  seed: string;
  country: string;
  category: IdeaCategory;
  filters: KeywordFilters;
  sort: SortSpec[];
  page: number;
  pageSize: number;
}

export interface KeywordGroup {
  term: string;
  count: number;
  /** Null when no keyword in the group has a volume: unknown, not zero. */
  volume: number | null;
}

export interface KeywordQueryResult {
  rows: KeywordRow[];
  total: number;
  totalVolume: number;
  categoryCounts: Record<IdeaCategory, number>;
  groups: KeywordGroup[];
  source: DataSource;
}

export const EMPTY_FILTERS: KeywordFilters = {
  include: [],
  includeMode: "any",
  exclude: [],
  excludeMode: "any",
  intents: [],
  serpFeatures: [],
  questionsOnly: false,
  branded: "any",
  excludedGroups: [],
};
