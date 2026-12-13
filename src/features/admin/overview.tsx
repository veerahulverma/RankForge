"use client";
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, Skeleton } from "@/components/ui/display";
import { NativeSelect } from "@/components/ui/form";
import { api } from "@/lib/api-client";
import { fmtNumber } from "@/lib/utils";
import { BarList, MultiLineChart, StackedBarChart } from "@/prototype/charts";
import { fmtMoney, LoadError, Section } from "./shared";

interface Stats {
  days: number;
  totals: { users: number; newUsers: number; suspended: number; paidSubscriptions: number; searches: number; providerCalls: number; providerErrors: number; failedJobs: number; failedLogins: number; simulatedRevenueCents: number };
  registrations: { day: string; n: number }[];
  searches: { day: string; n: number }[];
  providerDaily: { day: string; status: string; n: number }[];
  subscriptionsByPlan: { plan: string; n: number }[];
  topKeywords: { keyword: string; n: number }[];
}
const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tabular">{value}</p>
        {note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}
      </CardContent>
    </Card>
  );
}
const Empty = ({ text }: { text: string }) => <p className="py-8 text-center text-sm text-muted-foreground">{text}</p>;

export function Overview() {
  const [days, setDays] = React.useState(30);
  const q = useQuery({ queryKey: ["admin", "stats", days], queryFn: () => api<Stats>("GET", `/admin/stats?days=${days}`) });
  if (q.isError) return <LoadError error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div>;
  const s = q.data;
  const t = s.totals;
  const provider = s.registrations.map(({ day }) => {
    const at = (st: string[]) => s.providerDaily.filter((p) => p.day === day && st.includes(p.status)).reduce((a, b) => a + b.n, 0);
    return { label: dayLabel(day), success: at(["success"]), cache: at(["cache_hit"]), failed: at(["error", "timeout", "rate_limited"]) };
  });
  const errorRate = t.providerCalls ? `${((t.providerErrors / t.providerCalls) * 100).toFixed(1)}%` : "—";
  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-end gap-2">
        <label htmlFor="stats-range" className="text-sm text-muted-foreground">Period</label>
        <NativeSelect id="stats-range" size="sm" className="w-36" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
        </NativeSelect>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Users" value={fmtNumber(t.users)} note={`${fmtNumber(t.newUsers)} new in this period · ${fmtNumber(t.suspended)} suspended or banned`} />
        <Tile label="Keyword searches" value={fmtNumber(t.searches)} note="In this period" />
        <Tile label="Provider calls" value={fmtNumber(t.providerCalls)} note={`${fmtNumber(t.providerErrors)} failed · failure rate ${errorRate}`} />
        <Tile label="Active subscriptions" value={fmtNumber(t.paidSubscriptions)} note="Users on the default plan are not counted" />
        <Tile label="Simulated revenue" value={fmtMoney(t.simulatedRevenueCents)} note="No real payments: billing is simulated" />
        <Tile label="Failed sign-ins" value={fmtNumber(t.failedLogins)} note="In this period" />
        <Tile label="Failed background jobs" value={fmtNumber(t.failedJobs)} note="In this period" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="New registrations" description="Accounts created per day (UTC).">
          <MultiLineChart data={s.registrations.map((r) => ({ label: dayLabel(r.day), n: r.n }))} series={[{ key: "n", name: "Registrations", color: "var(--chart-1)" }]} format={fmtNumber} />
        </Section>
        <Section title="Keyword searches" description="Searches recorded per day (UTC).">
          <MultiLineChart data={s.searches.map((r) => ({ label: dayLabel(r.day), n: r.n }))} series={[{ key: "n", name: "Searches", color: "var(--chart-1)" }]} format={fmtNumber} />
        </Section>
      </div>
      <Section title="Provider calls by outcome" description="Every call to a data provider, including answers served from cache.">
        {t.providerCalls === 0 ? <Empty text="No provider calls in this period." /> : (
          <StackedBarChart data={provider} series={[{ key: "success", name: "Success", color: "var(--chart-1)" }, { key: "failed", name: "Failed", color: "var(--chart-2)" }, { key: "cache", name: "Served from cache", color: "var(--chart-3)" }]} />
        )}
      </Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Most searched keywords" description="By number of searches in this period.">
          {s.topKeywords.length ? <BarList items={s.topKeywords.map((k) => ({ key: k.keyword, label: k.keyword, value: k.n }))} format={fmtNumber} /> : <Empty text="No searches in this period." />}
        </Section>
        <Section title="Subscriptions by plan" description="Active subscriptions right now.">
          {s.subscriptionsByPlan.length ? <BarList items={s.subscriptionsByPlan.map((k) => ({ key: k.plan, label: k.plan, value: k.n }))} format={fmtNumber} /> : <Empty text="Nobody has an active subscription yet." />}
        </Section>
      </div>
    </div>
  );
}
