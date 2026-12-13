"use client";
import * as React from "react";
import { ArrowRight, CheckCircle2, CircleAlert, ExternalLink, RefreshCw, SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from "@/components/ui/display";
import { Hint, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlays";
import { COUNTRIES, INTENT_META, METRIC_HELP, SERP_FEATURE_META, difficultyBand } from "@/modules/keyword-research/constants";
import { generateKeywordIdeas, generateOverview } from "@/modules/keyword-research/mock/generator";
import type { Intent, KeywordOverview, KeywordRow } from "@/modules/keyword-research/types";
import { cn, fmtCompact, fmtCurrency, fmtDate, fmtNumber, MISSING } from "@/lib/utils";
import { CountrySelect, DifficultyBadge, EmptyState, IntentBadge, MetricLabel, MockBadge, PageHeader, Sparkline, TrendDelta } from "../bits";
import { BarList, HistoryChart, MonthlyVolumeChart, SeasonalityChart, SegmentBar } from "../charts";
import { useProto, useSimulatedLoading } from "../context";

const TONE_VAR = { good: "var(--good)", warning: "var(--warning)", serious: "var(--serious)", critical: "var(--critical)", muted: "var(--muted-foreground)" } as const;

function KdMeter({ value, size = "md" }: { value: number | null; size?: "md" | "lg" }) {
  const band = difficultyBand(value);
  const r = 42;
  const c = Math.PI * r; // half circle
  return (
    <div className="flex items-center gap-3">
      <svg viewBox="0 0 100 56" className={size === "lg" ? "w-32" : "w-24"} role="img" aria-label={`Keyword difficulty ${value ?? "unknown"} of 100: ${band.label}`}>
        <path d="M8 50 A42 42 0 0 1 92 50" fill="none" stroke="var(--muted)" strokeWidth="9" strokeLinecap="round" />
        {value != null && <path d="M8 50 A42 42 0 0 1 92 50" fill="none" stroke={TONE_VAR[band.tone]} strokeWidth="9" strokeLinecap="round" strokeDasharray={`${(value / 100) * c} ${c}`} />}
        <text x="50" y="48" textAnchor="middle" className="fill-foreground text-[22px] font-bold">{value ?? MISSING}</text>
      </svg>
      <div className="min-w-0">
        <Badge tone={band.tone}>{band.label}</Badge>
        <p className="mt-1 text-xs text-muted-foreground">{band.plain}</p>
      </div>
    </div>
  );
}

export function SerpTable({ keyword, country, compact }: { keyword: string; country: string; compact?: boolean }) {
  const o = React.useMemo(() => generateOverview(keyword, country), [keyword, country]);
  if (!o) return <EmptyState icon={<SearchX className="size-5" />} title="No SERP data" body="The mock provider returned no results for this keyword." />;
  const pad = compact ? "py-1.5" : "py-2.5";
  return (
    <div className="overflow-x-auto scrollbar-thin">
      <table className="w-full min-w-[46rem] text-sm">
        <thead>
          <tr className="border-b bg-muted text-xs">
            {["#", "Page", "Authority", "Ref. domains", "Backlinks", "Est. traffic", "Keywords"].map((h, i) => (
              <th key={h} className={cn("whitespace-nowrap px-3 py-2 font-semibold", i > 1 ? "text-right" : "text-left")}>
                <span className="inline-flex items-center gap-0.5">{h}{h === "Authority" && <Hint text={METRIC_HELP.authority} />}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {o.serp.map((s) => (
            <tr key={s.position} className="border-b last:border-b-0 hover:bg-muted/50">
              <td className={cn("px-3 tabular text-muted-foreground", pad)}>{s.position}</td>
              <td className={cn("max-w-80 px-3", pad)}>
                <div className="flex items-center gap-1.5">
                  <span className="truncate font-medium">{s.title}</span>
                  {s.features.map((f) => <Badge key={f} tone="primary">{SERP_FEATURE_META[f].short}</Badge>)}
                </div>
                <div className="flex items-center gap-1 truncate text-xs text-muted-foreground"><ExternalLink className="size-3 shrink-0" /><span className="truncate">{s.url}</span></div>
              </td>
              <td className={cn("px-3 text-right tabular", pad)}>{s.authority}</td>
              <td className={cn("px-3 text-right tabular", pad)}>{fmtCompact(s.referringDomains)}</td>
              <td className={cn("px-3 text-right tabular", pad)}>{fmtCompact(s.backlinks)}</td>
              <td className={cn("px-3 text-right tabular", pad)}>{fmtCompact(s.traffic)}</td>
              <td className={cn("px-3 text-right tabular", pad)}>{fmtNumber(s.keywords)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-3 py-2 text-xs text-muted-foreground">Mock SERP · example domains only · snapshot {fmtDate(o.serpUpdatedAt)}</p>
    </div>
  );
}

const INTENT_COLORS: Record<Intent, string> = { informational: "var(--chart-1)", commercial: "var(--chart-2)", transactional: "var(--chart-3)", navigational: "var(--chart-4)" };

function useIntentMix(keyword: string, country: string) {
  return React.useMemo(() => {
    const rows = generateKeywordIdeas(keyword, country);
    return (Object.keys(INTENT_COLORS) as Intent[]).map((i) => ({ key: i, label: INTENT_META[i].label, value: rows.filter((r) => r.intent === i).length, color: INTENT_COLORS[i] }));
  }, [keyword, country]);
}

function Stat({ label, help, value, sub, className }: { label: string; help?: string; value: React.ReactNode; sub?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <MetricLabel help={help}>{label}</MetricLabel>
      <div className="mt-0.5 truncate text-xl font-semibold tabular leading-tight">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

function ChartTabs({ o, variant }: { o: KeywordOverview; variant: "underline" | "pill" }) {
  return (
    <Tabs defaultValue="monthly">
      <TabsList variant={variant}>
        <TabsTrigger value="monthly">Monthly volume</TabsTrigger>
        <TabsTrigger value="history">4-year trend</TabsTrigger>
        <TabsTrigger value="season">Seasonality</TabsTrigger>
      </TabsList>
      <TabsContent value="monthly" className="pt-3"><MonthlyVolumeChart trend={o.row.trend} /></TabsContent>
      <TabsContent value="history" className="pt-3"><HistoryChart history={o.history} height={200} /></TabsContent>
      <TabsContent value="season" className="pt-3"><SeasonalityChart history={o.history} /></TabsContent>
    </Tabs>
  );
}

function CountryList({ o, limit = 6 }: { o: KeywordOverview; limit?: number }) {
  return (
    <BarList
      items={o.countries.slice(0, limit).map((c) => {
        const m = COUNTRIES.find((x) => x.code === c.country);
        return { key: c.country, label: <>{m?.flag} {m?.name}</>, value: c.volume };
      })}
    />
  );
}

function Related({ keyword, country, limit = 6 }: { keyword: string; country: string; limit?: number }) {
  const { go } = useProto();
  const rows = React.useMemo(() => generateKeywordIdeas(keyword, country).slice(1).sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0)).slice(0, limit), [keyword, country, limit]);
  return (
    <div>
      <ul className="divide-y text-sm">
        {rows.map((r: KeywordRow) => (
          <li key={r.id} className="flex min-h-10 items-center gap-3 py-1.5">
            <button type="button" className="min-w-0 flex-1 truncate text-left font-medium text-link hover:underline" onClick={() => go("overview", { keyword: r.keyword })}>{r.keyword}</button>
            <span className="tabular text-muted-foreground">{fmtCompact(r.volume)}</span>
            <DifficultyBadge value={r.difficulty} />
          </li>
        ))}
      </ul>
      <Button variant="link" size="sm" className="mt-2 h-auto min-h-8 max-w-full whitespace-normal px-0 text-left" onClick={() => go("ideas")}>View all keyword ideas <ArrowRight /></Button>
    </div>
  );
}

function Panel({ title, description, help, children, className, action }: { title: string; description?: string; help?: string; children: React.ReactNode; className?: string; action?: React.ReactNode }) {
  return (
    <Card className={cn("min-w-0", className)}>
      <CardHeader>
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-1">{title}{help && <Hint text={help} />}</CardTitle>
          {description && <CardDescription className="mt-0.5">{description}</CardDescription>}
        </div>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function opportunity(row: KeywordRow) {
  const vol = Math.min(1, Math.log10((row.volume ?? 0) + 1) / 5);
  const ease = 1 - (row.difficulty ?? 50) / 100;
  return Math.round((vol * 0.45 + ease * 0.55) * 100);
}

export function OverviewScreen() {
  const { theme, keyword, country, setCountry, go } = useProto();
  const L = theme.layout;
  const o = React.useMemo(() => generateOverview(keyword, country), [keyword, country]);
  const loading = useSimulatedLoading(`${keyword}|${country}`, 450);
  const intentMix = useIntentMix(keyword, country);
  const countryName = COUNTRIES.find((c) => c.code === country)?.name;

  const header = (
    <PageHeader
      title={<>Keyword overview: <span className="text-primary">{o?.row.keyword ?? keyword}</span></>}
      description={o ? <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">{countryName} · Google · Desktop <span aria-hidden>·</span> Updated {fmtDate(o.row.updatedAt)} <MockBadge /></span> : undefined}
      actions={<>
        <CountrySelect value={country} onChange={setCountry} className="w-48" />
        <Hint text="On-demand refresh will be metered against your plan once a real data provider is connected."><span><Button variant="outline" disabled><RefreshCw />Refresh</Button></span></Hint>
        <Button onClick={() => go("ideas")}>Keyword ideas</Button>
      </>}
    />
  );

  if (!o) {
    return <div>{header}<Card><EmptyState icon={<SearchX className="size-5" />} title="No data for this keyword" body="The mock provider returned an empty response. Real providers can also have no data for rare keywords." action={<Button onClick={() => go("search")}>Try another keyword</Button>} /></Card></div>;
  }
  if (loading) {
    return (
      <div>
        {header}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28" />)}</div>
        <div className="mt-3 grid gap-3 lg:grid-cols-2"><Skeleton className="h-64" /><Skeleton className="h-64" /></div>
      </div>
    );
  }
  const r = o.row;
  const band = difficultyBand(r.difficulty);
  const features = r.serpFeatures.length ? <div className="flex flex-wrap gap-1.5">{r.serpFeatures.map((f) => <Badge key={f} tone="muted">{SERP_FEATURE_META[f].label}</Badge>)}</div> : <span className="text-sm text-muted-foreground">None detected</span>;
  const serpPanel = (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader className="pb-(--card-pad)"><div><CardTitle>SERP overview</CardTitle><CardDescription className="mt-0.5">Who ranks in the top 10 and how strong they are.</CardDescription></div><MockBadge /></CardHeader>
      <div className="border-t"><SerpTable keyword={keyword} country={country} compact={L.density === "compact"} /></div>
    </Card>
  );
  const parentBtn = <button type="button" className="font-medium text-link hover:underline" onClick={() => go("overview", { keyword: r.parentTopic })}>{r.parentTopic}</button>;

  /* ── B · dense metric strip ───────────────────────────── */
  if (L.overview === "strip") {
    const cells: [string, string | undefined, React.ReactNode, React.ReactNode?][] = [
      ["Volume", METRIC_HELP.volume, fmtNumber(r.volume), <Sparkline key="s" data={r.trend} />],
      ["Global volume", METRIC_HELP.globalVolume, fmtCompact(r.globalVolume)],
      ["Difficulty", METRIC_HELP.difficulty, <DifficultyBadge key="k" value={r.difficulty} showLabel />],
      ["Traffic potential", METRIC_HELP.trafficPotential, fmtCompact(r.trafficPotential)],
      ["Clicks", METRIC_HELP.clicks, fmtCompact(r.clicks)],
      ["CPS", METRIC_HELP.cps, r.clicksPerSearch?.toFixed(2) ?? MISSING],
      ["CPC", METRIC_HELP.cpc, fmtCurrency(r.cpc)],
      ["Competition", METRIC_HELP.competition, r.competition?.toFixed(2) ?? MISSING],
      ["Intent", METRIC_HELP.intent, <IntentBadge key="i" intent={r.intent} full />],
      ["Parent topic", METRIC_HELP.parentTopic, <span key="p" className="text-sm">{parentBtn}</span>],
    ];
    return (
      <div>
        {header}
        <div className="grid grid-cols-2 border-l border-t sm:grid-cols-3 lg:grid-cols-5">
          {cells.map(([label, help, value, extra]) => (
            <div key={label} className="min-w-0 border-b border-r bg-card p-3">
              <MetricLabel help={help}>{label}</MetricLabel>
              <div className="mt-1 flex items-center justify-between gap-2 text-lg font-semibold tabular">{value}{extra}</div>
            </div>
          ))}
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          <div className="min-w-0 lg:col-span-2">{serpPanel}</div>
          <div className="grid min-w-0 content-start gap-4">
            <Panel title="Search volume"><ChartTabs o={o} variant="underline" /></Panel>
            <Panel title="Volume by country"><CountryList o={o} /></Panel>
          </div>
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          <Panel title="Intent of related ideas"><SegmentBar segments={intentMix} /></Panel>
          <Panel title="SERP features" help={METRIC_HELP.serpFeatures}>{features}</Panel>
          <Panel title="Related keywords"><Related keyword={keyword} country={country} limit={5} /></Panel>
        </div>
      </div>
    );
  }

  /* ── D · guided, plain language ───────────────────────── */
  if (L.overview === "guided") {
    const easy = (r.difficulty ?? 100) < 50;
    return (
      <div className="mx-auto max-w-4xl">
        {header}
        <Card className="border-2 border-primary/30">
          <CardContent className="flex flex-wrap items-center gap-4">
            <span className={cn("flex size-12 shrink-0 items-center justify-center rounded-full", easy ? "bg-good/15 text-good" : "bg-serious/15 text-serious")}>{easy ? <CheckCircle2 className="size-6" /> : <CircleAlert className="size-6" />}</span>
            <div className="min-w-48 flex-1">
              <p className="text-lg font-bold">{easy ? "Good keyword to go after" : "Tough keyword — consider an easier variation"}</p>
              <p className="text-sm text-muted-foreground">About <b className="text-foreground">{fmtNumber(r.volume)}</b> people search this every month in {countryName}. It is rated <b className="text-foreground">{band.label.toLowerCase()}</b> to rank for.</p>
            </div>
            <Button size="lg" className="w-full sm:w-auto" onClick={() => go("ideas")}>Find easier ideas <ArrowRight /></Button>
          </CardContent>
        </Card>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Panel title="How many people search this?" help={METRIC_HELP.volume}><div className="text-4xl font-extrabold tabular">{fmtNumber(r.volume)}</div><p className="mt-1 text-sm text-muted-foreground">searches per month · <TrendDelta value={r.trendChange} /> in the last 3 months</p></Panel>
          <Panel title="How hard is it to rank?" help={METRIC_HELP.difficulty}><KdMeter value={r.difficulty} size="lg" /></Panel>
          <Panel title="What is the searcher looking for?" help={METRIC_HELP.intent}><IntentBadge intent={r.intent} full /><p className="mt-2 text-sm text-muted-foreground">{r.intent ? INTENT_META[r.intent].description : "Unknown"}</p></Panel>
          <Panel title="What do advertisers pay?" help={METRIC_HELP.cpc}><div className="text-4xl font-extrabold tabular">{fmtCurrency(r.cpc)}</div><p className="mt-1 text-sm text-muted-foreground">per click. A higher price usually means searchers are closer to buying.</p></Panel>
        </div>
        <Panel className="mt-4" title="Searches month by month" description="Taller bars mean more people searched that month."><MonthlyVolumeChart trend={r.trend} height={220} /></Panel>
        <details className="mt-4 rounded-lg border bg-card">
          <summary className="flex min-h-12 items-center px-(--card-pad) text-sm font-semibold">More details: long-term trend, seasons, countries and more metrics</summary>
          <div className="grid gap-4 p-(--card-pad) pt-0 sm:grid-cols-2">
            <div><p className="mb-2 text-sm font-semibold">4-year trend</p><HistoryChart history={o.history} height={180} /></div>
            <div><p className="mb-2 text-sm font-semibold">Busy and quiet months</p><SeasonalityChart history={o.history} height={180} /></div>
            <div><p className="mb-2 text-sm font-semibold">Where people search</p><CountryList o={o} limit={5} /></div>
            <div><p className="mb-2 text-sm font-semibold">What related searches want</p><SegmentBar segments={intentMix} /></div>
            <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:grid-cols-4">
              <Stat label="Worldwide searches" help={METRIC_HELP.globalVolume} value={fmtCompact(r.globalVolume)} />
              <Stat label="Traffic potential" help={METRIC_HELP.trafficPotential} value={fmtCompact(r.trafficPotential)} />
              <Stat label="Clicks per search" help={METRIC_HELP.cps} value={r.clicksPerSearch?.toFixed(2) ?? MISSING} />
              <Stat label="Ad competition" help={METRIC_HELP.competition} value={r.competition?.toFixed(2) ?? MISSING} />
            </div>
            <div className="sm:col-span-2"><MetricLabel help={METRIC_HELP.serpFeatures}>Special results on the page</MetricLabel><div className="mt-1.5">{features}</div><p className="mt-3 text-sm">Broader topic: {parentBtn}</p></div>
          </div>
        </details>
        <Panel className="mt-4" title="Similar keywords you could target"><Related keyword={keyword} country={country} /></Panel>
        <div className="mt-4">{serpPanel}</div>
      </div>
    );
  }

  /* ── A cards · C bento · E verdict ────────────────────── */
  const bento = L.overview === "bento";
  const big = bento ? "text-4xl font-semibold tracking-tight" : "text-3xl font-bold";
  const score = opportunity(r);
  return (
    <div>
      {header}
      {L.overview === "verdict" && (
        <Card className="mb-4 overflow-hidden">
          <div className="grid gap-4 p-(--card-pad) md:grid-cols-[auto_1fr_auto] md:items-center">
            <div className="flex items-center gap-3">
              <div className="flex size-16 shrink-0 flex-col items-center justify-center rounded-full border-4 border-primary text-xl font-extrabold tabular leading-none">{score}</div>
              <div><MetricLabel help="Blend of search demand (45%) and ease of ranking (55%). A quick triage aid, not a provider metric.">Opportunity score</MetricLabel><p className="text-sm font-semibold">{score >= 60 ? "Strong opportunity" : score >= 40 ? "Worth considering" : "Low priority"}</p></div>
            </div>
            <p className="text-sm text-muted-foreground"><b className="text-foreground">{fmtNumber(r.volume)}</b> monthly searches in {countryName}, rated <b className="text-foreground">{band.label.toLowerCase()}</b> ({r.difficulty}/100). {band.plain}. The top page gets an estimated <b className="text-foreground">{fmtCompact(r.trafficPotential)}</b> visits a month.</p>
            <div className="flex items-center gap-2"><IntentBadge intent={r.intent} full /><Button variant="outline" onClick={() => go("ideas")}>Explore ideas</Button></div>
          </div>
        </Card>
      )}
      <div className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-4", bento && "gap-4")}>
        <Panel title="Search volume" help={METRIC_HELP.volume} action={<TrendDelta value={r.trendChange} />}>
          <div className="flex items-end justify-between gap-2"><span className={cn(big, "tabular")}>{fmtCompact(r.volume)}</span><Sparkline data={r.trend} width={96} height={32} /></div>
          <p className="mt-2 text-xs text-muted-foreground">Global: <b className="tabular text-foreground">{fmtCompact(r.globalVolume)}</b></p>
        </Panel>
        <Panel title="Keyword difficulty" help={METRIC_HELP.difficulty}><KdMeter value={r.difficulty} /><p className="mt-2 text-xs text-muted-foreground">Scale defined by: {o.source.providerName}</p></Panel>
        <Panel title="Traffic & clicks" help={METRIC_HELP.trafficPotential}>
          <span className={cn(big, "tabular")}>{fmtCompact(r.trafficPotential)}</span>
          <p className="mt-2 flex flex-wrap gap-x-3 text-xs text-muted-foreground"><span className="inline-flex items-center">Clicks <b className="ml-1 tabular text-foreground">{fmtCompact(r.clicks)}</b><Hint text={METRIC_HELP.clicks} /></span><span className="inline-flex items-center">CPS <b className="ml-1 tabular text-foreground">{r.clicksPerSearch?.toFixed(2) ?? MISSING}</b><Hint text={METRIC_HELP.cps} /></span></p>
        </Panel>
        <Panel title="Paid search" help={METRIC_HELP.cpc}>
          <span className={cn(big, "tabular")}>{fmtCurrency(r.cpc)}</span>
          <p className="mt-2 text-xs text-muted-foreground">Competition <b className="tabular text-foreground">{r.competition?.toFixed(2) ?? MISSING}</b> · Intent <IntentBadge intent={r.intent} /></p>
        </Panel>
      </div>
      <div className={cn("mt-3 grid gap-3 lg:grid-cols-3", bento && "mt-4 gap-4")}>
        <Panel className="lg:col-span-2" title="Search demand over time" description="Monthly volume, long-term trend and seasonal pattern."><ChartTabs o={o} variant={L.tabs} /></Panel>
        <Panel title="Volume by country" description="Share of global searches."><CountryList o={o} limit={7} /></Panel>
      </div>
      <div className={cn("mt-3 grid gap-3 lg:grid-cols-3", bento && "mt-4 gap-4")}>
        <Panel title="Intent of related ideas" description="How the keyword ideas for this seed split by intent."><SegmentBar segments={intentMix} /></Panel>
        <Panel title="Topic & SERP features" help={METRIC_HELP.serpFeatures}><p className="mb-3 text-sm"><MetricLabel help={METRIC_HELP.parentTopic}>Parent topic</MetricLabel><br />{parentBtn}</p>{features}</Panel>
        <Panel title="Related keywords"><Related keyword={keyword} country={country} limit={5} /></Panel>
      </div>
      <div className={cn("mt-3", bento && "mt-4")}>{serpPanel}</div>
    </div>
  );
}
