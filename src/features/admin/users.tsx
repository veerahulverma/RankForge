"use client";
import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge, Progress, Skeleton } from "@/components/ui/display";
import { Checkbox, Field, Input, NativeSelect } from "@/components/ui/form";
import { Sheet, SheetContent } from "@/components/ui/overlays";
import { api } from "@/lib/api-client";
import { fmtDate } from "@/lib/utils";
import { useDebounced } from "@/prototype/context";
import { ConfirmButton } from "@/components/ui/confirm";
import { ActionError, fmtLimit, fmtWhen, LoadError, PagedTable, Section, StatusBadge, useCan, type Column } from "./shared";

interface UserRow { id: string; email: string; name: string | null; status: string; emailVerifiedAt: string | null; twoFactor: boolean; lastLoginAt: string | null; createdAt: string; roles: string[]; plan: string | null }
interface Usage { key: string; name: string; unit: string; period: string; limit: number | null; used: number; remaining: number | null; resetsAt: string | null; source: "override" | "plan" | "none" }
interface UserDetail extends Omit<UserRow, "plan"> {
  suspendedUntil: string | null;
  plan: { slug: string; name: string; isDefault: boolean; periodEnd: string | null } | null;
  usage: Usage[];
  overrides: { key: string; value: number | null; expiresAt: string | null; reason: string | null }[];
  sessions: { id: string; kind: string; ip: string | null; createdAt: string; lastSeenAt: string | null }[];
  logins: { success: boolean; reason: string | null; ip: string | null; createdAt: string }[];
  searches: { keyword: string; country: string; createdAt: string }[];
}
interface RoleInfo { key: string; name: string; isSystem: boolean }
interface PlanInfo { slug: string; name: string; archivedAt: string | null }

const COLUMNS: Column<UserRow>[] = [
  { key: "email", header: "User", cell: (u) => <span className="block truncate">{u.email}</span> },
  { key: "name", header: "Name", cell: (u) => <span className="block truncate">{u.name || "—"}</span>, hideOnMobile: true },
  { key: "status", header: "Status", cell: (u) => <StatusBadge status={u.status} /> },
  { key: "roles", header: "Roles", cell: (u) => <span className="flex flex-wrap gap-1">{u.roles.length ? u.roles.map((r) => <Badge key={r} tone={r === "user" ? "muted" : "primary"}>{r}</Badge>) : "—"}</span>, hideOnMobile: true },
  { key: "plan", header: "Plan", cell: (u) => u.plan ?? <span className="text-muted-foreground">Default</span>, hideOnMobile: true },
  { key: "login", header: "Last sign-in", cell: (u) => <span className="whitespace-nowrap">{fmtWhen(u.lastLoginAt)}</span>, hideOnMobile: true },
  { key: "created", header: "Joined", cell: (u) => <span className="whitespace-nowrap">{fmtDate(u.createdAt)}</span>, hideOnMobile: true },
];

export function Users() {
  const [search, setSearch] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [role, setRole] = React.useState("");
  const [open, setOpen] = React.useState<string | null>(null);
  const term = useDebounced(search.trim(), 300);
  const roles = useQuery({ queryKey: ["admin", "roles"], queryFn: () => api<{ roles: RoleInfo[] }>("GET", "/admin/roles") });
  const qs = new URLSearchParams();
  if (term) qs.set("search", term);
  if (status) qs.set("status", status);
  if (role) qs.set("role", role);
  return (
    <Section title="Users" description="Search accounts, then open one to manage its status, roles, plan and limits." flush>
      <div className="flex flex-wrap gap-2 px-4 pb-3">
        <Input aria-label="Search users" placeholder="Search by email or name" value={search} onChange={(e) => setSearch(e.target.value)} className="min-w-48 flex-1 sm:max-w-xs" />
        <NativeSelect aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className="w-40">
          <option value="">Any status</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="banned">Banned</option>
        </NativeSelect>
        <NativeSelect aria-label="Filter by role" value={role} onChange={(e) => setRole(e.target.value)} className="w-44">
          <option value="">Any role</option>{roles.data?.roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
        </NativeSelect>
      </div>
      <PagedTable<UserRow> queryKey={["admin", "users"]} path={`/admin/users?${qs}`} columns={COLUMNS} rowKey={(u) => u.id} onRow={(u) => setOpen(u.id)} empty="No users match these filters." label="Users" />
      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent title="User" description="Changes are recorded in the audit log." className="w-[min(34rem,96vw)]">
          {open && <UserPanel id={open} roles={roles.data?.roles ?? []} />}
        </SheetContent>
      </Sheet>
    </Section>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="grid gap-2.5 border-b px-4 py-4 last:border-b-0"><h3 className="text-sm font-semibold">{title}</h3>{children}</section>;
}

function UserPanel({ id, roles }: { id: string; roles: RoleInfo[] }) {
  const can = useCan();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "user", id], queryFn: () => api<UserDetail>("GET", `/admin/users/${id}`) });
  const plans = useQuery({ queryKey: ["admin", "plans"], enabled: can("billing.read"), queryFn: () => api<PlanInfo[]>("GET", "/admin/plans") });
  const [reason, setReason] = React.useState("");
  const act = useMutation({
    mutationFn: (a: { method: "POST" | "PUT" | "DELETE"; path: string; body?: unknown }) => api(a.method, `/admin/users/${id}/${a.path}`, a.body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin", "user", id] }); qc.invalidateQueries({ queryKey: ["admin", "users"] }); },
  });
  if (q.isError) return <LoadError error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <div className="grid gap-3 p-4"><Skeleton className="h-16" /><Skeleton className="h-28" /><Skeleton className="h-28" /></div>;
  const u = q.data;
  const busy = act.isPending;
  const setStatus = (status: "active" | "suspended" | "banned") => {
    act.mutate({ method: "POST", path: "status", body: { status, reason: reason.trim() || undefined } });
  };
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <Group title="Account">
        <div className="min-w-0">
          <p className="truncate font-medium">{u.email}</p>
          <p className="truncate text-sm text-muted-foreground">{u.name || "No name"} · joined {fmtDate(u.createdAt)}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <StatusBadge status={u.status} />
          <Badge tone={u.emailVerifiedAt ? "good" : "warning"}>{u.emailVerifiedAt ? "Email verified" : "Email not verified"}</Badge>
          <Badge tone={u.twoFactor ? "good" : "muted"}>{u.twoFactor ? "2FA on" : "2FA off"}</Badge>
        </div>
        <ActionError error={act.error} />
        {can("users.suspend") && (
          <div className="grid gap-2">
            {u.status === "active" && <Field label="Reason (kept in the audit log)" htmlFor="u-reason"><Input id="u-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} /></Field>}
            <div className="flex flex-wrap gap-2">
              {u.status === "active" ? (<>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => setStatus("suspended")}>Suspend</Button>
                <ConfirmButton variant="destructive" size="sm" disabled={busy} question="Ban this account? They are signed out and cannot sign in." confirmLabel="Ban" onConfirm={() => setStatus("banned")}>Ban</ConfirmButton>
              </>) : <Button size="sm" disabled={busy} onClick={() => setStatus("active")}>Reactivate</Button>}
            </div>
          </div>
        )}
      </Group>

      <Group title="Roles">
        {can("roles.manage") ? <RoleEditor key={u.roles.join()} current={u.roles} roles={roles} busy={busy} onSave={(next) => act.mutate({ method: "PUT", path: "roles", body: { roles: next } })} />
          : <p className="flex flex-wrap gap-1 text-sm">{u.roles.length ? u.roles.map((r) => <Badge key={r} tone="primary">{r}</Badge>) : "No roles"}</p>}
      </Group>

      <Group title="Plan">
        <p className="text-sm">{u.plan ? <><span className="font-medium">{u.plan.name}</span>{u.plan.isDefault ? " (default plan, no subscription)" : u.plan.periodEnd ? ` · until ${fmtDate(u.plan.periodEnd)}` : " · no end date"}</> : "No plan applies to this user."}</p>
        {can("subscriptions.manage") && plans.data && (
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Assign a plan (no charge)" htmlFor="u-plan" className="min-w-40 flex-1">
              <NativeSelect id="u-plan" value="" disabled={busy} onChange={(e) => e.target.value && act.mutate({ method: "PUT", path: "plan", body: { plan: e.target.value } })}>
                <option value="">Choose a plan…</option>{plans.data.filter((p) => !p.archivedAt).map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
              </NativeSelect>
            </Field>
            {u.plan && !u.plan.isDefault && <Button variant="outline" disabled={busy} onClick={() => act.mutate({ method: "PUT", path: "plan", body: { plan: null } })}>Remove subscription</Button>}
          </div>
        )}
      </Group>

      <Group title="Limits and usage">
        {u.usage.length === 0 && <p className="text-sm text-muted-foreground">No limits are defined.</p>}
        <ul className="grid gap-3">
          {u.usage.map((l) => <UsageRow key={`${l.key}:${l.limit}:${l.source}`} l={l} editable={can("limits.manage")} busy={busy} act={act.mutate} />)}
        </ul>
        {can("limits.manage") && u.usage.length > 0 && <div><Button variant="outline" size="sm" disabled={busy} onClick={() => act.mutate({ method: "POST", path: "usage-reset", body: {} })}>Reset all usage</Button></div>}
      </Group>

      <Group title={`Active sessions (${u.sessions.length})`}>
        {u.sessions.length ? <ul className="grid gap-1 text-sm">{u.sessions.map((s) => <li key={s.id} className="flex justify-between gap-3"><span>{s.kind} · {s.ip ?? "unknown IP"}</span><span className="text-muted-foreground">{fmtWhen(s.lastSeenAt ?? s.createdAt)}</span></li>)}</ul> : <p className="text-sm text-muted-foreground">Not signed in anywhere.</p>}
        {can("users.sessions.revoke") && u.sessions.length > 0 && <div><Button variant="outline" size="sm" disabled={busy} onClick={() => act.mutate({ method: "POST", path: "revoke-sessions" })}>Sign out everywhere</Button></div>}
      </Group>

      <Group title="Recent sign-in attempts">
        {u.logins.length ? <ul className="grid gap-1 text-sm">{u.logins.map((l, i) => <li key={i} className="flex justify-between gap-3"><span className="flex items-center gap-2"><StatusBadge status={l.success ? "success" : "failed"} />{l.reason ?? ""}</span><span className="text-muted-foreground">{fmtWhen(l.createdAt)}</span></li>)}</ul> : <p className="text-sm text-muted-foreground">None recorded.</p>}
      </Group>

      <Group title="Recent keyword searches">
        {u.searches.length ? <ul className="grid gap-1 text-sm">{u.searches.map((s, i) => <li key={i} className="flex justify-between gap-3"><span className="truncate">{s.keyword} <span className="text-muted-foreground">· {s.country}</span></span><span className="shrink-0 text-muted-foreground">{fmtWhen(s.createdAt)}</span></li>)}</ul> : <p className="text-sm text-muted-foreground">No searches yet.</p>}
      </Group>
    </div>
  );
}

function RoleEditor({ current, roles, busy, onSave }: { current: string[]; roles: RoleInfo[]; busy: boolean; onSave: (r: string[]) => void }) {
  const [sel, setSel] = React.useState(current);
  const dirty = [...sel].sort().join() !== [...current].sort().join();
  return (
    <div className="grid gap-2">
      <div className="grid gap-1.5 sm:grid-cols-2">
        {roles.map((r) => (
          <label key={r.key} className="flex min-h-9 items-center gap-2 text-sm">
            <Checkbox checked={sel.includes(r.key)} onCheckedChange={(c) => setSel((s) => (c ? [...s, r.key] : s.filter((k) => k !== r.key)))} />{r.name}
          </label>
        ))}
      </div>
      <div><Button size="sm" disabled={!dirty || busy} onClick={() => onSave(sel)}>Save roles</Button></div>
    </div>
  );
}

function UsageRow({ l, editable, busy, act }: { l: Usage; editable: boolean; busy: boolean; act: (a: { method: "POST" | "PUT" | "DELETE"; path: string; body?: unknown }) => void }) {
  const [value, setValue] = React.useState(l.source === "override" && l.limit !== null ? String(l.limit) : "");
  const pct = l.limit === null ? 0 : l.limit === 0 ? 100 : (l.used / l.limit) * 100;
  const n = Number(value);
  const valid = value.trim() !== "" && Number.isInteger(n) && n >= 0;
  return (
    <li className="grid gap-1.5 rounded-md border p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{l.name}</span>
        <span className="tabular text-muted-foreground">{l.period === "request" ? `${fmtLimit(l.limit)} per request` : `${l.used.toLocaleString()} of ${fmtLimit(l.limit)} this ${l.period.replace("_", " ")}`}</span>
      </div>
      {l.period !== "request" && l.limit !== null && <Progress value={pct} tone={pct >= 100 ? "critical" : pct >= 80 ? "warning" : "primary"} label={`${l.name} used`} />}
      <p className="text-xs text-muted-foreground">Value from: {l.source === "override" ? "override for this user" : l.source === "plan" ? "the user's plan" : "nowhere — not included in the plan"}</p>
      {editable && (
        <div className="flex flex-wrap items-center gap-2">
          <Input aria-label={`Override for ${l.name}`} inputMode="numeric" size="sm" placeholder="Override value" className="w-32" value={value} onChange={(e) => setValue(e.target.value)} />
          <Button variant="outline" size="sm" disabled={busy || !valid} onClick={() => act({ method: "PUT", path: `overrides/${l.key}`, body: { value: n } })}>Set</Button>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => act({ method: "PUT", path: `overrides/${l.key}`, body: { value: null } })}>Unlimited</Button>
          {l.source === "override" && <Button variant="ghost" size="sm" disabled={busy} onClick={() => act({ method: "DELETE", path: `overrides/${l.key}` })}>Remove override</Button>}
          {l.period !== "request" && l.used > 0 && <Button variant="ghost" size="sm" disabled={busy} onClick={() => act({ method: "POST", path: "usage-reset", body: { limit: l.key } })}>Reset usage</Button>}
        </div>
      )}
    </li>
  );
}
