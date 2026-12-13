"use client";
import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Skeleton } from "@/components/ui/display";
import { Checkbox, Field, Input } from "@/components/ui/form";
import { Sheet, SheetContent } from "@/components/ui/overlays";
import { api, ApiError } from "@/lib/api-client";
import { ConfirmButton } from "@/components/ui/confirm";
import { ActionError, DataTable, LoadError, Section, useCan, type Column } from "./shared";

interface Role { key: string; name: string; description: string | null; isSystem: boolean; permissions: string[]; users: number }
interface Perm { key: string; module: string; description: string; reserved?: boolean }
interface RolesData { roles: Role[]; catalog: Perm[] }

export function Roles() {
  const can = useCan();
  const q = useQuery({ queryKey: ["admin", "roles"], queryFn: () => api<RolesData>("GET", "/admin/roles") });
  const [edit, setEdit] = React.useState<Role | "new" | null>(null);
  const manage = can("roles.manage");
  const columns: Column<Role>[] = [
    { key: "name", header: "Role", cell: (r) => r.name },
    { key: "type", header: "Type", cell: (r) => <Badge tone={r.isSystem ? "muted" : "primary"}>{r.isSystem ? "Built in" : "Custom"}</Badge> },
    { key: "perms", header: "Permissions", cell: (r) => (r.key === "super_admin" ? "All" : r.permissions.length), className: "tabular" },
    { key: "users", header: "Users", cell: (r) => r.users.toLocaleString(), className: "tabular" },
    { key: "desc", header: "Description", cell: (r) => <span className="block truncate text-muted-foreground">{r.description ?? "—"}</span>, hideOnMobile: true },
  ];
  return (
    <Section title="Roles and permissions" description="Built-in roles cannot be changed. Custom roles can hold any permissions you hold yourself." flush
      actions={manage ? <Button size="sm" onClick={() => setEdit("new")}><Plus />New role</Button> : undefined}>
      {q.isError ? <LoadError error={q.error} retry={() => q.refetch()} /> : !q.data ? <div className="p-4"><Skeleton className="h-40" /></div>
        : <DataTable columns={columns} rows={q.data.roles} rowKey={(r) => r.key} onRow={setEdit} empty="No roles." label="Roles" />}
      <Sheet open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <SheetContent title={edit === "new" ? "New role" : edit?.name ?? "Role"} description={edit !== "new" && edit?.isSystem ? "Built-in role: view only." : "Pick what holders of this role may do."} className="w-[min(34rem,96vw)]">
          {edit && q.data && <RoleForm key={edit === "new" ? "new" : edit.key} role={edit === "new" ? null : edit} catalog={q.data.catalog} canManage={manage} done={() => setEdit(null)} />}
        </SheetContent>
      </Sheet>
    </Section>
  );
}

function RoleForm({ role, catalog, canManage, done }: { role: Role | null; catalog: Perm[]; canManage: boolean; done: () => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const readOnly = !canManage || !!role?.isSystem;
  const [form, setForm] = React.useState({ key: role?.key ?? "", name: role?.name ?? "", description: role?.description ?? "" });
  const [perms, setPerms] = React.useState<string[]>(role?.permissions ?? []);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const ok = () => { qc.invalidateQueries({ queryKey: ["admin", "roles"] }); done(); };
  const save = useMutation({
    mutationFn: () => role
      ? api("PATCH", `/admin/roles/${role.key}`, { name: form.name, description: form.description, permissions: perms })
      : api("POST", "/admin/roles", { key: form.key, name: form.name, description: form.description || undefined, permissions: perms }),
    onSuccess: ok,
    onError: (e) => setErrors(e instanceof ApiError ? e.details : {}),
  });
  const remove = useMutation({ mutationFn: () => api("DELETE", `/admin/roles/${role!.key}`), onSuccess: ok });
  const modules = [...new Set(catalog.map((p) => p.module))];
  const all = role?.key === "super_admin";
  return (
    <form noValidate className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); setErrors({}); save.mutate(); }}>
      <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-4">
        {!role && <Field label="Key" htmlFor="r-key" hint="Lowercase letters, digits, hyphens. Cannot be changed later." error={errors.key}><Input id="r-key" value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value.toLowerCase() })} /></Field>}
        <Field label="Name" htmlFor="r-name" error={errors.name}><Input id="r-name" value={form.name} disabled={readOnly} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Description" htmlFor="r-desc" error={errors.description}><Input id="r-desc" value={form.description} disabled={readOnly} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-sm font-medium">Permissions</legend>
          {errors.permissions && <p role="alert" className="text-xs text-destructive">{errors.permissions}</p>}
          {modules.map((m) => (
            <div key={m} className="grid gap-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{m}</p>
              {catalog.filter((p) => p.module === m).map((p) => (
                <label key={p.key} className="flex items-start gap-2 text-sm">
                  <Checkbox className="mt-0.5" checked={all || perms.includes(p.key)} disabled={readOnly || !can(p.key)} onCheckedChange={(c) => setPerms((s) => (c ? [...s, p.key] : s.filter((k) => k !== p.key)))} />
                  <span><span className="block">{p.description}{p.reserved && <span className="ml-1.5 rounded border px-1 text-xs text-muted-foreground" title="No screen or API endpoint uses this permission yet. Granting it has no effect today.">Not used yet</span>}</span><code className="text-xs text-muted-foreground">{p.key}</code></span>
                </label>
              ))}
            </div>
          ))}
        </fieldset>
        <ActionError error={save.error ?? remove.error} />
      </div>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2 border-t p-4">
          <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : role ? "Save role" : "Create role"}</Button>
          {role && <ConfirmButton variant="outline" question={`Delete the role "${role.name}"?`} confirmLabel="Delete" pending={remove.isPending} pendingLabel="Deleting…" onConfirm={() => remove.mutate()}>Delete role</ConfirmButton>}
        </div>
      )}
    </form>
  );
}
