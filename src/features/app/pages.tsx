"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CircleAlert, FlaskConical, Gauge, Info, KeyRound, ListChecks, MailWarning, SearchX, ShieldAlert, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from "@/components/ui/display";
import { api, ApiError, errorMessage } from "@/lib/api-client";
import { fmtDate, fmtNumber, MISSING } from "@/lib/utils";
import { COUNTRIES } from "@/modules/keyword-research/constants";
import type { DataSource, KeywordRow } from "@/modules/keyword-research/types";
import { SUBSCRIPTION_KEY, UsageCard } from "@/features/billing/plan-usage";
import { HISTORY_KEY } from "./live-app";
import { EmptyState, IntentBadge, MockBadge, PageHeader, useActiveSource } from "@/prototype/bits";
import { useProto } from "@/prototype/context";
import { IdeasScreen, type IdeasLive } from "@/prototype/screens/ideas";
import { decodeView, encodeView, type IdeasView } from "@/modules/keyword-research/view";
import { AddToListSheet, useExport, ViewToolbar } from "@/features/keywords/tools";
import { RecentSearches, SearchForm, SearchScreen } from "@/prototype/screens/search";

export interface Me {
  user: { id: string; email: string; name: string; emailVerified: boolean; twoFactorEnabled: boolean; roles: string[]; permissions: string[] };
  isStaff: boolean;
  profile: { name: string; timezone: string; defaultCountry: string; colorMode: "light" | "dark" | "system" };
}
export const useMe = () => useQuery({ queryKey: ["me"], queryFn: () => api<Me>("GET", "/me") });

function VerifyBanner() {
  const resend = useMutation({ mutationFn: () => api("POST", "/auth/resend-verification") });
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
      <MailWarning className="size-4 shrink-0 text-warning" />
      <span className="min-w-0 flex-1">Confirm your email address using the link we sent you.</span>
      {resend.isSuccess ? <span className="text-good">Email sent</span> : <Button variant="outline" size="sm" disabled={resend.isPending} onClick={() => resend.mutate()}>{resend.isPending ? "Sending…" : "Resend email"}</Button>}
      {resend.isError && <span role="alert" className="w-full text-destructive">{errorMessage(resend.error)}</span>}
    </div>
  );
}

export function DashboardPage() {
  const { go, user } = useProto();
  const me = useMe();
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => api<{ id: string }[]>("GET", "/me/sessions") });
  const first = (user?.name ?? "").split(" ")[0];
  const tools = [
    { label: "Keyword search", desc: "Look up a keyword", icon: KeyRound, on: () => go("search") },
    { label: "Keyword ideas", desc: "Hundreds of ideas from one keyword", icon: ListChecks, on: () => go("ideas") },
  ];
  const twoFa = me.data?.user.twoFactorEnabled;
  return (
    <div>
      <PageHeader title={first ? `Welcome back, ${first}` : "Welcome back"} description="Start a keyword search or pick up where you left off." />
      {me.data && !me.data.user.emailVerified && <VerifyBanner />}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><div className="flex flex-wrap items-center justify-between gap-2"><CardTitle className="text-base">Start a keyword search</CardTitle><MockBadge /></div></CardHeader>
          <CardContent><SearchForm variant="inline" narrow /></CardContent>
        </Card>
        <Card>
          <CardHeader><div><CardTitle className="text-base">Account security</CardTitle><CardDescription className="mt-0.5">Your sign-in protection.</CardDescription></div></CardHeader>
          <CardContent>
            <ul className="grid gap-3 text-sm">
              <li className="flex items-center gap-2.5">
                {twoFa ? <ShieldCheck className="size-4 shrink-0 text-good" /> : <ShieldAlert className="size-4 shrink-0 text-warning" />}
                <span className="min-w-0 flex-1">{me.isLoading ? "Checking…" : twoFa ? "Two-factor authentication is on" : "Two-factor authentication is off"}</span>
              </li>
              <li className="flex items-center gap-2.5 text-muted-foreground"><span className="size-4 shrink-0" /><span>{sessions.data ? `${sessions.data.length} active ${sessions.data.length === 1 ? "session" : "sessions"}` : sessions.isError ? "Sessions unavailable" : "Loading sessions…"}</span></li>
            </ul>
            <Button asChild variant="outline" size="sm" className="mt-4"><Link href="/settings?tab=security">Manage security</Link></Button>
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader><div><CardTitle className="text-base">Recent keyword searches</CardTitle><CardDescription className="mt-0.5">From your search history.</CardDescription></div></CardHeader>
          <CardContent><RecentSearches limit={5} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Tools</CardTitle></CardHeader>
          <CardContent className="grid gap-2">
            {tools.map((t) => (
              <button key={t.label} type="button" onClick={t.on} className="flex min-h-14 items-center gap-3 rounded-md border p-3 text-left hover:bg-muted">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground"><t.icon className="size-4" /></span>
                <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{t.label}</span><span className="block truncate text-xs text-muted-foreground">{t.desc}</span></span>
                <ArrowRight className="size-4 text-muted-foreground" />
              </button>
            ))}
          </CardContent>
        </Card>
        <UsageCard className="lg:col-span-3" />
      </div>
    </div>
  );
}

export function KeywordSearchPage() {
  return <SearchScreen />;
}

interface Dataset { rows: KeywordRow[]; source: DataSource; cached: boolean; fetchedAt: string; available: number; cap: number | null }
/** One server request per keyword + country; the server records the search and hides where the data comes from. */
function useIdeas(keyword: string, country: string, enabled: boolean) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ["kw-ideas", keyword, country],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Dataset> => {
      const res = await fetch(`/api/v1/keywords/ideas/dataset?q=${encodeURIComponent(keyword)}&country=${country}`, { credentials: "same-origin" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json) throw new ApiError(res.status, json?.error?.code ?? "internal_error", json?.error?.message ?? "Something went wrong. Please try again.", json?.error?.details ?? {}, Number(res.headers.get("Retry-After")) || undefined);
      qc.invalidateQueries({ queryKey: HISTORY_KEY });
      qc.invalidateQueries({ queryKey: SUBSCRIPTION_KEY });
      return { rows: json.data, source: json.meta.source, cached: json.meta.cached, fetchedAt: json.meta.fetchedAt, available: json.meta.available ?? json.data.length, cap: json.meta.cap ?? null };
    },
  });
}

/** Shown when the plan's per-search cap hid some of the ideas that were found. */
function CapNote({ data }: { data: Dataset }) {
  if (data.cap === null || data.available <= data.rows.length) return null;
  return (
    <p role="status" className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-warning/40 bg-warning/10 p-2.5 text-sm">
      <span>Showing the first {fmtNumber(data.rows.length)} of {fmtNumber(data.available)} ideas found. Your plan shows up to {fmtNumber(data.cap)} per search.</span>
      <Link href="/settings?tab=plan" className="font-medium text-link hover:underline">See plans</Link>
    </p>
  );
}
function SourceNote({ data }: { data: Dataset }) {
  return <><CapNote data={data} /><SourceLine data={data} /></>;
}
function SourceLine({ data }: { data: Dataset }) {
  if (data.source.isMock) {
    return (
      <p role="status" className="mb-4 flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-2.5 text-sm">
        <FlaskConical className="mt-0.5 size-4 shrink-0 text-warning" />
        <span><strong className="font-semibold">Sample data.</strong> Live keyword data is unavailable right now, so these rows and their numbers are generated samples, not real search data.</span>
      </p>
    );
  }
  const has = (pick: (r: KeywordRow) => unknown) => data.rows.some((r) => pick(r) != null);
  const missing = [["search volume", has((r) => r.volume)], ["difficulty", has((r) => r.difficulty)], ["CPC", has((r) => r.cpc)], ["trend", has((r) => r.trendChange)]].filter((m) => !m[1]).map((m) => m[0] as string);
  return (
    <p className="mb-4 flex items-start gap-2 rounded-md border bg-muted/50 p-2.5 text-sm text-muted-foreground">
      <Info className="mt-0.5 size-4 shrink-0" />
      <span>Live keyword ideas, updated {fmtDate(data.fetchedAt)}.{missing.length > 0 && ` ${missing.join(", ").replace(/^./, (c) => c.toUpperCase())} ${missing.length === 1 ? "is" : "are"} not available from the current data source and show as “${MISSING}”.`} Intent is an estimate from the wording.</span>
    </p>
  );
}
function LoadFailed({ error, retry }: { error: unknown; retry: () => void }) {
  if (error instanceof ApiError && error.code === "limit_exceeded") {
    const resets = (error.details as Record<string, unknown>).resetsAt;
    const when = typeof resets === "string" ? ` Your allowance resets on ${new Date(resets).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.` : "";
    return <EmptyState icon={<Gauge className="size-5" />} title="You have reached your plan limit" body={`${error.message}${when} Searches you already ran today can still be opened.`} action={<Button asChild><Link href="/settings?tab=plan">See plans</Link></Button>} />;
  }
  return <EmptyState icon={<CircleAlert className="size-5" />} title="Keyword data could not be loaded" body={errorMessage(error)} action={<Button variant="outline" onClick={retry}>Try again</Button>} />;
}

/** Overview and ideas need a keyword in the URL; without one, send the user to the search form. */
function useRequireKeyword() {
  const { keyword } = useProto();
  const router = useRouter();
  const pathname = usePathname();
  const inUrl = !!useSearchParams().get("q");
  React.useEffect(() => {
    if (!inUrl) router.replace(keyword ? `${pathname}?q=${encodeURIComponent(keyword)}` : "/keywords");
  }, [inUrl, keyword, pathname, router]);
  return inUrl && !!keyword;
}

export function KeywordIdeasPage() {
  const { keyword, country } = useProto();
  const ok = useRequireKeyword();
  const q = useIdeas(keyword, country, ok);
  const params = useSearchParams();
  const [toList, setToList] = React.useState<string[] | null>(null);
  useActiveSource(q.data?.source);
  const exp = useExport();
  const startExport = exp.start;
  // The view lives in the URL, so a copied link opens the same idea type, filters and sort.
  const live = React.useMemo<IdeasLive>(() => ({
    initialView: decodeView(new URLSearchParams(params.toString())),
    onViewChange: (view: IdeasView) => {
      const next = encodeView(view, new URLSearchParams(window.location.search)).toString();
      if (next !== window.location.search.slice(1)) window.history.replaceState(null, "", `${window.location.pathname}?${next}`);
    },
    toolbar: (ctx) => <ViewToolbar {...ctx} />,
    addToList: (keywords) => setToList(keywords),
    exportFile: (format, view, keywords) => startExport(format, { type: "ideas", q: keyword, country, view, keywords }),
    exportsHref: "/keywords/exports",
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [keyword, country]);
  if (!ok) return null;
  if (q.isError) return <LoadFailed error={q.error} retry={() => q.refetch()} />;
  return (
    <>
      {q.data && <SourceNote data={q.data} />}
      <IdeasScreen key={`${keyword}:${country}`} live={live} data={{ rows: q.data?.rows ?? [], source: q.data?.source ?? PENDING_SOURCE, loading: q.isPending }} />
      <AddToListSheet keywords={toList} seed={keyword} country={country} onClose={() => setToList(null)} />
      {exp.node}
    </>
  );
}
const PENDING_SOURCE: DataSource = { providerId: "pending", providerName: "", isMock: false, difficultyDefinition: "", currency: "USD" };

function Stat({ label, value, note }: { label: string; value: React.ReactNode; note?: string }) {
  return (
    <Card><CardContent className="p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular">{value}</p>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
    </CardContent></Card>
  );
}
function KeywordList({ title, description, rows, empty }: { title: string; description: string; rows: KeywordRow[]; empty: string }) {
  const { go } = useProto();
  return (
    <Card>
      <CardHeader><div><CardTitle className="text-base">{title}</CardTitle><CardDescription className="mt-0.5">{description}</CardDescription></div></CardHeader>
      <CardContent>
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : (
          <ul className="divide-y">
            {rows.map((r) => (
              <li key={r.id} className="flex min-h-11 items-center gap-2 py-1.5">
                <button type="button" className="min-w-0 flex-1 truncate text-left text-sm font-medium text-link hover:underline" onClick={() => go("overview", { keyword: r.keyword })}>{r.keyword}</button>
                <IntentBadge intent={r.intent} />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export function KeywordOverviewPage() {
  const { keyword, country, go } = useProto();
  const ok = useRequireKeyword();
  const q = useIdeas(keyword, country, ok);
  useActiveSource(q.data?.source);
  if (!ok) return null;
  if (q.isError) return <LoadFailed error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <div className="grid gap-4"><Skeleton className="h-16" /><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div><Skeleton className="h-64" /></div>;
  const { rows, source } = q.data;
  const self = rows.find((r) => r.keyword === keyword);
  const others = rows.filter((r) => r.keyword !== keyword);
  const questions = others.filter((r) => r.isQuestion);
  // Metrics are shown whenever the source that answered provides them; nothing here depends on which source it was.
  const unavailable = "Not available from the current data source";
  const sample = source.isMock ? "Generated sample value" : undefined;
  const kdCpc = self && (self.difficulty != null || self.cpc != null) ? `${self.difficulty ?? MISSING} · ${self.cpc != null ? new Intl.NumberFormat("en-US", { style: "currency", currency: source.currency || "USD" }).format(self.cpc) : MISSING}` : null;
  const intents = (["informational", "commercial", "transactional", "navigational"] as const).map((i) => ({ intent: i, count: rows.filter((r) => r.intent === i).length }));
  return (
    <div>
      <PageHeader
        title={keyword}
        description={<span className="inline-flex flex-wrap items-center gap-2">{COUNTRIES.find((c) => c.code === country)?.name ?? country} <MockBadge />{self && <IntentBadge intent={self.intent} full />}</span>}
        actions={<Button onClick={() => go("ideas")}>View all {fmtNumber(rows.length)} ideas<ArrowRight /></Button>}
      />
      <SourceNote data={q.data} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Keyword ideas found" value={fmtNumber(rows.length)} note={source.isMock ? "Generated sample ideas" : "Live suggestions for this keyword"} />
        <Stat label="Questions people ask" value={fmtNumber(questions.length)} note="Ideas phrased as a question" />
        <Stat label="Search volume" value={self?.volume != null ? fmtNumber(self.volume) : MISSING} note={self?.volume != null ? sample ?? "Average monthly searches" : unavailable} />
        <Stat label="Keyword difficulty · CPC" value={kdCpc ?? MISSING} note={kdCpc ? sample : unavailable} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <KeywordList title="Top suggestions" description={source.isMock ? "Generated sample ideas." : "In the order the search engine offers them."} rows={others.slice(0, 10)} empty="No suggestions were found for this keyword." />
        <KeywordList title="Questions" description="What people ask about this topic." rows={questions.slice(0, 10)} empty="No questions were found for this keyword." />
        <Card>
          <CardHeader><div><CardTitle className="text-base">Estimated intent of the ideas</CardTitle><CardDescription className="mt-0.5">Our estimate from the wording, not provider data.</CardDescription></div></CardHeader>
          <CardContent>
            <ul className="grid gap-3">
              {intents.map((i) => (
                <li key={i.intent} className="flex items-center gap-3 text-sm">
                  <IntentBadge intent={i.intent} full />
                  <span className="ml-auto tabular font-medium">{fmtNumber(i.count)}</span>
                  <span className="w-12 text-right tabular text-muted-foreground">{rows.length ? Math.round((i.count / rows.length) * 100) : 0}%</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
      <Card className="mt-4">
        <CardHeader><div><CardTitle className="text-base">Search results (SERP)</CardTitle><CardDescription className="mt-0.5">Top ranking pages for this keyword.</CardDescription></div></CardHeader>
        <CardContent><EmptyState icon={<SearchX className="size-5" />} title="Search results are not available yet" body="No search-results data source is connected. Ranking pages, their authority and SERP features will appear here once one is added." /></CardContent>
      </Card>
    </div>
  );
}
