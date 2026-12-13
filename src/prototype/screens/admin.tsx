"use client";
import * as React from "react";
import { ShieldCheck } from "lucide-react";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/display";
import { adminData, type AdminRange } from "@/modules/prototype-data";
import { cn, fmtCompact, fmtNumber } from "@/lib/utils";
import { MockBadge, PageHeader, TrendDelta } from "../bits";
import { BarList, MultiLineChart, StackedBarChart } from "../charts";
import { useProto } from "../context";

function Panel({ title, description, children, className, flush }: { title: string; description?: string; children: React.ReactNode; className?: string; flush?: boolean }) {
  return (
    <Card className={cn("min-w-0 overflow-hidden", className)}>
      <CardHeader className={flush ? "pb-(--card-pad)" : undefined}><div><CardTitle>{title}</CardTitle>{description && <CardDescription className="mt-0.5">{description}</CardDescription>}</div></CardHeader>
      {flush ? <div className="border-t">{children}</div> : <CardContent>{children}</CardContent>}
    </Card>
  );
}
const money = (n: number) => `$${fmtCompact(n)}`;

export function AdminScreen() {
  const { theme } = useProto();
  const strip = theme.layout.dashboard === "strip";
  const [range, setRange] = React.useState<AdminRange>(30);
  const d = React.useMemo(() => adminData(range), [range]);
  // thin out x labels on long ranges
  const days = d.days;

  return (
    <div>
      <PageHeader
        title={<span className="inline-flex items-center gap-2"><ShieldCheck className="size-5 text-primary" />Admin dashboard</span>}
        description={<span className="inline-flex flex-wrap items-center gap-2">Platform health, revenue and API consumption. <MockBadge /></span>}
        actions={
          <div role="radiogroup" aria-label="Date range" className="inline-flex rounded-md border bg-card p-0.5">
            {([7, 30, 90] as const).map((r) => (
              <button key={r} type="button" role="radio" aria-checked={range === r} onClick={() => setRange(r)} className={cn("h-(--control-h-sm) rounded-sm px-3 text-sm font-medium", range === r ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
                {r} days
              </button>
            ))}
          </div>
        }
      />
      <div className={cn("grid grid-cols-2 lg:grid-cols-4", strip ? "border-l border-t" : "gap-3")}>
        {d.kpis.map((k) => (
          <div key={k.label} className={cn("min-w-0 bg-card p-3 md:p-4", strip ? "border-b border-r" : "rounded-lg border shadow-card")}>
            <p className="truncate text-xs font-medium text-muted-foreground">{k.label}</p>
            <p className="mt-1 truncate text-xl font-semibold tabular md:text-2xl">{k.format === "$" ? money(k.value) : fmtCompact(k.value)}</p>
            <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground"><TrendDelta value={k.delta} /> vs previous period</p>
          </div>
        ))}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border bg-card p-3 text-sm sm:grid-cols-4">
        {[["Expired subscriptions", d.secondary.expired], ["Suspended accounts", d.secondary.suspended], ["Keyword searches", d.secondary.searches], ["Exports", d.secondary.exports]].map(([l, v]) => (
          <div key={l as string} className="min-w-0"><dt className="truncate text-xs text-muted-foreground">{l}</dt><dd className="font-semibold tabular">{fmtNumber(v as number)}</dd></div>
        ))}
      </dl>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Revenue" description={`Daily revenue, last ${range} days`}>
          <MultiLineChart data={days} series={[{ key: "revenue", name: "Revenue", color: "var(--chart-1)" }]} format={money} />
        </Panel>
        <Panel title="API requests by provider" description="Stacked daily requests">
          <StackedBarChart data={days} series={[{ key: "mock", name: "Mock Provider", color: "var(--chart-1)" }, { key: "simA", name: "Simulated A", color: "var(--chart-2)" }, { key: "simB", name: "Simulated B", color: "var(--chart-3)" }]} />
        </Panel>
        <Panel title="Registrations and activity" description="New sign-ups per day">
          <MultiLineChart data={days} series={[{ key: "registrations", name: "Registrations", color: "var(--chart-1)" }, { key: "exports", name: "Exports", color: "var(--chart-2)" }]} format={fmtCompact} />
        </Panel>
        <Panel title="Most used tools" description="Requests in the selected period"><BarList items={d.tools} format={fmtNumber} /></Panel>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Panel className="lg:col-span-2" title="Provider health" description="Live status of data providers and fallback rate" flush>
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full min-w-[36rem] text-sm">
              <thead><tr className="border-b bg-muted text-xs">{["Provider", "Status", "Avg. latency", "Success", "Quota used", "Fallback rate"].map((h, i) => <th key={h} className={cn("whitespace-nowrap px-3 py-2 font-semibold", i > 1 ? "text-right" : "text-left")}>{h}</th>)}</tr></thead>
              <tbody>
                {d.providers.map((p) => (
                  <tr key={p.name} className="border-b last:border-b-0">
                    <td className="px-3 py-2.5 font-medium">{p.name}</td>
                    <td className="px-3 py-2.5"><Badge tone={p.tone}>{p.status}</Badge></td>
                    <td className="px-3 py-2.5 text-right tabular">{p.latency ? `${p.latency} ms` : "—"}</td>
                    <td className="px-3 py-2.5 text-right tabular">{p.success}%</td>
                    <td className="px-3 py-2.5 text-right tabular">{p.quota}%</td>
                    <td className="px-3 py-2.5 text-right tabular">{p.fallback}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="System health">
          <ul className="grid gap-2.5 text-sm">{d.system.map((s) => <li key={s.name} className="flex items-center justify-between gap-2"><span className="font-medium">{s.name}</span><Badge tone={s.tone}>{s.status}</Badge></li>)}</ul>
        </Panel>
      </div>
      <Panel className="mt-4" title="Recent activity" description="Latest administrator and system events">
        <ul className="divide-y text-sm">{d.activity.map((a) => <li key={a.what} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2"><span className="min-w-0 flex-1">{a.what}</span><span className="text-xs text-muted-foreground">{a.who} · {a.when}</span></li>)}</ul>
      </Panel>
    </div>
  );
}
