"use client";
import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, FlaskConical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Progress, Skeleton } from "@/components/ui/display";
import { api, errorMessage } from "@/lib/api-client";
import { ConfirmButton } from "@/components/ui/confirm";
import { fmtLimit, fmtMoney } from "@/lib/utils";
import { cn, fmtDate } from "@/lib/utils";

export interface UsageItem { key: string; name: string; description: string | null; unit: string; period: string; limit: number | null; used: number; remaining: number | null; resetsAt: string | null; source: string }
interface PlanInfo { slug: string; name: string; description: string | null; priceCents: number; currency: string; billingCycle: string }
interface Subscription {
  plan: PlanInfo | null; isDefault: boolean; periodEnd: string | null; cancelAtPeriodEnd: boolean; billingSimulated: boolean; usage: UsageItem[];
  invoices: { number: string; status: string; totalCents: number; currency: string; createdAt: string }[];
}
interface PublicPlan extends PlanInfo { limits: Record<string, number | null> }

export const SUBSCRIPTION_KEY = ["subscription"];
export const useSubscription = () => useQuery({ queryKey: SUBSCRIPTION_KEY, staleTime: 0, queryFn: () => api<Subscription>("GET", "/me/subscription") });

const price = (p: PlanInfo) => (p.priceCents === 0 ? "Free" : `${fmtMoney(p.priceCents, p.currency)}${p.billingCycle === "monthly" ? " / month" : p.billingCycle === "annual" ? " / year" : p.billingCycle === "quarterly" ? " / quarter" : ""}`);
const periodName = (p: string) => (p === "billing_cycle" ? "billing period" : p);

export function UsageMeters({ usage, className }: { usage: UsageItem[]; className?: string }) {
  if (!usage.length) return <p className="text-sm text-muted-foreground">No usage limits apply to your account.</p>;
  return (
    <ul className={cn("grid gap-4", className)}>
      {usage.map((l) => {
        const perRequest = l.period === "request";
        const pct = l.limit === null ? 0 : l.limit === 0 ? 100 : (l.used / l.limit) * 100;
        return (
          <li key={l.key} className="grid gap-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
              <span className="font-medium">{l.name}</span>
              <span className="tabular text-muted-foreground">
                {perRequest ? (l.limit === null ? "Unlimited" : l.limit === 0 ? "Not included" : `Up to ${l.limit.toLocaleString()}${l.unit && l.unit !== "count" ? ` ${l.unit}` : ""}`)
                  : l.limit === null ? `${l.used.toLocaleString()} used · unlimited` : l.limit === 0 ? "Not included in your plan" : `${l.used.toLocaleString()} of ${l.limit.toLocaleString()} used`}
              </span>
            </div>
            {!perRequest && l.limit !== null && l.limit > 0 && <Progress value={pct} tone={pct >= 100 ? "critical" : pct >= 80 ? "warning" : "primary"} label={`${l.name}: ${l.used} of ${l.limit} used`} />}
            {!perRequest && l.limit !== null && l.limit > 0 && l.resetsAt && <p className="text-xs text-muted-foreground">Resets every {periodName(l.period)} · next reset {new Date(l.resetsAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>}
          </li>
        );
      })}
    </ul>
  );
}

/** Dashboard card: the current plan and how much of each limit is left. */
export function UsageCard({ className }: { className?: string }) {
  const q = useSubscription();
  return (
    <Card className={className}>
      <CardHeader>
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div><CardTitle className="text-base">Plan and usage</CardTitle><CardDescription className="mt-0.5">{q.data?.plan ? `You are on the ${q.data.plan.name} plan.` : q.data ? "No plan applies to your account." : "Loading your plan…"}</CardDescription></div>
          <Button asChild variant="outline" size="sm"><Link href="/settings?tab=plan">Manage plan</Link></Button>
        </div>
      </CardHeader>
      <CardContent>
        {q.isError ? <p role="alert" className="text-sm text-destructive">{errorMessage(q.error)}</p> : !q.data ? <Skeleton className="h-16" /> : <UsageMeters usage={q.data.usage} className="sm:grid-cols-2" />}
      </CardContent>
    </Card>
  );
}

function SimulatedNote() {
  return (
    <p role="note" className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-2.5 text-sm">
      <FlaskConical className="mt-0.5 size-4 shrink-0 text-warning" />
      <span><strong className="font-semibold">Billing is simulated.</strong> No card is requested and no money is taken. Switching plan changes your limits immediately and creates a sample invoice.</span>
    </p>
  );
}

export function PlanAndUsage() {
  const qc = useQueryClient();
  const sub = useSubscription();
  const plans = useQuery({ queryKey: ["plans"], queryFn: () => api<PublicPlan[]>("GET", "/plans") });
  const done = (data: Subscription) => { qc.setQueryData(SUBSCRIPTION_KEY, data); };
  const change = useMutation({ mutationFn: (slug: string) => api<Subscription>("POST", "/me/subscription", { plan: slug }), onSuccess: done });
  const cancel = useMutation({ mutationFn: () => api<Subscription>("POST", "/me/subscription/cancel"), onSuccess: done });
  if (sub.isError) return <p role="alert" className="text-sm text-destructive">{errorMessage(sub.error)} <Button variant="outline" size="sm" onClick={() => sub.refetch()}>Try again</Button></p>;
  if (!sub.data) return <div className="grid gap-4"><Skeleton className="h-40" /><Skeleton className="h-56" /></div>;
  const s = sub.data;
  const limitNames = Object.fromEntries(s.usage.map((u) => [u.key, u]));
  const busy = change.isPending || cancel.isPending;
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <div>
            <CardTitle className="text-base">Your plan</CardTitle>
            <CardDescription className="mt-0.5">
              {s.plan ? (s.plan.name === price(s.plan) ? s.plan.name : `${s.plan.name} · ${price(s.plan)}`) : "No plan applies to your account."}
              {s.isDefault ? " · the plan every account starts on" : s.cancelAtPeriodEnd && s.periodEnd ? ` · cancelled, active until ${fmtDate(s.periodEnd)}` : s.periodEnd ? ` · current period ends ${fmtDate(s.periodEnd)}` : ""}
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4">
          <UsageMeters usage={s.usage} className="max-w-xl" />
          {!s.isDefault && !s.cancelAtPeriodEnd && s.plan && (
            <div><ConfirmButton variant="outline" size="sm" disabled={busy} question={`Cancel the ${s.plan!.name} plan? You keep it until the current period ends.`} confirmLabel="Cancel plan" pending={cancel.isPending} pendingLabel="Cancelling…" onConfirm={() => cancel.mutate()}>Cancel subscription</ConfirmButton></div>
          )}
          {(change.error || cancel.error) && <p role="alert" className="text-sm text-destructive">{errorMessage(change.error ?? cancel.error)}</p>}
          {change.isSuccess && <p role="status" className="flex items-center gap-1 text-sm text-good"><Check className="size-4" />Plan changed. Your new limits apply now.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><div><CardTitle className="text-base">Available plans</CardTitle><CardDescription className="mt-0.5">Choose the plan that fits how much you search.</CardDescription></div></CardHeader>
        <CardContent className="grid gap-4">
          {s.billingSimulated && <SimulatedNote />}
          {plans.isError ? <p role="alert" className="text-sm text-destructive">{errorMessage(plans.error)}</p> : !plans.data ? <Skeleton className="h-48" /> : (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {plans.data.map((p) => {
                const current = s.plan?.slug === p.slug;
                return (
                  <li key={p.slug} className={cn("flex flex-col gap-3 rounded-md border p-4", current && "border-primary")}>
                    <div>
                      <p className="flex items-center gap-2 font-semibold">{p.name}{current && <Badge tone="primary">Current</Badge>}</p>
                      <p className="mt-1 text-xl font-semibold tabular">{price(p)}</p>
                      {p.description && <p className="mt-1 text-sm text-muted-foreground">{p.description}</p>}
                    </div>
                    <ul className="grid flex-1 content-start gap-1.5 text-sm">
                      {Object.entries(p.limits).map(([key, v]) => {
                        const def = limitNames[key];
                        return <li key={key} className="flex justify-between gap-3"><span className="text-muted-foreground">{def ? `${def.name}${def.period === "request" ? "" : ` / ${periodName(def.period)}`}` : key}</span><span className="tabular font-medium">{fmtLimit(v)}</span></li>;
                      })}
                    </ul>
                    {current && !s.cancelAtPeriodEnd ? <Button variant="outline" disabled>Your current plan</Button>
                      : <Button variant={current ? "outline" : "default"} disabled={busy} onClick={() => change.mutate(p.slug)}>{change.isPending && change.variables === p.slug ? "Switching…" : current ? "Keep this plan" : `Switch to ${p.name}`}</Button>}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><div><CardTitle className="text-base">Invoices</CardTitle><CardDescription className="mt-0.5">Sample invoices created by simulated billing.</CardDescription></div></CardHeader>
        <CardContent>
          {s.invoices.length === 0 ? <p className="text-sm text-muted-foreground">You have no invoices.</p> : (
            <ul className="divide-y rounded-md border text-sm">
              {s.invoices.map((i) => (
                <li key={i.number} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2.5">
                  <span className="font-medium">{i.number}</span>
                  <span className="text-muted-foreground">{fmtDate(i.createdAt)}</span>
                  <span className="tabular">{fmtMoney(i.totalCents, i.currency)}</span>
                  <Badge tone="warning">Simulated · {i.status}</Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
