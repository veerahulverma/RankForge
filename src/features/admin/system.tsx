"use client";
import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge, Skeleton } from "@/components/ui/display";
import { Input, NativeSelect, Switch } from "@/components/ui/form";
import { api } from "@/lib/api-client";
import { ActionError, fmtWhen, LoadError, PagedTable, Section, StatusBadge, useCan, type Column } from "./shared";
import type { Plan } from "./plans";

/* ───────────── Activity ───────────── */
interface SearchRow { id: string; keyword: string; country: string; tool: string; params: { provider?: string; cached?: boolean } | null; createdAt: string; email: string }
interface RequestRow { id: string; traceId: string; provider: string | null; tool: string | null; capability: string; status: string; attempt: number; isFallback: boolean; latencyMs: number | null; errorCode: string | null; createdAt: string }
interface AuditRow { id: string; category: string; action: string; actorId: string | null; targetType: string | null; targetId: string | null; ip: string | null; createdAt: string }
interface JobRow { id: string; name: string; status: string; attempts: number; error: string | null; createdAt: string; finishedAt: string | null }
interface LoginRow { id: string; email: string | null; success: boolean; reason: string | null; ip: string | null; createdAt: string }
const when = <T extends { createdAt: string }>(): Column<T> => ({ key: "when", header: "When", cell: (r) => <span className="whitespace-nowrap">{fmtWhen(r.createdAt)}</span> });

const VIEWS = [
  { id: "searches", label: "Keyword searches", permission: "logs.read" },
  { id: "requests", label: "Provider requests", permission: "providers.read" },
  { id: "audit", label: "Audit log", permission: "audit.read" },
  { id: "logins", label: "Sign-in attempts", permission: "logs.read" },
  { id: "jobs", label: "Background jobs", permission: "jobs.read" },
] as const;

export function Activity() {
  const can = useCan();
  const views = VIEWS.filter((v) => can(v.permission));
  const [view, setView] = React.useState<string>(views[0]?.id ?? "");
  const [filter, setFilter] = React.useState("");
  const pick = (v: string) => { setView(v); setFilter(""); };
  const filterOptions: Record<string, { label: string; param: string; options: string[] }> = {
    requests: { label: "Outcome", param: "status", options: ["success", "cache_hit", "error", "timeout", "rate_limited"] },
    audit: { label: "Category", param: "category", options: ["auth", "admin", "user", "security", "billing", "system"] },
    logins: { label: "Result", param: "success", options: ["true", "false"] },
    jobs: { label: "Status", param: "status", options: ["queued", "active", "completed", "failed"] },
  };
  const fo = filterOptions[view];
  const qs = fo && filter ? `?${fo.param}=${filter}` : "";
  return (
    <Section title="Activity" description="What users and the system have been doing, newest first." flush>
      <div className="flex flex-wrap gap-2 px-4 pb-3">
        <NativeSelect aria-label="Activity type" className="w-52" value={view} onChange={(e) => pick(e.target.value)}>{views.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</NativeSelect>
        {fo && (
          <NativeSelect aria-label={fo.label} className="w-44" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">{fo.label}: any</option>
            {fo.options.map((o) => <option key={o} value={o}>{view === "logins" ? (o === "true" ? "Successful" : "Failed") : o.replace("_", " ")}</option>)}
          </NativeSelect>
        )}
      </div>
      {view === "searches" && <PagedTable<SearchRow> queryKey={["admin", "searches"]} path="/admin/searches" rowKey={(r) => r.id} empty="No searches yet." label="Keyword searches" columns={[
        when(), { key: "user", header: "User", cell: (r) => <span className="block truncate">{r.email}</span> }, { key: "kw", header: "Keyword", cell: (r) => <span className="block truncate">{r.keyword}</span> },
        { key: "country", header: "Country", cell: (r) => r.country }, { key: "provider", header: "Provider", cell: (r) => r.params?.provider ?? "—", hideOnMobile: true },
        { key: "cached", header: "Served from", cell: (r) => (r.params?.cached ? "Cache" : "Provider"), hideOnMobile: true },
      ]} />}
      {view === "requests" && <PagedTable<RequestRow> queryKey={["admin", "requests"]} path={`/admin/provider-requests${qs}`} rowKey={(r) => r.id} empty="No provider requests match." label="Provider requests" columns={[
        when(), { key: "provider", header: "Provider", cell: (r) => r.provider ?? "—" }, { key: "status", header: "Outcome", cell: (r) => <StatusBadge status={r.status} /> },
        { key: "latency", header: "Latency", cell: (r) => (r.latencyMs != null ? `${r.latencyMs} ms` : "—"), className: "tabular" },
        { key: "fallback", header: "Fallback", cell: (r) => (r.isFallback ? "Yes" : "No"), hideOnMobile: true }, { key: "error", header: "Error", cell: (r) => r.errorCode ?? "—", hideOnMobile: true },
        { key: "trace", header: "Trace", cell: (r) => <code className="text-xs">{r.traceId.slice(0, 8)}</code>, hideOnMobile: true },
      ]} />}
      {view === "audit" && <PagedTable<AuditRow> queryKey={["admin", "audit"]} path={`/admin/audit-logs${qs}`} rowKey={(r) => r.id} empty="No audit entries match." label="Audit log" columns={[
        when(), { key: "action", header: "Action", cell: (r) => <code className="text-xs">{r.action}</code> }, { key: "cat", header: "Category", cell: (r) => <Badge tone="muted">{r.category}</Badge> },
        { key: "target", header: "Target", cell: (r) => <span className="block truncate">{r.targetType ? `${r.targetType}: ${r.targetId ?? ""}` : "—"}</span>, hideOnMobile: true },
        { key: "actor", header: "Actor", cell: (r) => (r.actorId ? <code className="text-xs">{r.actorId.slice(0, 8)}</code> : "system"), hideOnMobile: true }, { key: "ip", header: "IP", cell: (r) => r.ip ?? "—", hideOnMobile: true },
      ]} />}
      {view === "logins" && <PagedTable<LoginRow> queryKey={["admin", "logins"]} path={`/admin/logins${qs}`} rowKey={(r) => r.id} empty="No sign-in attempts match." label="Sign-in attempts" columns={[
        when(), { key: "email", header: "Email", cell: (r) => <span className="block truncate">{r.email ?? "—"}</span> }, { key: "ok", header: "Result", cell: (r) => <StatusBadge status={r.success ? "success" : "failed"} /> },
        { key: "reason", header: "Reason", cell: (r) => r.reason ?? "—", hideOnMobile: true }, { key: "ip", header: "IP", cell: (r) => r.ip ?? "—", hideOnMobile: true },
      ]} />}
      {view === "jobs" && <PagedTable<JobRow> queryKey={["admin", "jobs"]} path={`/admin/jobs${qs}`} rowKey={(r) => r.id} empty="No background jobs match." label="Background jobs" columns={[
        when(), { key: "name", header: "Job", cell: (r) => r.name }, { key: "status", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
        { key: "attempts", header: "Attempts", cell: (r) => r.attempts, className: "tabular" }, { key: "done", header: "Finished", cell: (r) => <span className="whitespace-nowrap">{fmtWhen(r.finishedAt)}</span>, hideOnMobile: true },
        { key: "error", header: "Error", cell: (r) => <span className="block truncate">{r.error ?? "—"}</span>, hideOnMobile: true },
      ]} />}
    </Section>
  );
}

/* ───────────── System settings ───────────── */
interface Setting { key: string; label: string; description: string; type: string; value: boolean | string | number; isDefault: boolean; updatedAt: string | null }

export function SystemSettings() {
  const can = useCan();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "settings"], queryFn: () => api<Setting[]>("GET", "/admin/settings") });
  const plans = useQuery({ queryKey: ["admin", "plans"], enabled: can("billing.read"), queryFn: () => api<Plan[]>("GET", "/admin/plans") });
  const save = useMutation({ mutationFn: (a: { key: string; value: boolean | string | number }) => api("PUT", `/admin/settings/${a.key}`, { value: a.value }), onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "settings"] }) });
  return (
    <Section title="System settings" description="Applied immediately. Every change is recorded in the audit log.">
      {q.isError ? <LoadError error={q.error} retry={() => q.refetch()} /> : !q.data ? <Skeleton className="h-40" /> : (
        <ul className="grid max-w-2xl divide-y">
          {q.data.map((s) => (
            <li key={s.key} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0">
              <div className="min-w-0 flex-1 basis-64">
                <p className="text-sm font-medium" id={`set-${s.key}`}>{s.label}</p>
                <p className="text-xs text-muted-foreground">{s.description}</p>
              </div>
              {s.type === "boolean" ? <Switch aria-labelledby={`set-${s.key}`} checked={s.value === true} disabled={save.isPending} onCheckedChange={(c) => save.mutate({ key: s.key, value: c })} />
                : s.key === "billing.default_plan" && plans.data ? (
                  <NativeSelect aria-labelledby={`set-${s.key}`} className="w-44" value={String(s.value)} disabled={save.isPending} onChange={(e) => save.mutate({ key: s.key, value: e.target.value })}>
                    {plans.data.filter((p) => !p.archivedAt || p.slug === s.value).map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
                  </NativeSelect>
                ) : <TextSetting s={s} disabled={save.isPending} onSave={(v) => save.mutate({ key: s.key, value: s.type === "number" ? Number(v) : v })} />}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3"><ActionError error={save.error} /></div>
    </Section>
  );
}
function TextSetting({ s, disabled, onSave }: { s: Setting; disabled: boolean; onSave: (v: string) => void }) {
  const [v, setV] = React.useState(String(s.value));
  return <span className="flex gap-2"><Input aria-labelledby={`set-${s.key}`} className="w-40" value={v} onChange={(e) => setV(e.target.value)} /><Button variant="outline" disabled={disabled || v === String(s.value)} onClick={() => onSave(v)}>Save</Button></span>;
}
