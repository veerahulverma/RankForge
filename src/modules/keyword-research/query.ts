/**
 * Keyword query engine: filtering, multi-column sorting, pagination, category counts, grouping.
 * Pure and framework-free, so the same code runs behind the REST API (server-side processing)
 * and inside the theme prototypes.
 */
import { CATEGORY_META } from "./constants";
import type { IdeaCategory, KeywordFilters, KeywordGroup, KeywordQuery, KeywordQueryResult, KeywordRow, SortSpec, DataSource } from "./types";

function inRange(v: number | null, min?: number, max?: number) {
  if (min == null && max == null) return true;
  if (v == null) return false; // a missing metric never satisfies a numeric filter
  if (min != null && v < min) return false;
  if (max != null && v > max) return false;
  return true;
}

export function matchesFilters(row: KeywordRow, f: KeywordFilters, opts: { ignoreGroup?: boolean } = {}) {
  const kw = ` ${row.keyword} `;
  const has = (term: string) => kw.includes(` ${term.toLowerCase().trim()} `) || (term.includes(" ") && row.keyword.includes(term.toLowerCase().trim()));
  if (f.include.length) {
    const ok = f.includeMode === "all" ? f.include.every(has) : f.include.some(has);
    if (!ok) return false;
  }
  if (f.exclude.length) {
    const hit = f.excludeMode === "all" ? f.exclude.every(has) : f.exclude.some(has);
    if (hit) return false;
  }
  if (!inRange(row.volume, f.volumeMin, f.volumeMax)) return false;
  if (!inRange(row.difficulty, f.kdMin, f.kdMax)) return false;
  if (!inRange(row.cpc, f.cpcMin, f.cpcMax)) return false;
  if (!inRange(row.wordCount, f.wordsMin, f.wordsMax)) return false;
  if (f.intents.length && (row.intent == null || !f.intents.includes(row.intent))) return false;
  if (f.serpFeatures.length && !f.serpFeatures.every((s) => row.serpFeatures.includes(s))) return false;
  if (f.questionsOnly && !row.isQuestion) return false;
  if (f.branded === "branded" && !row.isBranded) return false;
  if (f.branded === "non_branded" && row.isBranded) return false;
  if (f.excludedGroups.length && row.terms.some((t) => f.excludedGroups.includes(t))) return false;
  if (!opts.ignoreGroup && f.group && !row.terms.includes(f.group)) return false;
  return true;
}

function compare(a: KeywordRow, b: KeywordRow, sort: SortSpec[]) {
  for (const s of sort) {
    const av = a[s.id];
    const bv = b[s.id];
    if (av === bv) continue;
    // Missing values always sort last, regardless of direction.
    if (av == null) return 1;
    if (bv == null) return -1;
    const cmp = typeof av === "string" ? av.localeCompare(bv as string) : (av as number) - (bv as number);
    if (cmp !== 0) return s.desc ? -cmp : cmp;
  }
  // Ties keep the provider's own order (for live suggestions, that is their relevance). Array sort is stable.
  return 0;
}

export function buildGroups(rows: KeywordRow[]): KeywordGroup[] {
  const map = new Map<string, KeywordGroup>();
  for (const r of rows) {
    for (const t of r.terms) {
      const g: KeywordGroup = map.get(t) ?? { term: t, count: 0, volume: null };
      g.count += 1;
      if (r.volume != null) g.volume = (g.volume ?? 0) + r.volume;
      map.set(t, g);
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.term.localeCompare(b.term));
}

/** Which metrics the loaded rows actually carry. Controls that need a missing metric are shown as unavailable. */
export interface FieldAvailability { volume: boolean; difficulty: boolean; cpc: boolean; serpFeatures: boolean; branded: boolean }
export const ALL_FIELDS: FieldAvailability = { volume: true, difficulty: true, cpc: true, serpFeatures: true, branded: true };
export function fieldAvailability(rows: KeywordRow[], source: DataSource): FieldAvailability {
  return {
    volume: rows.some((r) => r.volume != null),
    difficulty: rows.some((r) => r.difficulty != null),
    cpc: rows.some((r) => r.cpc != null),
    serpFeatures: rows.some((r) => r.serpFeatures.length > 0),
    // Brand detection is part of the sample generator only; a source without metrics does not provide it.
    branded: source.isMock || rows.some((r) => r.isBranded),
  };
}

export function runKeywordQuery(all: KeywordRow[], q: KeywordQuery, source: DataSource): KeywordQueryResult {
  const categoryCounts = Object.fromEntries(CATEGORY_META.map((c) => [c.id, 0])) as Record<IdeaCategory, number>;
  const inCategory: KeywordRow[] = [];
  const forGroups: KeywordRow[] = [];
  for (const row of all) {
    // Category counts and groups reflect the active filters (minus the group selection itself).
    if (!matchesFilters(row, q.filters, { ignoreGroup: true })) continue;
    for (const c of row.categories) categoryCounts[c] += 1;
    if (!row.categories.includes(q.category)) continue;
    forGroups.push(row);
    if (q.filters.group && !row.terms.includes(q.filters.group)) continue;
    inCategory.push(row);
  }
  inCategory.sort((a, b) => compare(a, b, q.sort));
  const start = (q.page - 1) * q.pageSize;
  return {
    rows: inCategory.slice(start, start + q.pageSize),
    total: inCategory.length,
    totalVolume: inCategory.reduce((s, r) => s + (r.volume ?? 0), 0),
    categoryCounts,
    groups: buildGroups(forGroups),
    source,
  };
}

/** Rows for "export all filtered" — same filter/sort path as the table, no pagination. */
export function selectAllMatching(all: KeywordRow[], q: Omit<KeywordQuery, "page" | "pageSize">) {
  return all.filter((r) => r.categories.includes(q.category) && matchesFilters(r, q.filters)).sort((a, b) => compare(a, b, q.sort));
}

export function countActiveFilters(f: KeywordFilters) {
  let n = 0;
  if (f.include.length) n++;
  if (f.exclude.length) n++;
  if (f.volumeMin != null || f.volumeMax != null) n++;
  if (f.kdMin != null || f.kdMax != null) n++;
  if (f.cpcMin != null || f.cpcMax != null) n++;
  if (f.wordsMin != null || f.wordsMax != null) n++;
  if (f.intents.length) n++;
  if (f.serpFeatures.length) n++;
  if (f.questionsOnly) n++;
  if (f.branded !== "any") n++;
  if (f.group) n++;
  if (f.excludedGroups.length) n++;
  return n;
}

/** Neutralise spreadsheet formula injection in exported cells. */
export function csvCell(value: unknown): string {
  let s = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: KeywordRow[], source: DataSource) {
  const header = ["Keyword", "Intent", "Volume", "Global volume", "Difficulty", "CPC", "Competition", "Traffic potential", "Trend change %", "Words", "Parent topic", "Updated", "Country", "Source"];
  const lines = rows.map((r) =>
    [r.keyword, r.intent, r.volume, r.globalVolume, r.difficulty, r.cpc, r.competition, r.trafficPotential, r.trendChange, r.wordCount, r.parentTopic, r.updatedAt.slice(0, 10), r.country, source.isMock ? `${source.providerName} (sample data)` : source.providerName].map(csvCell).join(","),
  );
  return [header.join(","), ...lines].join("\n");
}
