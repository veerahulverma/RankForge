import { z } from "zod";
import { CATEGORY_META } from "./constants";
import { EMPTY_FILTERS, type IdeaCategory, type KeywordFilters, type SortSpec, type SortableColumn } from "./types";

/**
 * A "view" of the ideas table: idea type, filters and sort. The same shape is used for saved filters,
 * shareable links and exports, so a link, a saved filter and an export of the same view always agree.
 */
export interface IdeasView {
  category: IdeaCategory;
  filters: KeywordFilters;
  sort: SortSpec[];
}
export const DEFAULT_SORT: SortSpec[] = [{ id: "volume", desc: true }];
export const DEFAULT_VIEW: IdeasView = { category: "all", filters: EMPTY_FILTERS, sort: DEFAULT_SORT };

const SORTABLE = ["keyword", "volume", "globalVolume", "difficulty", "cpc", "competition", "trafficPotential", "trendChange", "wordCount", "updatedAt"] as const satisfies readonly SortableColumn[];
const INTENTS = ["informational", "navigational", "commercial", "transactional"] as const;
const SERP = ["featured_snippet", "people_also_ask", "video", "images", "local_pack", "shopping", "sitelinks", "ai_overview", "top_stories"] as const;
const CATEGORIES = CATEGORY_META.map((c) => c.id) as [IdeaCategory, ...IdeaCategory[]];

const term = z.string().trim().toLowerCase().min(1).max(80);
const terms = z.array(term).max(50);
const num = z.number().finite().min(0).max(1_000_000_000).optional();
const mode = z.enum(["any", "all"]);

export const filtersSchema = z.object({
  include: terms.default([]), includeMode: mode.default("any"),
  exclude: terms.default([]), excludeMode: mode.default("any"),
  volumeMin: num, volumeMax: num, kdMin: num, kdMax: num, cpcMin: num, cpcMax: num, wordsMin: num, wordsMax: num,
  intents: z.array(z.enum(INTENTS)).max(4).default([]),
  serpFeatures: z.array(z.enum(SERP)).max(9).default([]),
  questionsOnly: z.boolean().default(false),
  branded: z.enum(["any", "branded", "non_branded"]).default("any"),
  group: term.optional(),
  excludedGroups: terms.default([]),
});
export const viewSchema = z.object({
  category: z.enum(CATEGORIES).default("all"),
  filters: filtersSchema.default(EMPTY_FILTERS),
  sort: z.array(z.object({ id: z.enum(SORTABLE), desc: z.boolean() })).max(5).default(DEFAULT_SORT),
});

/* ── Shareable links ── */
const NUMS: [keyof KeywordFilters, string][] = [["volumeMin", "vmin"], ["volumeMax", "vmax"], ["kdMin", "kdmin"], ["kdMax", "kdmax"], ["cpcMin", "cpcmin"], ["cpcMax", "cpcmax"], ["wordsMin", "wmin"], ["wordsMax", "wmax"]];
const LISTS: [keyof KeywordFilters, string][] = [["include", "inc"], ["exclude", "exc"], ["intents", "intent"], ["serpFeatures", "serp"], ["excludedGroups", "xgroup"]];
/** Every query parameter a view can use. Anything else in the URL (q, country) is left alone. */
export const VIEW_PARAMS = ["type", "sort", "incmode", "excmode", "questions", "branded", "group", ...NUMS.map((n) => n[1]), ...LISTS.map((l) => l[1])];

/** Writes a view into query parameters. Defaults are left out, so a plain view adds nothing to the URL. */
export function encodeView(view: IdeasView, into = new URLSearchParams()): URLSearchParams {
  for (const k of VIEW_PARAMS) into.delete(k);
  const f = view.filters;
  if (view.category !== "all") into.set("type", view.category);
  const sort = view.sort.map((s) => `${s.id}:${s.desc ? "desc" : "asc"}`).join(",");
  if (sort !== "volume:desc") into.set("sort", sort);
  for (const [key, param] of LISTS) {
    const v = f[key] as string[];
    // Terms are joined with "|" because a keyword phrase may contain a comma.
    if (v.length) into.set(param, v.join("|"));
  }
  for (const [key, param] of NUMS) if (f[key] != null) into.set(param, String(f[key]));
  if (f.includeMode !== "any") into.set("incmode", f.includeMode);
  if (f.excludeMode !== "any") into.set("excmode", f.excludeMode);
  if (f.questionsOnly) into.set("questions", "1");
  if (f.branded !== "any") into.set("branded", f.branded);
  if (f.group) into.set("group", f.group);
  return into;
}

/** Reads a view from query parameters. Anything invalid is ignored rather than failing the page. */
export function decodeView(params: URLSearchParams): IdeasView {
  const raw: Record<string, unknown> = {};
  for (const [key, param] of LISTS) if (params.get(param)) raw[key] = params.get(param)!.split("|").filter(Boolean);
  for (const [key, param] of NUMS) {
    const v = params.get(param);
    if (v !== null && v.trim() !== "" && Number.isFinite(Number(v))) raw[key] = Number(v);
  }
  if (params.get("incmode")) raw.includeMode = params.get("incmode");
  if (params.get("excmode")) raw.excludeMode = params.get("excmode");
  if (params.get("questions") === "1") raw.questionsOnly = true;
  if (params.get("branded")) raw.branded = params.get("branded");
  if (params.get("group")) raw.group = params.get("group");
  // Each part is validated on its own so one bad value does not discard the rest.
  const filters: Record<string, unknown> = { ...EMPTY_FILTERS };
  for (const [k, v] of Object.entries(raw)) {
    const field = filtersSchema.shape[k as keyof typeof filtersSchema.shape].safeParse(v);
    if (field.success) filters[k] = field.data;
  }
  const category = viewSchema.shape.category.safeParse(params.get("type") ?? "all");
  const sortRaw = (params.get("sort") ?? "").split(",").filter(Boolean).map((p) => ({ id: p.split(":")[0], desc: p.split(":")[1] !== "asc" }));
  const sort = viewSchema.shape.sort.safeParse(sortRaw.length ? sortRaw : undefined);
  return { category: category.success ? category.data : "all", filters: filters as unknown as KeywordFilters, sort: sort.success && sort.data.length ? sort.data : DEFAULT_SORT };
}

export function isDefaultView(view: IdeasView) {
  return encodeView(view).toString() === "";
}
