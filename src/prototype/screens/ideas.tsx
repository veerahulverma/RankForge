"use client";
import * as React from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Columns3, Copy, Download, EyeOff, Layers, ListPlus, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Rows3, SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox, NativeSelect } from "@/components/ui/form";
import { Card, Skeleton } from "@/components/ui/display";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, Hint, Popover, PopoverContent, PopoverTrigger, Sheet, SheetContent, Tabs, TabsList, TabsTrigger } from "@/components/ui/overlays";
import { CATEGORY_META, COUNTRIES, METRIC_HELP } from "@/modules/keyword-research/constants";
import { generateKeywordIdeas, MOCK_SOURCE, normalizeSeed } from "@/modules/keyword-research/mock/generator";
import { fieldAvailability, runKeywordQuery, selectAllMatching, toCsv } from "@/modules/keyword-research/query";
import { DEFAULT_SORT, type IdeasView } from "@/modules/keyword-research/view";
import { EMPTY_FILTERS, type DataSource, type IdeaCategory, type KeywordFilters, type KeywordGroup, type KeywordRow, type SortSpec, type SortableColumn } from "@/modules/keyword-research/types";
import { cn, fmtCompact, fmtCurrency, fmtDate, fmtNumber, MISSING } from "@/lib/utils";
import { CountrySelect, DifficultyBadge, EmptyState, IntentBadge, PageHeader, SerpFeatures, Sparkline, TrendDelta } from "../bits";
import { useProto, useSimulatedLoading } from "../context";
import { ActiveChips, FieldsProvider, FilterControls, UNAVAILABLE } from "../filters";
import { SerpTable } from "./overview";

interface Col {
  id: string;
  label: string;
  help?: string;
  sort?: SortableColumn;
  align?: "right";
  cell: (r: KeywordRow) => React.ReactNode;
}
const COLS: Col[] = [
  { id: "intent", label: "Intent", help: METRIC_HELP.intent, cell: (r) => <IntentBadge intent={r.intent} /> },
  { id: "volume", label: "Volume", help: METRIC_HELP.volume, sort: "volume", align: "right", cell: (r) => fmtNumber(r.volume) },
  { id: "globalVolume", label: "Global vol.", help: METRIC_HELP.globalVolume, sort: "globalVolume", align: "right", cell: (r) => fmtCompact(r.globalVolume) },
  { id: "difficulty", label: "KD", help: METRIC_HELP.difficulty, sort: "difficulty", align: "right", cell: (r) => <DifficultyBadge value={r.difficulty} /> },
  { id: "cpc", label: "CPC", help: METRIC_HELP.cpc, sort: "cpc", align: "right", cell: (r) => fmtCurrency(r.cpc) },
  { id: "competition", label: "Comp.", help: METRIC_HELP.competition, sort: "competition", align: "right", cell: (r) => (r.competition == null ? MISSING : r.competition.toFixed(2)) },
  { id: "trafficPotential", label: "Traffic pot.", help: METRIC_HELP.trafficPotential, sort: "trafficPotential", align: "right", cell: (r) => fmtCompact(r.trafficPotential) },
  { id: "trend", label: "Trend", help: METRIC_HELP.trend, sort: "trendChange", cell: (r) => <span className="inline-flex items-center gap-2"><Sparkline data={r.trend} /><TrendDelta value={r.trendChange} /></span> },
  { id: "serpFeatures", label: "SERP features", help: METRIC_HELP.serpFeatures, cell: (r) => <SerpFeatures features={r.serpFeatures} /> },
  { id: "wordCount", label: "Words", sort: "wordCount", align: "right", cell: (r) => r.wordCount },
  { id: "parentTopic", label: "Parent topic", help: METRIC_HELP.parentTopic, cell: (r) => <span className="block max-w-44 truncate">{r.parentTopic}</span> },
  { id: "updatedAt", label: "Updated", sort: "updatedAt", cell: (r) => <span className="whitespace-nowrap text-muted-foreground">{fmtDate(r.updatedAt)}</span> },
];

const COL_IDS = COLS.map((c) => c.id);
const PAGE_SIZES = [10, 25, 50, 100, 250, 500];
/** Above this many rows on a page, only the rows near the viewport are rendered. */
const VIRTUAL_FROM = 60;
const MIN_COL = 64;
const MAX_COL = 640;
const PREFS_KEY = "rf_kw_table_v1";
interface TablePrefs { order: string[]; visible: string[]; widths: Record<string, number>; density: "compact" | "comfortable"; pageSize: number }

export type ExportFormat = "csv" | "xlsx" | "json";
/** What the real app plugs into the table. Without it (theme preview) these actions are shown as unavailable. */
export interface IdeasLive {
  initialView?: IdeasView;
  onViewChange?: (view: IdeasView) => void;
  /** Saved filters and link sharing, rendered next to the filter controls. */
  toolbar?: (ctx: { view: IdeasView; applyView: (v: IdeasView) => void }) => React.ReactNode;
  addToList: (keywords: string[]) => void;
  /** Starts a server-side export of the view; `keywords` narrows it to a selection. */
  exportFile: (format: ExportFormat, view: IdeasView, keywords?: string[]) => void;
  exportsHref: string;
}
const FORMAT_LABEL: Record<ExportFormat, string> = { csv: "CSV", xlsx: "Excel (XLSX)", json: "JSON" };

function useToast() {
  const [msg, setMsg] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 2600);
    return () => clearTimeout(t);
  }, [msg]);
  const node = msg ? (
    <div role="status" className="fixed bottom-20 left-1/2 z-[70] -translate-x-1/2 rounded-md bg-foreground px-3.5 py-2 text-sm text-background shadow-lg md:bottom-6">{msg}</div>
  ) : null;
  return [node, setMsg] as const;
}

function GroupsList({ groups, filters, patch, onPick }: { groups: KeywordGroup[]; filters: KeywordFilters; patch: (p: Partial<KeywordFilters>) => void; onPick?: () => void }) {
  const [by, setBy] = React.useState<"count" | "volume">("count");
  const hasVolume = groups.some((g) => g.volume != null);
  const sorted = React.useMemo(() => [...groups].sort((a, b) => (by === "count" || !hasVolume ? b.count - a.count : (b.volume ?? -1) - (a.volume ?? -1))), [groups, by, hasVolume]);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Groups by term</span>
        <NativeSelect aria-label="Sort groups" size="sm" className="w-28" value={hasVolume ? by : "count"} onChange={(e) => setBy(e.target.value as "count" | "volume")}>
          <option value="count">By count</option>
          <option value="volume" disabled={!hasVolume}>{hasVolume ? "By volume" : "By volume (no data)"}</option>
        </NativeSelect>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2 scrollbar-thin">
        <li>
          <button type="button" onClick={() => { patch({ group: undefined }); onPick?.(); }} className={cn("flex min-h-9 w-full items-center justify-between rounded-md px-2 text-sm", !filters.group ? "bg-accent font-semibold text-accent-foreground" : "hover:bg-muted")}>
            All keywords
          </button>
        </li>
        {sorted.map((g) => (
          <li key={g.term} className="group flex items-center">
            <button type="button" onClick={() => { patch({ group: filters.group === g.term ? undefined : g.term }); onPick?.(); }} className={cn("flex min-h-9 min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-2 text-left text-sm", filters.group === g.term ? "bg-accent font-semibold text-accent-foreground" : "hover:bg-muted")}>
              <span className="truncate">{g.term}</span>
              <span className="tabular text-xs text-muted-foreground">{by === "count" || !hasVolume ? g.count : g.volume == null ? MISSING : fmtCompact(g.volume)}</span>
            </button>
            <button type="button" aria-label={`Hide group ${g.term}`} title="Exclude this group from results" onClick={() => patch({ excludedGroups: [...filters.excludedGroups, g.term], group: filters.group === g.term ? undefined : filters.group })} className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
              <EyeOff className="size-3.5" />
            </button>
          </li>
        ))}
        {!sorted.length && <li className="px-2 py-4 text-sm text-muted-foreground">No groups for this view.</li>}
      </ul>
    </div>
  );
}

/** `data` is supplied by the real app (rows from the server). Without it, the theme preview generates sample rows. */
export function IdeasScreen({ data, live }: { data?: { rows: KeywordRow[]; source: DataSource; loading?: boolean }; live?: IdeasLive }) {
  const { theme, keyword, country, setCountry, go } = useProto();
  const L = theme.layout;
  const seed = normalizeSeed(keyword);
  const [category, setCategory] = React.useState<IdeaCategory>(live?.initialView?.category ?? "all");
  const [filters, setFilters] = React.useState<KeywordFilters>(live?.initialView?.filters ?? EMPTY_FILTERS);
  const [sort, setSort] = React.useState<SortSpec[]>(live?.initialView?.sort ?? DEFAULT_SORT);
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [allMatching, setAllMatching] = React.useState(false);
  const [visible, setVisible] = React.useState<string[]>(L.defaultColumns);
  const [order, setOrder] = React.useState<string[]>(COL_IDS);
  const [widths, setWidths] = React.useState<Record<string, number>>({});
  const [density, setDensity] = React.useState(L.density);
  const [dragCol, setDragCol] = React.useState<string | null>(null);
  const resizing = React.useRef(false);
  const persist = !!live;
  const [prefsLoaded, setPrefsLoaded] = React.useState(false);
  const [groupsOpen, setGroupsOpen] = React.useState(true);
  const [groupsSheet, setGroupsSheet] = React.useState(false);
  const [serpFor, setSerpFor] = React.useState<string | null>(null);
  const [toast, notify] = useToast();

  // Table preferences (columns, widths, density, page size) are remembered in this browser. They are read after
  // the first render so the server-rendered page and the browser agree.
  React.useEffect(() => {
    if (!persist) return;
    try {
      const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null") as Partial<TablePrefs> | null;
      if (p) {
        const known = (ids: unknown) => (Array.isArray(ids) ? ids.filter((id): id is string => COL_IDS.includes(id)) : []);
        /* eslint-disable react-hooks/set-state-in-effect */
        if (Array.isArray(p.visible)) setVisible(known(p.visible));
        if (Array.isArray(p.order)) setOrder([...known(p.order), ...COL_IDS.filter((id) => !known(p.order).includes(id))]);
        if (p.widths && typeof p.widths === "object") setWidths(Object.fromEntries(Object.entries(p.widths).filter(([k, v]) => COL_IDS.includes(k) && typeof v === "number" && v >= MIN_COL && v <= MAX_COL)));
        if (p.density === "compact" || p.density === "comfortable") setDensity(p.density);
        if (PAGE_SIZES.includes(p.pageSize as number)) setPageSize(p.pageSize as number);
        /* eslint-enable react-hooks/set-state-in-effect */
      }
    } catch { /* unreadable preferences are ignored */ }
    setPrefsLoaded(true);
  }, [persist]);
  React.useEffect(() => {
    if (!persist || !prefsLoaded) return;
    try { localStorage.setItem(PREFS_KEY, JSON.stringify({ order, visible, widths, density, pageSize } satisfies TablePrefs)); } catch { /* storage full or blocked */ }
  }, [persist, prefsLoaded, order, visible, widths, density, pageSize]);

  const view = React.useMemo<IdeasView>(() => ({ category, filters, sort }), [category, filters, sort]);
  const onViewChange = live?.onViewChange;
  React.useEffect(() => { onViewChange?.(view); }, [view, onViewChange]);
  const applyView = (v: IdeasView) => { setCategory(v.category); setFilters(v.filters); setSort(v.sort); resetPaging(); };

  const resetPaging = () => { setPage(1); setSelected(new Set()); setAllMatching(false); };
  const patch = React.useCallback((p: Partial<KeywordFilters>) => { setFilters((f) => ({ ...f, ...p })); setPage(1); setSelected(new Set()); setAllMatching(false); }, []);

  const sample = React.useMemo(() => (data ? [] : generateKeywordIdeas(seed, country)), [data, seed, country]);
  const all = data?.rows ?? sample;
  const source = data?.source ?? MOCK_SOURCE;
  const fields = React.useMemo(() => fieldAvailability(all, source), [all, source]);
  const unsupported = React.useMemo(() => new Set<IdeaCategory>(source.unsupportedCategories ?? []), [source]);
  const result = React.useMemo(() => runKeywordQuery(all, { seed, country, category, filters, sort, page, pageSize }, source), [all, source, seed, country, category, filters, sort, page, pageSize]);
  const settling = useSimulatedLoading(JSON.stringify([seed, country, category, filters, sort, page, pageSize]), data ? 0 : 300);
  const loading = settling || !!data?.loading;
  const pages = Math.max(1, Math.ceil(result.total / pageSize));
  const cols = order.filter((id) => visible.includes(id)).map((id) => COLS.find((c) => c.id === id)!).filter(Boolean);
  const moveCol = (id: string, to: number) => setOrder((o) => { const from = o.indexOf(id); if (from < 0 || to < 0 || to >= o.length) return o; const n = [...o]; n.splice(from, 1); n.splice(to, 0, id); return n; });
  const resetColumns = () => { setOrder(COL_IDS); setVisible(L.defaultColumns); setWidths({}); };
  const colStyle = (id: string): React.CSSProperties | undefined => (widths[id] ? { width: widths[id], minWidth: widths[id], maxWidth: widths[id] } : undefined);
  const setWidth = (id: string, w: number) => setWidths((m) => ({ ...m, [id]: Math.round(Math.min(MAX_COL, Math.max(MIN_COL, w))) }));
  const startResize = (id: string, e: React.PointerEvent<HTMLSpanElement>) => {
    const th = e.currentTarget.parentElement!;
    const startX = e.clientX;
    const startW = th.getBoundingClientRect().width;
    const handle = e.currentTarget;
    resizing.current = true;
    handle.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => setWidth(id, startW + ev.clientX - startX);
    const up = () => { resizing.current = false; handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", up); handle.removeEventListener("pointercancel", up); };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
    e.preventDefault();
  };
  const resizeKey = (id: string, e: React.KeyboardEvent<HTMLSpanElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    setWidth(id, (widths[id] ?? e.currentTarget.parentElement!.getBoundingClientRect().width) + (e.key === "ArrowRight" ? 16 : -16));
  };
  const pageIds = result.rows.map((r) => r.id);
  const pageAllSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const pageSomeSelected = pageIds.some((id) => selected.has(id));
  const selectedCount = allMatching ? result.total : selected.size;

  // Windowing: on a long page only the rows near the viewport are in the document.
  const scroller = React.useRef<HTMLDivElement>(null);
  const firstRow = React.useRef<HTMLTableRowElement>(null);
  const [scrollTop, setScrollTop] = React.useState(0);
  const [viewH, setViewH] = React.useState(800);
  const [rowH, setRowH] = React.useState(density === "compact" ? 33 : 45);
  const virtual = !loading && result.rows.length > VIRTUAL_FROM;
  const OVERSCAN = 10;
  const vStart = virtual ? Math.max(0, Math.floor(scrollTop / rowH) - OVERSCAN) : 0;
  const vEnd = virtual ? Math.min(result.rows.length, Math.ceil((scrollTop + viewH) / rowH) + OVERSCAN) : result.rows.length;
  React.useLayoutEffect(() => {
    const h = firstRow.current?.getBoundingClientRect().height;
    if (h && Math.abs(h - rowH) > 0.5) setRowH(h);
    const v = scroller.current?.clientHeight;
    if (v && v !== viewH) setViewH(v);
  }, [rowH, viewH, density, virtual, vStart, result.rows.length, cols.length]);
  React.useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
    setScrollTop(0); // eslint-disable-line react-hooks/set-state-in-effect
  }, [page, pageSize, view]);

  const onSort = (id: SortableColumn, additive: boolean) => {
    setSort((prev) => {
      const cur = prev.find((s) => s.id === id);
      if (additive) {
        if (!cur) return [...prev, { id, desc: true }];
        return cur.desc ? prev.map((s) => (s.id === id ? { ...s, desc: false } : s)) : prev.filter((s) => s.id !== id);
      }
      return [{ id, desc: cur ? !cur.desc : true }];
    });
    setPage(1);
  };
  const rowsFor = (scope: "selected" | "page" | "filtered") => {
    if (scope === "page") return result.rows;
    const matching = selectAllMatching(all, { seed, country, category, filters, sort });
    return scope === "filtered" || allMatching ? matching : matching.filter((r) => selected.has(r.id));
  };
  const copy = async (scope: "selected" | "page" | "filtered") => {
    const rows = rowsFor(scope);
    try {
      await navigator.clipboard.writeText(toCsv(rows, source));
      notify(`Copied ${rows.length.toLocaleString()} keywords to the clipboard`);
    } catch {
      notify("Clipboard access was blocked by the browser");
    }
  };
  const download = (scope: "selected" | "page" | "filtered") => {
    const rows = rowsFor(scope);
    const url = URL.createObjectURL(new Blob([toCsv(rows, source)], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${seed.replace(/\s+/g, "-")}-${country.toLowerCase()}-keywords.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify(`Exporting ${rows.length.toLocaleString()} rows as CSV`);
  };

  const sortIcon = (id?: SortableColumn) => {
    if (!id) return null;
    const idx = sort.findIndex((s) => s.id === id);
    if (idx < 0) return <ArrowUpDown className="size-3 opacity-40" />;
    return (
      <span className="inline-flex items-center text-primary">
        {sort[idx].desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />}
        {sort.length > 1 && <span className="text-[0.65rem] font-bold">{idx + 1}</span>}
      </span>
    );
  };
  const rowPad = density === "compact" ? "py-1" : "py-2.5";
  const grid = L.gridLines ? "border-r last:border-r-0" : "";
  const showPanel = L.groups === "panel";
  const countryName = COUNTRIES.find((c) => c.code === country)?.name;

  const rowMenu = (r: KeywordRow) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${r.keyword}`}><MoreHorizontal /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => go("overview", { keyword: r.keyword })}>Open overview</DropdownMenuItem>
        {/* Preview only: the sample results page is generated in the browser. The real app has no search-results source yet. */}
        {!data && <DropdownMenuItem onSelect={() => setSerpFor(r.keyword)}>View SERP</DropdownMenuItem>}
        <DropdownMenuItem onSelect={() => navigator.clipboard.writeText(r.keyword).then(() => notify("Keyword copied"), () => notify("Clipboard access was blocked"))}>Copy keyword</DropdownMenuItem>
        {live ? <DropdownMenuItem onSelect={() => live.addToList([r.keyword])}>Save to list</DropdownMenuItem> : <DropdownMenuItem disabled>Save to list · not in the preview</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <FieldsProvider value={fields}>
    <div>
      <PageHeader
        title={<>Keyword ideas for <span className="text-primary">“{seed || "…"}”</span></>}
        description={L.overview === "guided" ? "Every idea below is a phrase people search for. Pick ones with good volume and low difficulty." : [countryName, data ? null : "Google", `${fmtNumber(result.categoryCounts.all)} ideas`, fields.volume ? `total volume ${fmtCompact(result.totalVolume)}` : null].filter(Boolean).join(" · ")}
        actions={<><CountrySelect value={country} onChange={(c) => { setCountry(c); resetPaging(); }} className="w-48" /><Button variant="outline" onClick={() => go("search")}>New search</Button></>}
      />

      {L.categoryNav === "tabs" && (
        <Tabs value={category} onValueChange={(v) => { setCategory(v as IdeaCategory); resetPaging(); }} className="mb-3 hidden md:block">
          <TabsList variant={L.tabs} className={L.tabs === "pill" ? "w-full justify-start" : undefined}>
            {CATEGORY_META.map((c) => (
              <TabsTrigger key={c.id} value={c.id} title={unsupported.has(c.id) ? `${c.label}: ${UNAVAILABLE.toLowerCase()}` : c.hint} disabled={unsupported.has(c.id) && category !== c.id}>
                {c.label}
                <span className="tabular text-xs font-normal text-muted-foreground">{unsupported.has(c.id) ? MISSING : fmtCompact(result.categoryCounts[c.id])}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}
      <div className={cn("mb-3", L.categoryNav === "tabs" && "md:hidden")}>
        <NativeSelect aria-label="Idea type" className="sm:max-w-xs" value={category} onChange={(e) => { setCategory(e.target.value as IdeaCategory); resetPaging(); }}>
          {CATEGORY_META.map((c) => (
            <option key={c.id} value={c.id} disabled={unsupported.has(c.id) && category !== c.id}>{c.label} ({unsupported.has(c.id) ? "not available" : fmtNumber(result.categoryCounts[c.id])})</option>
          ))}
        </NativeSelect>
      </div>

      <div className="mb-3 grid gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <FilterControls filters={filters} patch={patch} total={result.total} style={L.filters} />
          <Button variant="outline" className={cn(showPanel && "lg:hidden")} onClick={() => setGroupsSheet(true)}><Layers />Groups</Button>
          {live?.toolbar?.({ view, applyView })}
        </div>
        <ActiveChips filters={filters} patch={patch} />
      </div>

      <div className="flex items-start gap-3">
        {showPanel && groupsOpen && (
          <Card className="sticky top-28 hidden max-h-[calc(100dvh-8rem)] w-60 shrink-0 flex-col lg:flex">
            <GroupsList groups={result.groups} filters={filters} patch={patch} />
          </Card>
        )}
        <Card className="min-w-0 flex-1 overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
            {showPanel && (
              <Button variant="ghost" size="icon-sm" className="hidden lg:inline-flex" aria-label={groupsOpen ? "Hide groups panel" : "Show groups panel"} onClick={() => setGroupsOpen((o) => !o)}>
                {groupsOpen ? <PanelLeftClose /> : <PanelLeftOpen />}
              </Button>
            )}
            {selectedCount > 0 ? (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold tabular">{selectedCount.toLocaleString()} selected</span>
                {!allMatching && pageAllSelected && result.total > pageIds.length && (
                  <Button variant="link" size="sm" onClick={() => setAllMatching(true)}>Select all {result.total.toLocaleString()} matching</Button>
                )}
                <Button variant="outline" size="sm" onClick={() => copy("selected")}><Copy />Copy</Button>
                {live ? (
                  <>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button variant="outline" size="sm"><Download />Export selected</Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="start">
                        {(Object.keys(FORMAT_LABEL) as ExportFormat[]).map((f) => <DropdownMenuItem key={f} onSelect={() => live.exportFile(f, view, rowsFor("selected").map((r) => r.keyword))}>{FORMAT_LABEL[f]}</DropdownMenuItem>)}
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <Button variant="outline" size="sm" onClick={() => live.addToList(rowsFor("selected").map((r) => r.keyword))}><ListPlus />Add to list</Button>
                  </>
                ) : (
                  <>
                    <Button variant="outline" size="sm" onClick={() => download("selected")}><Download />Export</Button>
                    <Hint text="Keyword lists are available in the app, not in the theme preview."><span><Button variant="outline" size="sm" disabled>Add to list</Button></span></Hint>
                  </>
                )}
                <Button variant="ghost" size="sm" onClick={() => { setSelected(new Set()); setAllMatching(false); }}>Clear</Button>
              </div>
            ) : (
              <span className="text-sm text-muted-foreground"><span data-testid="result-total" className="font-semibold text-foreground tabular">{result.total.toLocaleString()}</span> keywords{sort.length > 1 && " · sorted by " + sort.length + " columns"}</span>
            )}
            <div className="ml-auto flex items-center gap-1.5">
              <Button variant="ghost" size="icon-sm" className="hidden md:inline-flex" aria-label={`Row density: ${density}`} title="Toggle compact / comfortable rows" onClick={() => setDensity((d) => (d === "compact" ? "comfortable" : "compact"))}><Rows3 /></Button>
              <Popover>
                <PopoverTrigger asChild><Button variant="outline" size="sm"><Columns3 /><span className="hidden sm:inline">Columns</span></Button></PopoverTrigger>
                <PopoverContent align="end" className="w-72 p-0">
                  <p className="border-b px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Columns — show, hide and reorder</p>
                  <ul className="max-h-[60dvh] overflow-y-auto p-1.5 scrollbar-thin" data-testid="column-list">
                    {order.map((id, i) => {
                      const c = COLS.find((x) => x.id === id)!;
                      return (
                        <li key={id} className="flex items-center gap-1 rounded-md px-1.5 hover:bg-muted">
                          <label className="flex min-h-9 min-w-0 flex-1 cursor-pointer items-center gap-2 text-sm">
                            <Checkbox checked={visible.includes(id)} onCheckedChange={(on) => setVisible((v) => (on ? [...v, id] : v.filter((x) => x !== id)))} />
                            <span className="truncate">{c.label}</span>
                          </label>
                          <Button variant="ghost" size="icon-sm" aria-label={`Move ${c.label} earlier`} disabled={i === 0} onClick={() => moveCol(id, i - 1)}><ChevronUp /></Button>
                          <Button variant="ghost" size="icon-sm" aria-label={`Move ${c.label} later`} disabled={i === order.length - 1} onClick={() => moveCol(id, i + 1)}><ChevronDown /></Button>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="flex items-center justify-between gap-2 border-t px-3 py-2">
                    <span className="text-xs text-muted-foreground">Drag a column edge to resize it.</span>
                    <Button variant="outline" size="sm" onClick={resetColumns}>Reset</Button>
                  </div>
                </PopoverContent>
              </Popover>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button size="sm"><Download /><span className="hidden sm:inline">Export</span></Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  {live ? (
                    <>
                      <DropdownMenuLabel>Export all {result.total.toLocaleString()} filtered keywords</DropdownMenuLabel>
                      {(Object.keys(FORMAT_LABEL) as ExportFormat[]).map((f) => <DropdownMenuItem key={f} disabled={result.total === 0} onSelect={() => live.exportFile(f, view)}>{FORMAT_LABEL[f]}</DropdownMenuItem>)}
                    </>
                  ) : (
                    <>
                      <DropdownMenuLabel>Download CSV</DropdownMenuLabel>
                      <DropdownMenuItem onSelect={() => download("page")}>Current page ({result.rows.length})</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => download("filtered")}>All filtered results ({result.total.toLocaleString()})</DropdownMenuItem>
                    </>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>Copy to clipboard</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={() => copy("page")}>Current page</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => copy("filtered")}>All filtered results</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {live ? <DropdownMenuItem asChild><a href={live.exportsHref}>View your exports</a></DropdownMenuItem> : <DropdownMenuItem disabled>XLSX / JSON · not in the preview</DropdownMenuItem>}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          {!loading && result.total === 0 ? (
            <EmptyState icon={<SearchX className="size-5" />} title={all.length ? "No keywords match these filters" : "No keyword ideas found"} body={all.length ? "Try widening a range or removing a filter." : (source.isMock ? "The mock provider returned an empty response for this seed. Try a different keyword." : "No ideas were found for this keyword. Try a broader or different keyword.")} action={all.length ? <Button variant="outline" onClick={() => patch({ ...EMPTY_FILTERS })}>Clear all filters</Button> : <Button onClick={() => go("search")}>New search</Button>} />
          ) : (
            <>
              {/* Phones: card rows (themes C, D, E) */}
              {L.mobileTable === "cards" && (
                <ul className="divide-y md:hidden">
                  {loading ? Array.from({ length: 6 }, (_, i) => <li key={i} className="p-3"><Skeleton className="h-16" /></li>) : result.rows.map((r) => (
                    <li key={r.id} className="flex gap-3 p-3">
                      <Checkbox aria-label={`Select ${r.keyword}`} className="mt-1" checked={allMatching || selected.has(r.id)} onCheckedChange={() => toggleRow(r.id)} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <button type="button" className="min-w-0 text-left text-sm font-semibold text-link hover:underline" onClick={() => go("overview", { keyword: r.keyword })}>{r.keyword}</button>
                          {rowMenu(r)}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          <span>Volume <b className="tabular text-foreground">{fmtCompact(r.volume)}</b></span>
                          <span className="inline-flex items-center gap-1">KD <DifficultyBadge value={r.difficulty} showLabel /></span>
                          <span>CPC <b className="tabular text-foreground">{fmtCurrency(r.cpc)}</b></span>
                          <IntentBadge intent={r.intent} full />
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <div ref={scroller} data-testid="ideas-scroller" onScroll={virtual ? (e) => setScrollTop(e.currentTarget.scrollTop) : undefined} className={cn("max-h-[72dvh] overflow-auto scrollbar-thin", L.mobileTable === "cards" && "hidden md:block")}>
                <table aria-rowcount={result.rows.length + 1} className="w-full border-separate border-spacing-0 text-sm">
                  <thead>
                    <tr>
                      <th className={cn("sticky left-0 top-0 z-20 w-10 border-b bg-muted px-3", rowPad)}>
                        <Checkbox aria-label="Select all rows on this page" checked={allMatching || pageAllSelected ? true : pageSomeSelected ? "indeterminate" : false} onCheckedChange={(v) => { setAllMatching(false); setSelected((s) => { const n = new Set(s); pageIds.forEach((id) => (v ? n.add(id) : n.delete(id))); return n; }); }} />
                      </th>
                      <th className={cn("sticky left-10 top-0 z-20 border-b bg-muted px-2 text-left text-xs font-semibold shadow-[1px_0_0_var(--border)]", rowPad, grid)}>
                        <button type="button" className="inline-flex items-center gap-1" onClick={(e) => onSort("keyword", e.shiftKey)}>Keyword {sortIcon("keyword")}</button>
                      </th>
                      {cols.map((c) => (
                        <th
                          key={c.id}
                          data-col={c.id}
                          style={colStyle(c.id)}
                          draggable
                          onDragStart={(e) => { if (resizing.current) { e.preventDefault(); return; } setDragCol(c.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", c.id); }}
                          onDragOver={(e) => { if (dragCol && dragCol !== c.id) e.preventDefault(); }}
                          onDrop={(e) => { e.preventDefault(); if (dragCol) moveCol(dragCol, order.indexOf(c.id)); setDragCol(null); }}
                          onDragEnd={() => setDragCol(null)}
                          aria-sort={c.sort && sort[0]?.id === c.sort ? (sort[0].desc ? "descending" : "ascending") : undefined}
                          className={cn("sticky top-0 z-10 overflow-hidden whitespace-nowrap border-b bg-muted px-3 text-xs font-semibold", rowPad, grid, c.align === "right" ? "text-right" : "text-left", dragCol === c.id && "opacity-50")}
                        >
                          <span className="inline-flex items-center gap-1">
                            {c.sort ? <button type="button" title="Click to sort · Shift+click to add a secondary sort · Drag to reorder" className="inline-flex items-center gap-1" onClick={(e) => onSort(c.sort!, e.shiftKey)}>{c.label} {sortIcon(c.sort)}</button> : c.label}
                            {c.help && <Hint text={c.help} />}
                          </span>
                          <span role="separator" aria-orientation="vertical" aria-label={`Resize ${c.label} column`} title="Drag to resize · double-click to reset" tabIndex={0} onPointerDown={(e) => startResize(c.id, e)} onKeyDown={(e) => resizeKey(c.id, e)} onDoubleClick={() => setWidths((m) => { const n = { ...m }; delete n[c.id]; return n; })} className="absolute inset-y-0 right-0 w-2 cursor-col-resize touch-none border-r-2 border-transparent hover:border-primary focus-visible:border-primary focus-visible:outline-none" />
                        </th>
                      ))}
                      <th className={cn("sticky top-0 z-10 w-10 border-b bg-muted", rowPad)}><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading
                      ? Array.from({ length: Math.min(pageSize, 12) }, (_, i) => (
                          <tr key={i}><td colSpan={cols.length + 3} className="border-b px-3 py-2"><Skeleton className="h-5" /></td></tr>
                        ))
                      : <>
                        {vStart > 0 && <tr aria-hidden style={{ height: vStart * rowH }}><td colSpan={cols.length + 3} /></tr>}
                        {result.rows.slice(vStart, vEnd).map((r, vi) => {
                          const on = allMatching || selected.has(r.id);
                          const bg = on ? "bg-accent" : "bg-card";
                          return (
                            <tr key={r.id} ref={vi === 0 ? firstRow : undefined} aria-rowindex={vStart + vi + 2} className={cn("group", virtual && "whitespace-nowrap")}>
                              <td className={cn("sticky left-0 z-[5] border-b px-3", bg, rowPad)}>
                                <Checkbox aria-label={`Select ${r.keyword}`} checked={on} onCheckedChange={() => toggleRow(r.id)} />
                              </td>
                              <td className={cn("sticky left-10 z-[5] max-w-[46vw] border-b px-2 shadow-[1px_0_0_var(--border)] md:max-w-xs", bg, rowPad, grid)}>
                                <button type="button" className="block max-w-full truncate text-left font-medium text-link hover:underline" title={r.keyword} onClick={() => go("overview", { keyword: r.keyword })}>{r.keyword}</button>
                              </td>
                              {cols.map((c) => (
                                <td key={c.id} style={colStyle(c.id)} className={cn("border-b px-3 tabular group-hover:bg-muted/50", rowPad, grid, on && "bg-accent/50", c.align === "right" && "text-right", widths[c.id] && "overflow-hidden text-ellipsis")}>{c.cell(r)}</td>
                              ))}
                              <td className={cn("border-b px-1 group-hover:bg-muted/50", on && "bg-accent/50")}>{rowMenu(r)}</td>
                            </tr>
                          );
                        })}
                        {vEnd < result.rows.length && <tr aria-hidden style={{ height: (result.rows.length - vEnd) * rowH }}><td colSpan={cols.length + 3} /></tr>}
                      </>}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-sm">
                <label className="flex items-center gap-2 text-muted-foreground">
                  <span className="hidden sm:inline">Rows per page</span>
                  <NativeSelect aria-label="Rows per page" size="sm" className="w-20" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}>
                    {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
                  </NativeSelect>
                </label>
                <div className="flex items-center gap-1.5">
                  <span className="tabular text-muted-foreground">Page {page} of {pages.toLocaleString()}</span>
                  <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}><ChevronLeft /></Button>
                  <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}><ChevronRight /></Button>
                </div>
              </div>
            </>
          )}
        </Card>
      </div>

      <Sheet open={groupsSheet} onOpenChange={setGroupsSheet}>
        <SheetContent side="right" title="Keyword groups" description="Pick a group to filter results, or hide groups you don't want.">
          <GroupsList groups={result.groups} filters={filters} patch={patch} onPick={() => setGroupsSheet(false)} />
        </SheetContent>
      </Sheet>
      <Sheet open={serpFor != null} onOpenChange={(o) => !o && setSerpFor(null)}>
        <SheetContent side="right" title={`SERP overview: ${serpFor ?? ""}`} description="Mock top-10 results. Your table state is preserved." className="w-[min(56rem,96vw)]">
          <div className="flex-1 overflow-auto">{serpFor && <SerpTable keyword={serpFor} country={country} />}</div>
        </SheetContent>
      </Sheet>
      {toast}
    </div>
    </FieldsProvider>
  );

  function toggleRow(id: string) {
    setAllMatching(false);
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }
}
