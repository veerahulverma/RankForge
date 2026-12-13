"use client";
import * as React from "react";
import { ArrowRight, Bell, CalendarClock, Coins, Download, FolderOpen, KeyRound, ListChecks, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Progress } from "@/components/ui/display";
import { Hint } from "@/components/ui/overlays";
import { ACCOUNT } from "@/modules/prototype-data";
import { cn, fmtDate, fmtNumber } from "@/lib/utils";
import { MockBadge, PageHeader } from "../bits";
import { useProto } from "../context";
import { RecentSearches, SearchForm } from "./search";

function Section({ title, description, action, children, className }: { title: string; description?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <Card className={cn("min-w-0", className)}>
      <CardHeader><div><CardTitle>{title}</CardTitle>{description && <CardDescription className="mt-0.5">{description}</CardDescription>}</div>{action}</CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function Usage({ compact }: { compact?: boolean }) {
  return (
    <ul className={cn("grid gap-4", !compact && "sm:grid-cols-2")}>
      {ACCOUNT.limits.map((l) => {
        const pct = (l.used / l.total) * 100;
        return (
          <li key={l.id} className="min-w-0">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="truncate font-medium">{l.label}</span>
              <span className="shrink-0 tabular text-muted-foreground"><b className="text-foreground">{fmtNumber(l.used)}</b> / {fmtNumber(l.total)}</span>
            </div>
            <Progress className="mt-1.5" label={`${l.label} used`} value={pct} tone={pct >= 90 ? "critical" : pct >= 70 ? "warning" : "primary"} />
            <p className="mt-1 text-xs text-muted-foreground">{fmtNumber(l.total - l.used)} left {l.period} · {l.resets}</p>
          </li>
        );
      })}
    </ul>
  );
}

function Lists() {
  return (
    <ul className="divide-y text-sm">
      {ACCOUNT.lists.map((l) => (
        <li key={l.name} className="flex min-h-10 items-center gap-2 py-1.5">
          <FolderOpen className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate font-medium">{l.name}</span>
          <span className="shrink-0 tabular text-xs text-muted-foreground">{l.keywords} keywords</span>
        </li>
      ))}
    </ul>
  );
}
function Exports() {
  return (
    <ul className="divide-y text-sm">
      {ACCOUNT.exports.map((e) => (
        <li key={e.name} className="flex min-h-10 items-center gap-2 py-1.5">
          <Download className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate font-medium">{e.name}</span>
          <span className="hidden shrink-0 tabular text-xs text-muted-foreground sm:inline">{fmtNumber(e.rows)} rows</span>
          <Badge tone={e.status === "Ready" ? "good" : "muted"}>{e.status}</Badge>
        </li>
      ))}
    </ul>
  );
}
function Notifications() {
  return (
    <ul className="grid gap-2.5 text-sm">
      {ACCOUNT.notifications.map((n) => (
        <li key={n.title} className="flex items-start gap-2.5">
          <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.tone === "warning" ? "bg-warning" : n.tone === "good" ? "bg-good" : "bg-muted-foreground")} />
          <span className="min-w-0 flex-1">{n.title}<span className="block text-xs text-muted-foreground">{n.when}</span></span>
        </li>
      ))}
    </ul>
  );
}
function PlanSummary({ row }: { row?: boolean }) {
  return (
    <div className={cn("grid gap-3", row && "sm:grid-cols-3")}>
      {[
        { icon: Sparkles, label: "Current plan", value: `${ACCOUNT.plan} · ${ACCOUNT.price}` },
        { icon: CalendarClock, label: "Renews", value: fmtDate(ACCOUNT.renews) },
        { icon: Coins, label: "Credits available", value: fmtNumber(ACCOUNT.credits) },
      ].map((s) => (
        <div key={s.label} className="flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground"><s.icon className="size-4" /></span>
          <div className="min-w-0"><p className="text-xs text-muted-foreground">{s.label}</p><p className="truncate text-sm font-semibold">{s.value}</p></div>
        </div>
      ))}
    </div>
  );
}
const upgrade = <Hint text="Billing is simulated in Phase 1 and is built with the admin panel (Stage 4)."><span><Button variant="outline" size="sm" disabled>Upgrade plan</Button></span></Hint>;

function Tools() {
  const { go } = useProto();
  const tools = [
    { label: "Keyword search", desc: "Analyse one or many keywords", icon: KeyRound, on: () => go("search") },
    { label: "Keyword ideas", desc: "Thousands of ideas from a seed", icon: ListChecks, on: () => go("ideas") },
  ];
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {tools.map((t) => (
        <button key={t.label} type="button" onClick={t.on} className="flex min-h-14 items-center gap-3 rounded-md border p-3 text-left hover:bg-muted">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground"><t.icon className="size-4" /></span>
          <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{t.label}</span><span className="block truncate text-xs text-muted-foreground">{t.desc}</span></span>
          <ArrowRight className="size-4 text-muted-foreground" />
        </button>
      ))}
    </div>
  );
}

export function DashboardScreen() {
  const { theme, go } = useProto();
  const v = theme.layout.dashboard;
  const first = ACCOUNT.name.split(" ")[0];
  const recent = <Section title="Recent keyword searches" action={<Button variant="link" size="sm" onClick={() => go("search")}>New search</Button>}><RecentSearches limit={5} /></Section>;
  const lists = <Section title="Saved keyword lists" description="Sample data · lists arrive in Stage 6"><Lists /></Section>;
  const exportsS = <Section title="Recent exports"><Exports /></Section>;
  const notif = <Section title="Notifications" action={<Bell className="size-4 text-muted-foreground" />}><Notifications /></Section>;

  if (v === "guided") {
    return (
      <div className="mx-auto max-w-4xl">
        <div className="py-4 text-center md:py-8">
          <h1 className="text-2xl font-extrabold tracking-tight md:text-4xl">Hi {first}, what do you want to rank for?</h1>
          <p className="mt-2 text-muted-foreground">Type a topic to see how popular it is and how hard it is to rank.</p>
          <div className="mt-2 flex justify-center"><MockBadge /></div>
        </div>
        <Card><CardContent><SearchForm variant="hero" /></CardContent></Card>
        <ol className="mt-5 grid gap-3 sm:grid-cols-3">
          {[["1", "Search a topic", "Start with a word or two."], ["2", "Pick easy keywords", "Use the “Easy to rank” filter."], ["3", "Save and export", "Download your list as a spreadsheet."]].map(([n, t, d]) => (
            <li key={n} className="flex gap-3 rounded-lg border bg-card p-4"><span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">{n}</span><span><b className="block text-sm">{t}</b><span className="text-sm text-muted-foreground">{d}</span></span></li>
          ))}
        </ol>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <Section title="Your plan and what's left" action={upgrade}><PlanSummary /><div className="mt-5"><Usage compact /></div></Section>
          <div className="grid content-start gap-4">{recent}{notif}</div>
          {lists}{exportsS}
        </div>
      </div>
    );
  }

  if (v === "strip") {
    return (
      <div>
        <PageHeader title="Dashboard" description={<span className="inline-flex items-center gap-2">{ACCOUNT.plan} plan · renews {fmtDate(ACCOUNT.renews)} · {fmtNumber(ACCOUNT.credits)} credits <MockBadge /></span>} actions={upgrade} />
        <div className="border bg-card p-3"><SearchForm variant="inline" /></div>
        <div className="mt-4 grid grid-cols-2 border-l border-t lg:grid-cols-4">
          {ACCOUNT.limits.map((l) => {
            const pct = (l.used / l.total) * 100;
            return (
              <div key={l.id} className="min-w-0 border-b border-r bg-card p-3">
                <p className="truncate text-xs font-medium text-muted-foreground">{l.label} · {l.period}</p>
                <p className="mt-1 text-lg font-semibold tabular">{fmtNumber(l.used)} <span className="text-sm font-normal text-muted-foreground">/ {fmtNumber(l.total)}</span></p>
                <Progress className="mt-1.5 h-1.5" label={`${l.label} used`} value={pct} tone={pct >= 90 ? "critical" : pct >= 70 ? "warning" : "primary"} />
                <p className="mt-1 truncate text-xs text-muted-foreground">{l.resets}</p>
              </div>
            );
          })}
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-3">{recent}{lists}{exportsS}</div>
        <div className="mt-4 grid gap-4 lg:grid-cols-3"><div className="lg:col-span-2"><Section title="Available tools"><Tools /></Section></div>{notif}</div>
      </div>
    );
  }

  const hero = (
    <Card className={cn("mb-4", v === "verdict" && "border-primary/30 bg-linear-to-br from-accent to-card")}>
      <CardContent className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">Start a keyword search</h2><MockBadge /></div>
        <SearchForm variant="inline" />
      </CardContent>
    </Card>
  );
  return (
    <div>
      <PageHeader title={`Welcome back, ${first}`} description="Your subscription, usage and recent work at a glance." actions={upgrade} />
      {v !== "cards" && hero}
      <div className={cn("grid gap-4 lg:grid-cols-3", v === "bento" && "gap-5")}>
        <Section className="lg:col-span-2" title="Usage this period" description="Limits are enforced on the server; this view mirrors them."><div className="mb-5 border-b pb-5"><PlanSummary row /></div><Usage /></Section>
        <div className="grid content-start gap-4">{v === "cards" && <Section title="Quick search"><SearchForm variant="inline" narrow /></Section>}{notif}</div>
        {recent}{lists}{exportsS}
        <Section className="lg:col-span-3" title="Available tools" description="More tools appear here as modules ship."><Tools /></Section>
      </div>
    </div>
  );
}
