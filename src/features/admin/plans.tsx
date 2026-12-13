"use client";
import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Skeleton } from "@/components/ui/display";
import { Field, Input, NativeSelect, Switch } from "@/components/ui/form";
import { Sheet, SheetContent } from "@/components/ui/overlays";
import { api, ApiError } from "@/lib/api-client";
import { ConfirmButton } from "@/components/ui/confirm";
import { BILLING_CYCLES, LIMIT_PERIODS } from "@/modules/platform/constants";
import { ActionError, DataTable, fmtLimit, fmtMoney, fmtWhen, LoadError, PagedTable, Section, StatusBadge, useCan, type Column } from "./shared";

export interface Plan { slug: string; name: string; description: string | null; kind: string; priceCents: number; currency: string; billingCycle: string; isPublic: boolean; displayOrder: number; archivedAt: string | null; limits: Record<string, number | null>; activeSubscriptions: number }
interface Limit { key: string; name: string; description: string | null; unit: string; period: string; chargeOnCacheHit: boolean; enabled: boolean }
interface Txn { id: string; email: string; type: string; status: string; amountCents: number; currency: string; gateway: string; invoice: string | null; createdAt: string }

const CYCLES: readonly string[] = BILLING_CYCLES;
const KINDS = ["free", "trial", "recurring", "lifetime", "enterprise"];
const PERIODS: readonly string[] = LIMIT_PERIODS;
const PERIOD_HELP: Record<string, string> = { request: "A cap applied to each single request", billing_cycle: "Resets when the subscription renews", lifetime: "Never resets" };

export function PlansAndLimits() {
  const can = useCan();
  const plans = useQuery({ queryKey: ["admin", "plans"], queryFn: () => api<Plan[]>("GET", "/admin/plans") });
  const limits = useQuery({ queryKey: ["admin", "limits"], queryFn: () => api<Limit[]>("GET", "/admin/limits") });
  const [plan, setPlan] = React.useState<Plan | "new" | null>(null);
  const [limit, setLimit] = React.useState<Limit | "new" | null>(null);
  const planCols: Column<Plan>[] = [
    { key: "name", header: "Plan", cell: (p) => p.name },
    { key: "price", header: "Price", cell: (p) => <span className="tabular whitespace-nowrap">{fmtMoney(p.priceCents, p.currency)}{p.billingCycle !== "none" && p.billingCycle !== "lifetime" ? ` / ${p.billingCycle}` : ""}</span> },
    { key: "state", header: "State", cell: (p) => <span className="flex gap-1">{p.archivedAt ? <StatusBadge status="archived" /> : <StatusBadge status="active" />}{!p.isPublic && <Badge tone="muted">Hidden</Badge>}</span> },
    { key: "subs", header: "Subscribers", cell: (p) => p.activeSubscriptions.toLocaleString(), className: "tabular" },
    ...(limits.data ?? []).map((l): Column<Plan> => ({ key: l.key, header: l.name, cell: (p) => <span className="tabular whitespace-nowrap">{fmtLimit(p.limits[l.key])}</span>, hideOnMobile: true })),
  ];
  const limitCols: Column<Limit>[] = [
    { key: "name", header: "Limit", cell: (l) => l.name },
    { key: "key", header: "Key", cell: (l) => <code className="text-xs">{l.key}</code> },
    { key: "period", header: "Resets every", cell: (l) => (l.period === "request" ? "per request" : l.period.replace("_", " ")) },
    { key: "unit", header: "Unit", cell: (l) => l.unit, hideOnMobile: true },
    { key: "cache", header: "Cached answers", cell: (l) => (l.period === "request" ? "—" : l.chargeOnCacheHit ? "Counted" : "Free"), hideOnMobile: true },
    { key: "enabled", header: "Enforced", cell: (l) => <StatusBadge status={l.enabled ? "active" : "inactive"} /> },
  ];
  const txnCols: Column<Txn>[] = [
    { key: "when", header: "When", cell: (t) => <span className="whitespace-nowrap">{fmtWhen(t.createdAt)}</span> },
    { key: "user", header: "User", cell: (t) => <span className="block truncate">{t.email}</span> },
    { key: "amount", header: "Amount", cell: (t) => fmtMoney(t.amountCents, t.currency), className: "tabular" },
    { key: "status", header: "Status", cell: (t) => <StatusBadge status={t.status} /> },
    { key: "gateway", header: "Gateway", cell: (t) => <Badge tone="warning">{t.gateway}</Badge> },
    { key: "invoice", header: "Invoice", cell: (t) => t.invoice ?? "—", hideOnMobile: true },
  ];
  return (
    <div className="grid gap-4">
      <Section title="Plans" description="Plans are data: create, price, hide or archive them here. Open a plan to set its limits." flush
        actions={can("plans.manage") ? <Button size="sm" onClick={() => setPlan("new")}><Plus />New plan</Button> : undefined}>
        {plans.isError ? <LoadError error={plans.error} retry={() => plans.refetch()} /> : !plans.data ? <div className="p-4"><Skeleton className="h-32" /></div>
          : <DataTable columns={planCols} rows={plans.data} rowKey={(p) => p.slug} onRow={setPlan} empty="No plans yet." label="Plans" />}
      </Section>
      <Section title="Limit definitions" description="What can be limited. A new limit takes effect once code charges it by key and a plan gives it a value." flush
        actions={can("limits.manage") ? <Button size="sm" onClick={() => setLimit("new")}><Plus />New limit</Button> : undefined}>
        {limits.isError ? <LoadError error={limits.error} retry={() => limits.refetch()} /> : !limits.data ? <div className="p-4"><Skeleton className="h-24" /></div>
          : <DataTable columns={limitCols} rows={limits.data} rowKey={(l) => l.key} onRow={can("limits.manage") ? setLimit : undefined} empty="No limits defined." label="Limit definitions" />}
      </Section>
      <Section title="Transactions" description="Billing is simulated in this phase: these records are not real payments." flush>
        <PagedTable<Txn> queryKey={["admin", "transactions"]} path="/admin/billing/transactions" columns={txnCols} rowKey={(t) => t.id} empty="No transactions yet." label="Transactions" pageSize={10} />
      </Section>
      <Sheet open={!!plan} onOpenChange={(o) => !o && setPlan(null)}>
        <SheetContent title={plan === "new" ? "New plan" : plan?.name ?? "Plan"} description="Changes apply to subscribers immediately." className="w-[min(34rem,96vw)]">
          {plan && limits.data && <PlanForm key={plan === "new" ? "new" : plan.slug} plan={plan === "new" ? null : plan} limits={limits.data} readOnly={!can("plans.manage")} done={() => setPlan(null)} />}
        </SheetContent>
      </Sheet>
      <Sheet open={!!limit} onOpenChange={(o) => !o && setLimit(null)}>
        <SheetContent title={limit === "new" ? "New limit" : limit?.name ?? "Limit"} className="w-[min(30rem,96vw)]">
          {limit && <LimitForm key={limit === "new" ? "new" : limit.key} limit={limit === "new" ? null : limit} done={() => setLimit(null)} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}

type Mode = "none" | "limited" | "unlimited";
function PlanForm({ plan, limits, readOnly, done }: { plan: Plan | null; limits: Limit[]; readOnly: boolean; done: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = React.useState({ slug: plan?.slug ?? "", name: plan?.name ?? "", description: plan?.description ?? "", kind: plan?.kind ?? "recurring", price: plan ? String(plan.priceCents / 100) : "0", currency: plan?.currency ?? "USD", billingCycle: plan?.billingCycle ?? "monthly", isPublic: plan?.isPublic ?? true, displayOrder: String(plan?.displayOrder ?? 0) });
  const [vals, setVals] = React.useState<Record<string, { mode: Mode; n: string }>>(() => Object.fromEntries(limits.map((l) => {
    const v = plan?.limits[l.key];
    return [l.key, { mode: v === undefined ? "none" : v === null ? "unlimited" : "limited", n: typeof v === "number" ? String(v) : "" }];
  })));
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const ok = () => { qc.invalidateQueries({ queryKey: ["admin"] }); done(); };
  const save = useMutation({
    mutationFn: async () => {
      const price = Number(f.price);
      const errs: Record<string, string> = {};
      if (!Number.isFinite(price) || price < 0) errs.price = "Enter a price of 0 or more.";
      const lim: Record<string, number | null> = {};
      for (const l of limits) {
        const v = vals[l.key];
        if (v.mode === "unlimited") lim[l.key] = null;
        else if (v.mode === "limited") {
          const n = Number(v.n);
          if (v.n.trim() === "" || !Number.isInteger(n) || n < 0) errs[`limit:${l.key}`] = "Enter a whole number of 0 or more.";
          else lim[l.key] = n;
        }
      }
      if (Object.keys(errs).length) throw new ApiError(422, "validation_failed", "Check the highlighted fields.", errs);
      const body = { name: f.name, description: f.description || null, kind: f.kind, priceCents: Math.round(price * 100), currency: f.currency.toUpperCase(), billingCycle: f.billingCycle, isPublic: f.isPublic, displayOrder: Number(f.displayOrder) || 0 };
      if (plan) await api("PATCH", `/admin/plans/${plan.slug}`, body);
      else await api("POST", "/admin/plans", { slug: f.slug, ...body });
      await api("PUT", `/admin/plans/${plan?.slug ?? f.slug}/limits`, { limits: lim });
    },
    onSuccess: ok,
    onError: (e) => setErrors(e instanceof ApiError ? e.details : {}),
  });
  const archive = useMutation({ mutationFn: (archived: boolean) => api("PATCH", `/admin/plans/${plan!.slug}`, { archived }), onSuccess: ok });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  return (
    <form noValidate className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); setErrors({}); save.mutate(); }}>
      <fieldset disabled={readOnly} className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-4">
        {!plan && <Field label="Slug" htmlFor="p-slug" hint="Used in the API. Cannot be changed later." error={errors.slug}><Input id="p-slug" value={f.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase() })} /></Field>}
        <Field label="Name" htmlFor="p-name" error={errors.name}><Input id="p-name" value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Description" htmlFor="p-desc" error={errors.description}><Input id="p-desc" value={f.description} onChange={(e) => set({ description: e.target.value })} /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Price" htmlFor="p-price" error={errors.price ?? errors.priceCents}><Input id="p-price" inputMode="decimal" value={f.price} onChange={(e) => set({ price: e.target.value })} /></Field>
          <Field label="Currency" htmlFor="p-cur" error={errors.currency}><Input id="p-cur" maxLength={3} value={f.currency} onChange={(e) => set({ currency: e.target.value })} /></Field>
          <Field label="Billing cycle" htmlFor="p-cycle"><NativeSelect id="p-cycle" value={f.billingCycle} onChange={(e) => set({ billingCycle: e.target.value })}>{CYCLES.map((c) => <option key={c}>{c}</option>)}</NativeSelect></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Kind" htmlFor="p-kind"><NativeSelect id="p-kind" value={f.kind} onChange={(e) => set({ kind: e.target.value })}>{KINDS.map((c) => <option key={c}>{c}</option>)}</NativeSelect></Field>
          <Field label="Display order" htmlFor="p-order" hint="Lower numbers come first."><Input id="p-order" inputMode="numeric" value={f.displayOrder} onChange={(e) => set({ displayOrder: e.target.value })} /></Field>
        </div>
        <label className="flex items-center gap-3 text-sm"><Switch checked={f.isPublic} onCheckedChange={(c) => set({ isPublic: c })} />Users can see and choose this plan</label>
        <div className="grid gap-3">
          <p className="text-sm font-medium">Limits</p>
          {limits.length === 0 && <p className="text-sm text-muted-foreground">No limits are defined yet.</p>}
          {limits.map((l) => {
            const v = vals[l.key];
            const err = errors[`limit:${l.key}`];
            return (
              <div key={l.key} className="grid gap-1.5 rounded-md border p-3">
                <p className="text-sm">{l.name} <span className="text-muted-foreground">· {l.period === "request" ? "per request" : `per ${l.period.replace("_", " ")}`}</span></p>
                <div className="flex flex-wrap gap-2">
                  <NativeSelect aria-label={`${l.name}: type`} className="w-40" value={v.mode} onChange={(e) => setVals((s) => ({ ...s, [l.key]: { ...v, mode: e.target.value as Mode } }))}>
                    <option value="limited">Limited to</option><option value="unlimited">Unlimited</option><option value="none">Not included</option>
                  </NativeSelect>
                  {v.mode === "limited" && <Input aria-label={`${l.name}: value`} aria-invalid={!!err} inputMode="numeric" className="w-32" value={v.n} onChange={(e) => setVals((s) => ({ ...s, [l.key]: { ...v, n: e.target.value } }))} />}
                </div>
                {err && <p role="alert" className="text-xs text-destructive">{err}</p>}
              </div>
            );
          })}
        </div>
        <ActionError error={save.error ?? archive.error} />
      </fieldset>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2 border-t p-4">
          <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : plan ? "Save plan" : "Create plan"}</Button>
          {plan && <Button type="button" variant="outline" disabled={archive.isPending} onClick={() => archive.mutate(!plan.archivedAt)}>{plan.archivedAt ? "Restore plan" : "Archive plan"}</Button>}
        </div>
      )}
    </form>
  );
}

function LimitForm({ limit, done }: { limit: Limit | null; done: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = React.useState({ key: limit?.key ?? "", name: limit?.name ?? "", description: limit?.description ?? "", unit: limit?.unit ?? "count", period: limit?.period ?? "day", chargeOnCacheHit: limit?.chargeOnCacheHit ?? false, enabled: limit?.enabled ?? true });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const ok = () => { qc.invalidateQueries({ queryKey: ["admin"] }); done(); };
  const save = useMutation({
    mutationFn: () => {
      const body = { name: f.name, description: f.description || null, unit: f.unit, period: f.period, chargeOnCacheHit: f.chargeOnCacheHit, enabled: f.enabled };
      return limit ? api("PATCH", `/admin/limits/${limit.key}`, body) : api("POST", "/admin/limits", { key: f.key, ...body });
    },
    onSuccess: ok,
    onError: (e) => setErrors(e instanceof ApiError ? e.details : {}),
  });
  const remove = useMutation({ mutationFn: () => api("DELETE", `/admin/limits/${limit!.key}`), onSuccess: ok });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  return (
    <form noValidate className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); setErrors({}); save.mutate(); }}>
      <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto p-4">
        {!limit && <Field label="Key" htmlFor="l-key" hint="For example keyword.exports. Code charges usage by this key." error={errors.key}><Input id="l-key" value={f.key} onChange={(e) => set({ key: e.target.value.toLowerCase() })} /></Field>}
        <Field label="Name" htmlFor="l-name" error={errors.name}><Input id="l-name" value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Description" htmlFor="l-desc" error={errors.description}><Input id="l-desc" value={f.description} onChange={(e) => set({ description: e.target.value })} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Period" htmlFor="l-period" hint={PERIOD_HELP[f.period]}><NativeSelect id="l-period" value={f.period} onChange={(e) => set({ period: e.target.value })}>{PERIODS.map((p) => <option key={p} value={p}>{p.replace("_", " ")}</option>)}</NativeSelect></Field>
          <Field label="Unit" htmlFor="l-unit" error={errors.unit}><Input id="l-unit" value={f.unit} onChange={(e) => set({ unit: e.target.value })} /></Field>
        </div>
        <label className="flex items-center gap-3 text-sm"><Switch checked={f.chargeOnCacheHit} onCheckedChange={(c) => set({ chargeOnCacheHit: c })} />Count answers served from cache</label>
        <label className="flex items-center gap-3 text-sm"><Switch checked={f.enabled} onCheckedChange={(c) => set({ enabled: c })} />Enforce this limit</label>
        <ActionError error={save.error ?? remove.error} />
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t p-4">
        <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : limit ? "Save limit" : "Create limit"}</Button>
        {limit && <ConfirmButton variant="outline" question="Delete this limit with its plan values, overrides and usage counters?" confirmLabel="Delete" pending={remove.isPending} pendingLabel="Deleting…" onConfirm={() => remove.mutate()}>Delete limit</ConfirmButton>}
      </div>
    </form>
  );
}
