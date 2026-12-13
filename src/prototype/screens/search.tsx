"use client";
import * as React from "react";
import { ArrowRight, Clock, Lightbulb, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/form";
import { Card, CardContent } from "@/components/ui/display";
import { Hint, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlays";
import { COUNTRIES, LANGUAGES, SEARCH_ENGINES } from "@/modules/keyword-research/constants";
import { cn } from "@/lib/utils";
import { CountrySelect, EmptyState, MockBadge, PageHeader } from "../bits";
import { useProto } from "../context";

const EXAMPLES = ["email marketing", "running shoes", "crm software", "meal prep", "standing desk"];

export function SearchForm({ variant = "card", autoFocus, narrow }: { variant?: "card" | "hero" | "inline"; autoFocus?: boolean; narrow?: boolean }) {
  const { go, country, setCountry, keyword, liveData } = useProto();
  const [single, setSingle] = React.useState("");
  const [multi, setMulti] = React.useState("");
  const [error, setError] = React.useState<string>();
  const [engine, setEngine] = React.useState("google");
  const big = variant === "hero";
  const size = big ? "lg" : "default";

  const submit = (raw: string) => {
    const list = raw.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
    if (!list.length) return setError("Enter at least one keyword.");
    if (list.some((k) => k.length > 80)) return setError("Keywords must be 80 characters or fewer.");
    if (list.length > 100) return setError("You can analyse up to 100 keywords at once.");
    setError(undefined);
    // Prototype: multiple keywords open the first one. Bulk analysis is part of Stage 6.
    go(list.length > 1 ? "ideas" : "overview", { keyword: list[0] });
  };

  // The real app only offers what the server acts on. Language, engine and device are not selectable yet.
  const options = liveData ? (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <CountrySelect value={country} onChange={setCountry} size={size} className="w-full sm:w-56" />
      <span className="text-xs text-muted-foreground">Google · English</span>
    </div>
  ) : (
    <div className={cn("grid gap-2", variant === "inline" && !narrow ? "grid-cols-2 xl:flex" : narrow ? "grid-cols-2" : "grid-cols-2 lg:grid-cols-4")}>
      <CountrySelect value={country} onChange={setCountry} size={size} className={variant === "inline" && !narrow ? "xl:w-44" : undefined} />
      <NativeSelect aria-label="Language" size={size} defaultValue="English" className={variant === "inline" && !narrow ? "xl:w-32" : undefined}>
        {LANGUAGES.map((l) => <option key={l}>{l}</option>)}
      </NativeSelect>
      <NativeSelect aria-label="Search engine" size={size} value={engine} onChange={(e) => setEngine(e.target.value)} className={variant === "inline" && !narrow ? "xl:w-36" : undefined}>
        {SEARCH_ENGINES.map((s) => <option key={s.id} value={s.id} disabled={!s.available}>{s.name}{s.available ? "" : " (no provider yet)"}</option>)}
      </NativeSelect>
      <NativeSelect aria-label="Device" size={size} defaultValue="desktop" className={variant === "inline" && !narrow ? "xl:w-32" : undefined}>
        <option value="desktop">Desktop</option>
        <option value="mobile">Mobile</option>
      </NativeSelect>
    </div>
  );
  const singleRow = (
    <form className={cn("flex gap-2", variant !== "inline" && "flex-col sm:flex-row")} onSubmit={(e) => { e.preventDefault(); submit(single); }}>
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input autoFocus={autoFocus} aria-label="Keyword" aria-invalid={!!error} size={size} className="pl-9" placeholder={big ? "Type a topic, like “running shoes”" : `Enter a keyword, e.g. ${keyword || "email marketing"}`} value={single} onChange={(e) => setSingle(e.target.value)} />
      </div>
      <Button type="submit" size={size}>Search<ArrowRight /></Button>
    </form>
  );

  if (variant === "inline") {
    return (
      <div className="grid gap-2">
        <div className={cn("grid gap-2", !narrow && "xl:grid-cols-[1fr_auto]")}>{singleRow}{options}</div>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      </div>
    );
  }
  if (liveData) {
    return (
      <div className="grid min-w-0 gap-3 *:min-w-0">
        {singleRow}
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        {options}
      </div>
    );
  }
  return (
    <div className="grid min-w-0 gap-3 *:min-w-0">
      <Tabs defaultValue="single">
        <TabsList><TabsTrigger value="single">Single keyword</TabsTrigger><TabsTrigger value="multi">Multiple keywords</TabsTrigger></TabsList>
        <TabsContent value="single" className="pt-3">{singleRow}</TabsContent>
        <TabsContent value="multi" className="pt-3">
          <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); submit(multi); }}>
            <Textarea aria-label="Keywords, one per line" aria-invalid={!!error} placeholder={"One keyword per line or comma-separated\nemail marketing\nnewsletter software"} value={multi} onChange={(e) => setMulti(e.target.value)} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">{multi.split(/[\n,]/).filter((s) => s.trim()).length} / 100 keywords<Hint text="In this prototype, a multi-keyword search opens ideas for the first keyword. Full bulk analysis is part of the Keyword Research build (Stage 6)." /></span>
              <Button type="submit" size={size}>Analyse keywords<ArrowRight /></Button>
            </div>
          </form>
        </TabsContent>
      </Tabs>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {options}
    </div>
  );
}

export function RecentSearches({ limit = 6 }: { limit?: number }) {
  const { recent, clearRecent, go, setCountry } = useProto();
  if (!recent.length) return <EmptyState icon={<Clock className="size-5" />} title="No recent searches" body="Keywords you look up will appear here so you can reopen them in one click." />;
  return (
    <div>
      <ul className="divide-y">
        {recent.slice(0, limit).map((s) => {
          const c = COUNTRIES.find((x) => x.code === s.country);
          return (
            <li key={`${s.keyword}-${s.country}`}>
              <button type="button" onClick={() => { setCountry(s.country); go("overview", { keyword: s.keyword }); }} className="flex min-h-10 w-full items-center gap-2 py-1.5 text-left text-sm hover:text-primary">
                <Clock className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate font-medium">{s.keyword}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{c?.flag} {c?.code}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <Button variant="ghost" size="sm" className="mt-2 text-muted-foreground" onClick={clearRecent}><Trash2 />Clear history</Button>
    </div>
  );
}

function Examples() {
  const { go } = useProto();
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-sm">
      <span className="text-muted-foreground">Try:</span>
      {EXAMPLES.map((e) => (
        <button key={e} type="button" onClick={() => go("overview", { keyword: e })} className="min-h-8 rounded-full border bg-card px-3 text-xs font-medium hover:bg-muted">{e}</button>
      ))}
    </div>
  );
}

export function SearchScreen() {
  const { theme, liveData } = useProto();
  const v = theme.layout.overview;
  const recentCard = (
    <Card><CardContent><h2 className="mb-2 text-sm font-semibold">Recent searches</h2><RecentSearches /></CardContent></Card>
  );
  const tips = (
    <Card><CardContent>
      <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold"><Lightbulb className="size-4 text-warning" />How to pick a seed keyword</h2>
      <ul className="grid list-disc gap-1.5 pl-5 text-sm text-muted-foreground">
        <li>Start broad (1–2 words) — the tool expands it into hundreds of ideas.</li>
        <li>Use the words your customers use, not internal jargon.</li>
        <li>Pick the country you want to rank in; results differ per country.</li>
      </ul>
    </CardContent></Card>
  );

  if (v === "strip") {
    return (
      <div>
        <PageHeader title="Keywords Explorer" description={<span className="inline-flex items-center gap-2">{liveData ? "Enter a keyword" : "Enter up to 100 keywords"} <MockBadge /></span>} />
        <div className="border bg-card p-3"><SearchForm variant="inline" autoFocus /></div>
        <div className="mt-3"><Examples /></div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">{recentCard}{tips}</div>
      </div>
    );
  }
  if (v === "guided" || v === "bento") {
    return (
      <div className="mx-auto max-w-3xl">
        <div className={cn("py-6 text-center md:py-10", v === "bento" && "md:py-14")}>
          <h1 className="text-2xl font-bold tracking-tight md:text-4xl">{v === "guided" ? "What do you want to rank for?" : "Research any keyword"}</h1>
          <p className="mx-auto mt-2 max-w-xl text-muted-foreground">{v === "guided" ? "Type a topic and we will show how many people search for it, how hard it is to rank, and hundreds of related ideas." : "Volume, difficulty, intent and thousands of ideas from one seed."}</p>
          <div className="mt-2 flex justify-center"><MockBadge /></div>
        </div>
        <Card><CardContent><SearchForm variant="hero" autoFocus /></CardContent></Card>
        <div className="mt-4 flex justify-center"><Examples /></div>
        <div className="mt-6 grid gap-4 md:grid-cols-2">{recentCard}{tips}</div>
      </div>
    );
  }
  return (
    <div>
      <PageHeader title="Keyword search" description={<span className="inline-flex items-center gap-2">Analyse a keyword or discover new ideas from a seed. <MockBadge /></span>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2"><CardContent className="grid gap-4 *:min-w-0"><SearchForm autoFocus /><Examples /></CardContent></Card>
        <div className="grid content-start gap-4">{recentCard}{tips}</div>
      </div>
    </div>
  );
}

export { Field };
