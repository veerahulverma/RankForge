"use client";
import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity as Pulse, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Skeleton } from "@/components/ui/display";
import { Field, Input, NativeSelect, Switch } from "@/components/ui/form";
import { Sheet, SheetContent } from "@/components/ui/overlays";
import { api, ApiError } from "@/lib/api-client";
import { fmtNumber } from "@/lib/utils";
import { ConfirmButton } from "@/components/ui/confirm";
import { ROUTING_STRATEGIES, type RoutingStrategy } from "@/modules/platform/constants";
import { ActionError, DataTable, fmtWhen, LoadError, Section, StatusBadge, useCan, type Column } from "./shared";

interface Figures { calls: number; success: number; cacheHits: number; failed: number; avgLatencyMs: number | null; p95LatencyMs: number | null; cost: number }
interface Provider {
  identifier: string; name: string; description: string | null; installed: boolean; pluginStatus: string | null; simulated: boolean; authMethod: string; capabilities: string[];
  enabled: boolean; priority: number; weight: number; timeoutMs: number; cacheTtlSec: number; costPerRequest: number; countries: string[];
  accounts: number; activeAccounts: number; needsCredentials: boolean; state: string; consecutiveFailures: number;
  lastSuccessAt: string | null; lastFailureAt: string | null; lastError: string | null; avgLatencyMs: number | null; last24h: Figures;
}
interface SettingField { key: string; label: string; help?: string; type: "number" | "select" | "boolean"; default: number | string | boolean; min?: number; max?: number; options?: { value: string; label: string }[] }
interface Account {
  id: string; label: string; status: string; priority: number; rateLimitPerMin: number | null; dailyQuota: number | null; monthlyQuota: number | null; expiresAt: string | null;
  hasCredentials: boolean; credentialFields: string[]; usedToday: number; usedThisMonth: number; state: string; consecutiveFailures: number; cooldownUntil: string | null; lastError: string | null; avgLatencyMs: number | null;
}
interface ProviderDetail extends Omit<Provider, "accounts"> {
  retryPolicy: { maxAttempts: number; baseDelayMs: number }; settings: Record<string, number | string | boolean>; settingsFields: SettingField[]; credentialFields: { key: string; label: string }[]; version: string | null;
  accounts: Account[]; last7d: Figures; recentErrors: { status: string; errorCode: string | null; tool: string; latencyMs: number | null; createdAt: string }[];
}
interface Routing { capability: string; strategy: string; maxAttempts: number; manualProvider: string | null; providers: { identifier: string; name: string; enabled: boolean }[] }
interface Plugin { id: string; name: string; category: string; version: string; status: string }
interface TestResult { account: string; ok: boolean; latencyMs: number; error: string | null; state: string }

const CIRCUIT: Record<string, { label: string; tone: "good" | "critical" | "warning" } | undefined> = {
  closed: { label: "Healthy", tone: "good" }, open: { label: "Paused after failures", tone: "critical" }, half_open: { label: "Trial call next", tone: "warning" },
};
function Circuit({ state }: { state: string }) {
  const c = CIRCUIT[state];
  return c ? <Badge tone={c.tone}>{c.label}</Badge> : <span className="text-muted-foreground">No calls yet</span>;
}
const STRATEGY_TEXT: Record<RoutingStrategy, { label: string; help: string }> = {
  priority: { label: "Priority order", help: "Always start with the lowest priority number." },
  round_robin: { label: "Round robin", help: "Start with a different provider each request, in turn." },
  weighted: { label: "Weighted", help: "Pick the first provider at random; a higher weight is picked more often." },
  lowest_cost: { label: "Lowest cost", help: "Start with the lowest cost per request." },
  fastest: { label: "Fastest", help: "Start with the lowest measured average response time." },
  highest_quota: { label: "Most quota left", help: "Start with the provider that has the most daily quota remaining." },
  manual: { label: "Manual", help: "Always start with the provider you choose; others are fallbacks." },
};
const STRATEGIES = ROUTING_STRATEGIES.map((id) => ({ id: id as string, ...STRATEGY_TEXT[id] }));
const CAPABILITY_NAMES: Record<string, string> = { keyword_ideas: "Keyword ideas", serp: "Search results (SERP)" };
const rate = (f: Figures) => (f.success + f.failed ? `${Math.round((f.success / (f.success + f.failed)) * 100)}%` : "—");
const ms = (n: number | null) => (n == null ? "—" : `${fmtNumber(n)} ms`);
const intOrNull = (v: string) => (v.trim() === "" ? null : Number(v));

export function Providers() {
  const can = useCan();
  const qc = useQueryClient();
  const manage = can("providers.manage");
  const providers = useQuery({ queryKey: ["admin", "providers"], queryFn: () => api<Provider[]>("GET", "/admin/providers") });
  const plugins = useQuery({ queryKey: ["admin", "plugins"], queryFn: () => api<Plugin[]>("GET", "/admin/plugins") });
  const [open, setOpen] = React.useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin"] });
  const toggle = useMutation({ mutationFn: (a: { id: string; enabled: boolean }) => api("PATCH", `/admin/providers/${a.id}`, { enabled: a.enabled }), onSuccess: refresh });
  const setPlugin = useMutation({ mutationFn: (a: { id: string; status: string }) => api("PATCH", `/admin/plugins/${encodeURIComponent(a.id)}`, { status: a.status }), onSuccess: refresh });
  const cols: Column<Provider>[] = [
    { key: "name", header: "Provider", cell: (p) => p.name },
    { key: "tags", header: "Kind", cell: (p) => <span className="flex flex-wrap gap-1">{p.simulated ? <Badge tone="warning">Sample data</Badge> : <Badge tone="good">Live</Badge>}{p.needsCredentials && <Badge tone="critical">Needs API key</Badge>}{p.pluginStatus !== "active" && <Badge tone="muted">Plugin off</Badge>}</span> },
    { key: "enabled", header: "Enabled", cell: (p) => <span onClick={(e) => e.stopPropagation()}><Switch aria-label={`${p.name} enabled`} checked={p.enabled} disabled={!manage || toggle.isPending} onCheckedChange={(c) => toggle.mutate({ id: p.identifier, enabled: c })} /></span> },
    { key: "priority", header: "Priority", cell: (p) => p.priority, className: "tabular" },
    { key: "health", header: "Health", cell: (p) => <Circuit state={p.state} /> },
    { key: "rate", header: "Success, 24 h", cell: (p) => <span className="tabular whitespace-nowrap">{rate(p.last24h)} <span className="text-muted-foreground">of {fmtNumber(p.last24h.success + p.last24h.failed)}</span></span>, hideOnMobile: true },
    { key: "latency", header: "Avg response", cell: (p) => ms(p.avgLatencyMs), className: "tabular", hideOnMobile: true },
    { key: "fail", header: "Last failure", cell: (p) => <span className="whitespace-nowrap">{fmtWhen(p.lastFailureAt)}</span>, hideOnMobile: true },
  ];
  const pluginCols: Column<Plugin>[] = [
    { key: "name", header: "Plugin", cell: (p) => <span><span className="block font-medium">{p.name}</span><code className="text-xs text-muted-foreground">{p.id}</code></span> },
    { key: "cat", header: "Category", cell: (p) => <Badge tone="muted">{p.category}</Badge> },
    { key: "ver", header: "Version", cell: (p) => p.version, className: "tabular" },
    { key: "status", header: "Status", cell: (p) => <StatusBadge status={p.status} /> },
    { key: "act", header: "Active", cell: (p) => <Switch aria-label={`${p.name} active`} checked={p.status === "active"} disabled={!can("plugins.manage") || setPlugin.isPending} onCheckedChange={(c) => setPlugin.mutate({ id: p.id, status: c ? "active" : "inactive" })} /> },
  ];
  return (
    <div className="grid gap-4">
      <Section title="Data providers" description="Open a provider to configure it, manage its accounts and check its health. A provider that keeps failing is paused for a while, then tried again." flush>
        <div className="px-4"><ActionError error={toggle.error} /></div>
        {providers.isError ? <LoadError error={providers.error} retry={() => providers.refetch()} /> : !providers.data ? <div className="p-4"><Skeleton className="h-32" /></div>
          : <DataTable columns={cols} rows={providers.data} rowKey={(p) => p.identifier} onRow={(p) => setOpen(p.identifier)} empty="No providers are registered." label="Data providers" />}
      </Section>
      <RoutingSection manage={manage} />
      <Section title="Plugins" description="Plugins are code shipped with the application; uploading plugin code is not supported. Deactivating one takes its provider out of use at once." flush>
        <div className="px-4"><ActionError error={setPlugin.error} /></div>
        {plugins.isError ? <LoadError error={plugins.error} retry={() => plugins.refetch()} /> : !plugins.data ? <div className="p-4"><Skeleton className="h-24" /></div>
          : <DataTable columns={pluginCols} rows={plugins.data} rowKey={(p) => p.id} empty="No plugins are installed." label="Plugins" />}
      </Section>
      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent title="Provider" description="Changes apply to the next request and are recorded in the audit log." className="w-[min(36rem,96vw)]">
          {open && <ProviderPanel id={open} manage={manage} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}

/* ───────────── Routing ───────────── */
function RoutingSection({ manage }: { manage: boolean }) {
  const q = useQuery({ queryKey: ["admin", "routing"], queryFn: () => api<Routing[]>("GET", "/admin/routing") });
  return (
    <Section title="Routing" description="Which provider is asked first for each kind of data, and how many are tried before giving up. Providers that are off, paused or do not cover the country are skipped.">
      {q.isError ? <LoadError error={q.error} retry={() => q.refetch()} /> : !q.data ? <Skeleton className="h-24" /> : (
        <ul className="grid gap-4">{q.data.map((r) => <RoutingRow key={`${r.capability}:${r.strategy}:${r.maxAttempts}:${r.manualProvider}`} r={r} manage={manage} />)}</ul>
      )}
    </Section>
  );
}
function RoutingRow({ r, manage }: { r: Routing; manage: boolean }) {
  const qc = useQueryClient();
  const [f, setF] = React.useState({ strategy: r.strategy, maxAttempts: String(r.maxAttempts), manualProvider: r.manualProvider ?? "" });
  const save = useMutation({
    mutationFn: () => api("PUT", `/admin/routing/${r.capability}`, { strategy: f.strategy, maxAttempts: Number(f.maxAttempts), manualProvider: f.strategy === "manual" ? f.manualProvider || null : null }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "routing"] }),
  });
  const name = CAPABILITY_NAMES[r.capability] ?? r.capability;
  const n = Number(f.maxAttempts);
  const valid = Number.isInteger(n) && n >= 1 && n <= 10 && (f.strategy !== "manual" || !!f.manualProvider);
  const dirty = f.strategy !== r.strategy || n !== r.maxAttempts || (f.strategy === "manual" && f.manualProvider !== (r.manualProvider ?? ""));
  if (!r.providers.length) return <li className="rounded-md border border-dashed p-3 text-sm"><span className="font-medium">{name}</span><span className="text-muted-foreground"> · No provider offers this yet, so there is nothing to route.</span></li>;
  return (
    <li className="grid gap-3 rounded-md border p-3">
      <p className="text-sm font-medium">{name} <span className="font-normal text-muted-foreground">· {r.providers.filter((p) => p.enabled).length} of {r.providers.length} providers enabled</span></p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Strategy" htmlFor={`rt-s-${r.capability}`} className="min-w-44 flex-1 sm:max-w-56"><NativeSelect id={`rt-s-${r.capability}`} value={f.strategy} disabled={!manage} onChange={(e) => setF({ ...f, strategy: e.target.value })}>{STRATEGIES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</NativeSelect></Field>
        {f.strategy === "manual" && (
          <Field label="Provider to use first" htmlFor={`rt-m-${r.capability}`} className="min-w-44 flex-1 sm:max-w-56"><NativeSelect id={`rt-m-${r.capability}`} value={f.manualProvider} disabled={!manage} onChange={(e) => setF({ ...f, manualProvider: e.target.value })}><option value="">Choose…</option>{r.providers.map((p) => <option key={p.identifier} value={p.identifier}>{p.name}{p.enabled ? "" : " (off)"}</option>)}</NativeSelect></Field>
        )}
        <Field label="Providers to try" htmlFor={`rt-n-${r.capability}`} className="w-32"><Input id={`rt-n-${r.capability}`} inputMode="numeric" value={f.maxAttempts} disabled={!manage} onChange={(e) => setF({ ...f, maxAttempts: e.target.value })} /></Field>
        {manage && <Button disabled={!dirty || !valid || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save routing"}</Button>}
      </div>
      <p className="text-xs text-muted-foreground">{STRATEGIES.find((s) => s.id === f.strategy)?.help}</p>
      <ActionError error={save.error} />
    </li>
  );
}

/* ───────────── Provider panel ───────────── */
function Group({ title, children, actions }: { title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return <section className="grid gap-3 border-b px-4 py-4 last:border-b-0"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{title}</h3>{actions}</div>{children}</section>;
}
function FigureGrid({ title, f }: { title: string; f: Figures }) {
  const items: [string, string][] = [["Calls", fmtNumber(f.calls)], ["Succeeded", fmtNumber(f.success)], ["From cache", fmtNumber(f.cacheHits)], ["Failed", fmtNumber(f.failed)], ["Success rate", rate(f)], ["Avg response", ms(f.avgLatencyMs)], ["95% under", ms(f.p95LatencyMs)], ["Cost", `$${f.cost.toFixed(f.cost && f.cost < 1 ? 4 : 2)}`]];
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium text-muted-foreground">{title}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-4">{items.map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="tabular font-medium">{v}</dd></div>)}</dl>
    </div>
  );
}

function ProviderPanel({ id, manage }: { id: string; manage: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "provider", id], queryFn: () => api<ProviderDetail>("GET", `/admin/providers/${id}`) });
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin"] });
  const test = useMutation({ mutationFn: (accountId?: string) => api<TestResult>("POST", `/admin/providers/${id}/test`, accountId ? { accountId } : {}), onSettled: refresh });
  const reset = useMutation({ mutationFn: () => api("POST", `/admin/providers/${id}/reset-circuit`), onSuccess: refresh });
  const [adding, setAdding] = React.useState(false);
  // Kept here because the form below is rebuilt from the saved values after each save.
  const [saved, setSaved] = React.useState(false);
  if (q.isError) return <LoadError error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <div className="grid gap-3 p-4"><Skeleton className="h-20" /><Skeleton className="h-32" /><Skeleton className="h-32" /></div>;
  const p = q.data;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <Group title={p.name}>
        <p className="text-sm text-muted-foreground">{p.description ?? "No description."}</p>
        <div className="flex flex-wrap gap-1.5">
          {p.simulated ? <Badge tone="warning">Sample data, not real search data</Badge> : <Badge tone="good">Live data</Badge>}
          <Badge tone={p.enabled ? "good" : "muted"}>{p.enabled ? "Enabled" : "Disabled"}</Badge>
          {p.pluginStatus !== "active" && <Badge tone="muted">Plugin deactivated</Badge>}
          {p.needsCredentials && <Badge tone="critical">Needs API key</Badge>}
          <Badge tone="muted">{p.capabilities.map((c) => CAPABILITY_NAMES[c] ?? c).join(", ") || "No capabilities"}</Badge>
        </div>
      </Group>

      <Group title="Health" actions={manage ? <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={test.isPending} onClick={() => test.mutate(undefined)}><Pulse />{test.isPending ? "Checking…" : "Run health check"}</Button>
        {(p.state === "open" || p.state === "half_open") && <Button variant="outline" size="sm" disabled={reset.isPending} onClick={() => reset.mutate()}>Resume now</Button>}
      </div> : undefined}>
        <p className="flex flex-wrap items-center gap-2 text-sm"><Circuit state={p.state} />{p.consecutiveFailures > 0 && <span className="text-muted-foreground">{p.consecutiveFailures} failed in a row</span>}</p>
        {p.lastError && p.lastFailureAt && <p className="text-xs text-muted-foreground">Last failure {fmtWhen(p.lastFailureAt)}: <code>{p.lastError}</code></p>}
        {test.data && (
          <p role="status" className={`rounded-md border p-2.5 text-sm ${test.data.ok ? "border-good/30 bg-good/10" : "border-critical/30 bg-critical/10"}`}>
            {test.data.ok ? `Health check passed in ${fmtNumber(test.data.latencyMs)} ms (account “${test.data.account}”).` : `Health check failed (account “${test.data.account}”): ${test.data.error}`}
          </p>
        )}
        <ActionError error={test.error ?? reset.error} />
        <FigureGrid title="Last 24 hours" f={p.last24h} />
        <FigureGrid title="Last 7 days" f={p.last7d} />
      </Group>

      <ConfigForm key={JSON.stringify([p.priority, p.weight, p.timeoutMs, p.cacheTtlSec, p.costPerRequest, p.countries, p.retryPolicy, p.settings])} p={p} manage={manage} saved={saved} setSaved={setSaved} />

      <Group title={`Accounts (${p.accounts.length})`} actions={manage && !adding ? <Button variant="outline" size="sm" onClick={() => setAdding(true)}><Plus />Add account</Button> : undefined}>
        <p className="text-xs text-muted-foreground">An account is one set of access details and limits for this provider. Quotas here keep usage inside what the plan with that provider allows; when one is reached the next account or provider is used.</p>
        <ul className="grid gap-3">
          {p.accounts.map((a) => <AccountCard key={`${a.id}:${a.status}:${a.hasCredentials}:${a.priority}:${a.dailyQuota}:${a.monthlyQuota}:${a.rateLimitPerMin}:${a.label}`} id={id} a={a} fields={p.credentialFields} manage={manage} only={p.accounts.length === 1} onTest={() => test.mutate(a.id)} testing={test.isPending} />)}
        </ul>
        {adding && <AccountForm id={id} fields={p.credentialFields} done={() => setAdding(false)} />}
      </Group>

      <Group title="Recent failures">
        {p.recentErrors.length ? (
          <ul className="grid gap-1 text-sm">{p.recentErrors.map((e, i) => <li key={i} className="flex flex-wrap justify-between gap-x-3"><span className="flex items-center gap-2"><StatusBadge status={e.status} /><code className="text-xs">{e.errorCode ?? "unknown"}</code>{e.tool === "health_check" && <span className="text-xs text-muted-foreground">health check</span>}</span><span className="text-muted-foreground">{fmtWhen(e.createdAt)}</span></li>)}</ul>
        ) : <p className="text-sm text-muted-foreground">No failed calls recorded.</p>}
      </Group>
    </div>
  );
}

function ConfigForm({ p, manage, saved, setSaved }: { p: ProviderDetail; manage: boolean; saved: boolean; setSaved: (v: boolean) => void }) {
  const qc = useQueryClient();
  const [f, setF] = React.useState({ priority: String(p.priority), weight: String(p.weight), timeoutMs: String(p.timeoutMs), cacheTtlSec: String(p.cacheTtlSec), costPerRequest: String(p.costPerRequest), countries: p.countries.join(", "), retries: String(p.retryPolicy.maxAttempts), retryDelay: String(p.retryPolicy.baseDelayMs) });
  const [settings, setSettings] = React.useState<Record<string, string | boolean>>(() => Object.fromEntries(p.settingsFields.map((s) => [s.key, s.type === "boolean" ? Boolean(p.settings[s.key]) : String(p.settings[s.key] ?? s.default)])));
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => api("PATCH", `/admin/providers/${p.identifier}`, {
      priority: Number(f.priority), weight: Number(f.weight), timeoutMs: Number(f.timeoutMs), cacheTtlSec: Number(f.cacheTtlSec), costPerRequest: Number(f.costPerRequest),
      countries: f.countries.split(/[\s,]+/).filter(Boolean), retryPolicy: { maxAttempts: Number(f.retries), baseDelayMs: Number(f.retryDelay) },
      ...(p.settingsFields.length ? { settings: Object.fromEntries(p.settingsFields.map((s) => [s.key, s.type === "number" ? Number(settings[s.key]) : settings[s.key]])) } : {}),
    }),
    onSuccess: () => { setSaved(true); qc.invalidateQueries({ queryKey: ["admin"] }); },
    onError: (e) => setErrors(e instanceof ApiError ? e.details : {}),
  });
  const touched = () => { setSaved(false); save.reset(); };
  const set = (patch: Partial<typeof f>) => { setF((x) => ({ ...x, ...patch })); touched(); };
  const num = (key: keyof typeof f, label: string, hint?: string) => <Field label={label} htmlFor={`pc-${key}`} hint={hint} error={errors[key === "retries" ? "retryPolicy.maxAttempts" : key === "retryDelay" ? "retryPolicy.baseDelayMs" : key]}><Input id={`pc-${key}`} inputMode="decimal" value={f[key]} onChange={(e) => set({ [key]: e.target.value })} /></Field>;
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); setErrors({}); setSaved(false); save.mutate(); }}>
      <fieldset disabled={!manage}>
        <Group title="Configuration">
          <div className="grid gap-3 sm:grid-cols-2">
            {num("priority", "Priority", "Lower is tried first.")}
            {num("weight", "Weight", "Used by the weighted strategy.")}
            {num("timeoutMs", "Time limit (ms)", "A call is abandoned after this long.")}
            {num("cacheTtlSec", "Keep answers for (seconds)", "0 turns the cache off.")}
            {num("costPerRequest", "Cost per request (USD)", "For cost reports and the lowest-cost strategy.")}
            {num("retries", "Tries per request", "1 means no retry after a timeout or server error.")}
            {num("retryDelay", "Wait before retry (ms)")}
            <Field label="Countries covered" htmlFor="pc-countries" hint="Two-letter codes, comma separated. Empty means every country." error={Object.entries(errors).find(([k]) => k.startsWith("countries"))?.[1]}><Input id="pc-countries" value={f.countries} onChange={(e) => set({ countries: e.target.value })} /></Field>
          </div>
        </Group>
        {p.settingsFields.length > 0 && (
          <Group title={p.simulated ? "Simulation controls" : "Provider settings"}>
            {p.simulated && <p className="text-xs text-muted-foreground">Make this sample-data provider slow or failing on purpose to rehearse fallback. These settings do nothing to live data.</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              {p.settingsFields.map((s) => s.type === "boolean" ? (
                <label key={s.key} className="flex items-start gap-3 text-sm sm:col-span-2"><Switch checked={settings[s.key] === true} onCheckedChange={(c) => { setSettings({ ...settings, [s.key]: c }); touched(); }} /><span><span className="block font-medium">{s.label}</span>{s.help && <span className="block text-xs text-muted-foreground">{s.help}</span>}</span></label>
              ) : (
                <Field key={s.key} label={s.label} htmlFor={`ps-${s.key}`} hint={s.help} error={errors[`settings.${s.key}`]}>
                  {s.type === "select" ? <NativeSelect id={`ps-${s.key}`} value={String(settings[s.key])} onChange={(e) => { setSettings({ ...settings, [s.key]: e.target.value }); touched(); }}>{s.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</NativeSelect>
                    : <Input id={`ps-${s.key}`} inputMode="numeric" value={String(settings[s.key])} onChange={(e) => { setSettings({ ...settings, [s.key]: e.target.value }); touched(); }} />}
                </Field>
              ))}
            </div>
          </Group>
        )}
        {manage && (
          <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save configuration"}</Button>
            {saved && !save.isPending && <span role="status" className="text-sm text-good">Saved</span>}
            <ActionError error={save.error} />
          </div>
        )}
      </fieldset>
    </form>
  );
}

function AccountCard({ id, a, fields, manage, only, onTest, testing }: { id: string; a: Account; fields: { key: string; label: string }[]; manage: boolean; only: boolean; onTest: () => void; testing: boolean }) {
  const qc = useQueryClient();
  const [edit, setEdit] = React.useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin"] });
  const patch = useMutation({ mutationFn: (body: unknown) => api("PATCH", `/admin/providers/${id}/accounts/${a.id}`, body), onSuccess: refresh });
  const remove = useMutation({ mutationFn: () => api("DELETE", `/admin/providers/${id}/accounts/${a.id}`), onSuccess: refresh });
  const quota = (used: number, max: number | null) => (max == null ? `${fmtNumber(used)} · no limit` : `${fmtNumber(used)} of ${fmtNumber(max)}`);
  return (
    <li className="grid gap-2 rounded-md border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">{a.label} <span className="font-normal text-muted-foreground">· priority {a.priority}</span></p>
        <span className="flex flex-wrap gap-1"><StatusBadge status={a.status === "active" ? "active" : "inactive"} />{fields.length > 0 && <Badge tone={a.hasCredentials ? "good" : "critical"}>{a.hasCredentials ? "Key saved" : "No key"}</Badge>}{a.state === "open" && <Badge tone="critical">Paused after failures</Badge>}</span>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
        <div><dt className="text-muted-foreground">Calls today</dt><dd className="tabular">{quota(a.usedToday, a.dailyQuota)}</dd></div>
        <div><dt className="text-muted-foreground">Calls this month</dt><dd className="tabular">{quota(a.usedThisMonth, a.monthlyQuota)}</dd></div>
        <div><dt className="text-muted-foreground">Per minute</dt><dd className="tabular">{a.rateLimitPerMin == null ? "No limit" : `Up to ${fmtNumber(a.rateLimitPerMin)}`}</dd></div>
        {a.expiresAt && <div><dt className="text-muted-foreground">Expires</dt><dd>{fmtWhen(a.expiresAt)}</dd></div>}
      </dl>
      {a.lastError && a.state !== "closed" && <p className="text-xs text-muted-foreground">Last error: <code>{a.lastError}</code></p>}
      {manage && !edit && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setEdit(true)}>Edit</Button>
          <Button variant="outline" size="sm" disabled={testing} onClick={onTest}>Test</Button>
          <Button variant="outline" size="sm" disabled={patch.isPending} onClick={() => patch.mutate({ status: a.status === "active" ? "paused" : "active" })}>{a.status === "active" ? "Pause" : "Activate"}</Button>
          {!only && <ConfirmButton variant="ghost" size="sm" question={`Delete "${a.label}" and its saved key?`} confirmLabel="Delete" pending={remove.isPending} pendingLabel="Deleting…" onConfirm={() => remove.mutate()}>Delete</ConfirmButton>}
        </div>
      )}
      <ActionError error={patch.error ?? remove.error} />
      {edit && <AccountForm id={id} fields={fields} account={a} done={() => setEdit(false)} />}
    </li>
  );
}

function AccountForm({ id, fields, account, done }: { id: string; fields: { key: string; label: string }[]; account?: Account; done: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = React.useState({ label: account?.label ?? "", priority: String(account?.priority ?? 100), rateLimitPerMin: account?.rateLimitPerMin?.toString() ?? "", dailyQuota: account?.dailyQuota?.toString() ?? "", monthlyQuota: account?.monthlyQuota?.toString() ?? "" });
  const [creds, setCreds] = React.useState<Record<string, string>>({});
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => {
      const filled = fields.some((c) => (creds[c.key] ?? "").trim() !== "");
      const body = { label: f.label, priority: Number(f.priority), rateLimitPerMin: intOrNull(f.rateLimitPerMin), dailyQuota: intOrNull(f.dailyQuota), monthlyQuota: intOrNull(f.monthlyQuota), ...(filled ? { credentials: Object.fromEntries(fields.map((c) => [c.key, creds[c.key] ?? ""])) } : {}) };
      return account ? api("PATCH", `/admin/providers/${id}/accounts/${account.id}`, body) : api("POST", `/admin/providers/${id}/accounts`, body);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin"] }); done(); },
    onError: (e) => setErrors(e instanceof ApiError ? e.details : {}),
  });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const uid = account?.id ?? "new";
  return (
    <form noValidate className="grid gap-3 rounded-md border bg-muted/40 p-3" onSubmit={(e) => { e.preventDefault(); setErrors({}); save.mutate(); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Label" htmlFor={`a-label-${uid}`} error={errors.label}><Input id={`a-label-${uid}`} value={f.label} onChange={(e) => set({ label: e.target.value })} /></Field>
        <Field label="Priority" htmlFor={`a-pri-${uid}`} hint="Lower is used first." error={errors.priority}><Input id={`a-pri-${uid}`} inputMode="numeric" value={f.priority} onChange={(e) => set({ priority: e.target.value })} /></Field>
        <Field label="Calls per day" htmlFor={`a-day-${uid}`} hint="Empty for no limit." error={errors.dailyQuota}><Input id={`a-day-${uid}`} inputMode="numeric" value={f.dailyQuota} onChange={(e) => set({ dailyQuota: e.target.value })} /></Field>
        <Field label="Calls per month" htmlFor={`a-month-${uid}`} hint="Empty for no limit." error={errors.monthlyQuota}><Input id={`a-month-${uid}`} inputMode="numeric" value={f.monthlyQuota} onChange={(e) => set({ monthlyQuota: e.target.value })} /></Field>
        <Field label="Calls per minute" htmlFor={`a-min-${uid}`} hint="Empty for no limit." error={errors.rateLimitPerMin}><Input id={`a-min-${uid}`} inputMode="numeric" value={f.rateLimitPerMin} onChange={(e) => set({ rateLimitPerMin: e.target.value })} /></Field>
        {fields.map((c) => (
          <Field key={c.key} label={c.label} htmlFor={`a-cred-${c.key}-${uid}`} hint={account?.hasCredentials ? "A key is saved. Leave empty to keep it; it is never shown again." : "Stored encrypted. It is never shown again."} error={errors[`credentials.${c.key}`] ?? errors.credentials}>
            <Input id={`a-cred-${c.key}-${uid}`} type="password" autoComplete="off" value={creds[c.key] ?? ""} onChange={(e) => setCreds({ ...creds, [c.key]: e.target.value })} />
          </Field>
        ))}
      </div>
      <ActionError error={save.error} />
      <div className="flex gap-2"><Button type="submit" size="sm" disabled={save.isPending}>{save.isPending ? "Saving…" : account ? "Save account" : "Add account"}</Button><Button type="button" variant="ghost" size="sm" onClick={done}>Cancel</Button></div>
    </form>
  );
}
