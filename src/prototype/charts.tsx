"use client";
import * as React from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fmtCompact, fmtNumber } from "@/lib/utils";

const axis = { tick: { fill: "var(--muted-foreground)", fontSize: 11 }, tickLine: false, axisLine: false } as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

interface TipEntry { name?: string | number; value?: number | string; color?: string }
function Tip({ active, payload, label, format = fmtNumber }: { active?: boolean; payload?: TipEntry[]; label?: string | number; format?: (n: number) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md">
      <div className="mb-0.5 font-medium">{label}</div>
      {payload.map((p) => (
        <div key={String(p.name)} className="flex items-center gap-1.5 tabular">
          <span className="size-2 rounded-full" style={{ background: p.color }} />
          {payload.length > 1 && <span className="text-muted-foreground">{p.name}</span>}
          <span className="ml-auto font-semibold">{format(Number(p.value))}</span>
        </div>
      ))}
    </div>
  );
}

function Frame({ height, children }: { height: number; children: React.ReactElement }) {
  return (
    <div style={{ height }} className="w-full min-w-0">
      <ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer>
    </div>
  );
}

export function MonthlyVolumeChart({ trend, height = 200 }: { trend: number[]; height?: number }) {
  // trend is the last 12 months ending Nov 2026 in mock data
  const data = trend.map((v, i) => ({ month: MONTHS[(i + 0) % 12], volume: v }));
  return (
    <Frame height={height}>
      <BarChart data={data} margin={{ top: 8, right: 4, left: -12, bottom: 0 }} barCategoryGap="22%">
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="2 4" />
        <XAxis dataKey="month" {...axis} interval={0} />
        <YAxis {...axis} tickFormatter={fmtCompact} width={48} />
        <Tooltip cursor={{ fill: "var(--muted)" }} content={<Tip />} />
        <Bar isAnimationActive={false} dataKey="volume" name="Searches" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={28} />
      </BarChart>
    </Frame>
  );
}

export function HistoryChart({ history, height = 220 }: { history: { month: string; volume: number }[]; height?: number }) {
  return (
    <Frame height={height}>
      <AreaChart data={history} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <defs>
          <linearGradient id="histFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.22} />
            <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="2 4" />
        <XAxis dataKey="month" {...axis} minTickGap={40} tickFormatter={(m: string) => m.slice(0, 4)} ticks={history.filter((h) => h.month.endsWith("-01")).map((h) => h.month)} />
        <YAxis {...axis} tickFormatter={fmtCompact} width={48} />
        <Tooltip content={<Tip />} cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 3" }} />
        <Area isAnimationActive={false} type="monotone" dataKey="volume" name="Searches" stroke="var(--chart-1)" strokeWidth={2} fill="url(#histFill)" activeDot={{ r: 4, stroke: "var(--card)", strokeWidth: 2 }} />
      </AreaChart>
    </Frame>
  );
}

/** Seasonal demand: each calendar month's average, indexed to the yearly mean (=100). */
export function SeasonalityChart({ history, height = 200 }: { history: { month: string; volume: number }[]; height?: number }) {
  const sums = Array.from({ length: 12 }, () => ({ total: 0, n: 0 }));
  history.forEach((h) => {
    const m = Number(h.month.slice(5)) - 1;
    sums[m].total += h.volume;
    sums[m].n += 1;
  });
  const avgs = sums.map((s) => (s.n ? s.total / s.n : 0));
  const mean = avgs.reduce((a, b) => a + b, 0) / 12 || 1;
  const data = avgs.map((a, i) => ({ month: MONTHS[i], index: Math.round((a / mean) * 100) }));
  return (
    <Frame height={height}>
      <BarChart data={data} margin={{ top: 8, right: 4, left: -20, bottom: 0 }} barCategoryGap="22%">
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="2 4" />
        <XAxis dataKey="month" {...axis} interval={0} />
        <YAxis {...axis} width={48} domain={[0, "auto"]} />
        <Tooltip cursor={{ fill: "var(--muted)" }} content={<Tip format={(n) => `${n} (100 = average month)`} />} />
        <Bar isAnimationActive={false} dataKey="index" name="Seasonal index" fill="var(--chart-3)" radius={[4, 4, 0, 0]} maxBarSize={28} />
      </BarChart>
    </Frame>
  );
}

/** Horizontal labelled bars in plain HTML — readable at any width, no hover needed. */
export function BarList({ items, color = "var(--chart-1)", format = fmtCompact }: { items: { label: React.ReactNode; value: number; key: string }[]; color?: string; format?: (n: number) => string }) {
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <ul className="grid gap-2">
      {items.map((i) => (
        <li key={i.key} className="grid grid-cols-[minmax(0,7.5rem)_1fr_auto] items-center gap-2 text-sm">
          <span className="truncate">{i.label}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-muted">
            <span className="block h-full rounded-full" style={{ width: `${(i.value / max) * 100}%`, background: color }} />
          </span>
          <span className="tabular text-xs font-medium">{format(i.value)}</span>
        </li>
      ))}
    </ul>
  );
}

export function SegmentBar({ segments }: { segments: { key: string; label: string; value: number; color: string }[] }) {
  const total = segments.reduce((a, b) => a + b.value, 0) || 1;
  return (
    <div>
      <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full">
        {segments.filter((s) => s.value > 0).map((s) => (
          <span key={s.key} title={`${s.label}: ${fmtNumber(s.value)}`} style={{ width: `${(s.value / total) * 100}%`, background: s.color }} className="h-full min-w-1" />
        ))}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
        {segments.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: s.color }} />
            <span className="truncate text-muted-foreground">{s.label}</span>
            <span className="ml-auto tabular font-medium">{Math.round((s.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function MultiLineChart({ data, series, height = 220, format = fmtCompact }: { data: Record<string, number | string>[]; series: { key: string; name: string; color: string }[]; height?: number; format?: (n: number) => string }) {
  return (
    <div>
      {series.length > 1 && (
        <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {series.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span className="h-0.5 w-3 rounded" style={{ background: s.color }} />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      <Frame height={height}>
        <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="2 4" />
          <XAxis dataKey="label" {...axis} minTickGap={28} />
          <YAxis {...axis} tickFormatter={format} width={52} />
          <Tooltip content={<Tip format={format} />} cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 3" }} />
          {series.map((s) => (
            <Line isAnimationActive={false} key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: "var(--card)", strokeWidth: 2 }} />
          ))}
        </LineChart>
      </Frame>
    </div>
  );
}

export function StackedBarChart({ data, series, height = 220 }: { data: Record<string, number | string>[]; series: { key: string; name: string; color: string }[]; height?: number }) {
  return (
    <div>
      <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {series.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ background: s.color }} />
            {s.name}
          </li>
        ))}
      </ul>
      <Frame height={height}>
        <BarChart data={data} margin={{ top: 8, right: 4, left: -12, bottom: 0 }} barCategoryGap="25%">
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="2 4" />
          <XAxis dataKey="label" {...axis} minTickGap={20} />
          <YAxis {...axis} tickFormatter={fmtCompact} width={52} />
          <Tooltip cursor={{ fill: "var(--muted)" }} content={<Tip />} />
          {series.map((s, i) => (
            <Bar isAnimationActive={false} key={s.key} dataKey={s.key} name={s.name} stackId="a" fill={s.color} stroke="var(--card)" strokeWidth={1} radius={i === series.length - 1 ? [4, 4, 0, 0] : 0} maxBarSize={32} />
          ))}
        </BarChart>
      </Frame>
    </div>
  );
}
