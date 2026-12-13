"use client";
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton, type BadgeTone } from "@/components/ui/display";
import { useMe } from "@/features/app/pages";
import { apiList, errorMessage } from "@/lib/api-client";
import { cn } from "@/lib/utils";

/** What the signed-in person may do. The server checks every request again; this only decides what to show. */
export function useCan() {
  const me = useMe();
  const perms = me.data?.user.permissions;
  return React.useCallback((p: string) => !!perms && (perms.includes("*") || perms.includes(p)), [perms]);
}

export { fmtLimit, fmtMoney } from "@/lib/utils";
export const fmtWhen = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");

export function Section({ title, description, actions, children, flush }: { title: string; description?: string; actions?: React.ReactNode; children: React.ReactNode; flush?: boolean }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex w-full flex-wrap items-start justify-between gap-3">
          <div className="min-w-0"><CardTitle className="text-base">{title}</CardTitle>{description && <CardDescription className="mt-0.5">{description}</CardDescription>}</div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </CardHeader>
      <CardContent className={flush ? "px-0 pb-0" : undefined}>{children}</CardContent>
    </Card>
  );
}

export function LoadError({ error, retry }: { error: unknown; retry: () => void }) {
  return <div role="alert" className="flex flex-wrap items-center gap-3 p-4 text-sm text-destructive">{errorMessage(error)}<Button variant="outline" size="sm" onClick={retry}>Try again</Button></div>;
}
export function ActionError({ error }: { error: unknown }) {
  return error ? <p role="alert" className="text-sm text-destructive">{errorMessage(error)}</p> : null;
}

const STATUS_TONE: Record<string, BadgeTone> = {
  active: "good", success: "good", completed: "good", succeeded: "good", paid: "good", healthy: "good", closed: "good",
  cache_hit: "primary", queued: "muted", inactive: "muted", archived: "muted", half_open: "warning",
  suspended: "warning", rate_limited: "warning", timeout: "warning", degraded: "warning",
  banned: "critical", error: "critical", failed: "critical", open: "critical", down: "critical",
};
export function StatusBadge({ status }: { status: string | null | undefined }) {
  if (!status) return <span className="text-muted-foreground">—</span>;
  return <Badge tone={STATUS_TONE[status] ?? "neutral"}>{status.replace(/_/g, " ")}</Badge>;
}

export interface Column<T> { key: string; header: string; cell: (row: T) => React.ReactNode; className?: string; hideOnMobile?: boolean }

export function DataTable<T>({ columns, rows, rowKey, onRow, empty, label }: { columns: Column<T>[]; rows: T[]; rowKey: (r: T) => string; onRow?: (r: T) => void; empty: string; label: string }) {
  if (!rows.length) return <p className="px-4 py-8 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="overflow-x-auto scrollbar-thin">
      <table className="w-full min-w-max text-left text-sm" aria-label={label}>
        <thead>
          <tr className="border-y bg-muted/40 text-xs text-muted-foreground">
            {columns.map((c) => <th key={c.key} scope="col" className={cn("whitespace-nowrap px-4 py-2 font-medium", c.hideOnMobile && "hidden md:table-cell", c.className)}>{c.header}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r) => (
            <tr key={rowKey(r)} className={cn(onRow && "cursor-pointer hover:bg-muted/50")} onClick={onRow ? () => onRow(r) : undefined}>
              {columns.map((c, i) => (
                <td key={c.key} className={cn("max-w-72 px-4 py-2.5 align-middle", c.hideOnMobile && "hidden md:table-cell", c.className)}>
                  {i === 0 && onRow ? <button type="button" className="max-w-full text-left font-medium text-link hover:underline" onClick={(e) => { e.stopPropagation(); onRow(r); }}>{c.cell(r)}</button> : c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex items-center justify-between gap-3 border-t px-4 py-2.5 text-xs text-muted-foreground">
      <span className="tabular">{total === 0 ? "0 results" : `${((page - 1) * pageSize + 1).toLocaleString()}–${Math.min(page * pageSize, total).toLocaleString()} of ${total.toLocaleString()}`}</span>
      <div className="flex items-center gap-1">
        <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft /></Button>
        <span className="tabular px-1">Page {page} of {pages}</span>
        <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)}><ChevronRight /></Button>
      </div>
    </div>
  );
}

/** A paged admin list: fetches `path` with page/pageSize and renders table, pager, loading and error states. */
export function PagedTable<T>({ queryKey, path, columns, rowKey, onRow, empty, label, pageSize = 20 }: { queryKey: unknown[]; path: string; columns: Column<T>[]; rowKey: (r: T) => string; onRow?: (r: T) => void; empty: string; label: string; pageSize?: number }) {
  const [page, setPage] = React.useState(1);
  const [lastPath, setLastPath] = React.useState(path);
  if (lastPath !== path) { setLastPath(path); setPage(1); }
  const sep = path.includes("?") ? "&" : "?";
  const q = useQuery({ queryKey: [...queryKey, path, page], queryFn: () => apiList<T>(`${path}${sep}page=${page}&pageSize=${pageSize}`), placeholderData: (prev) => prev });
  if (q.isError) return <LoadError error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <div className="grid gap-2 p-4"><Skeleton className="h-9" /><Skeleton className="h-9" /><Skeleton className="h-9" /></div>;
  return (
    <div aria-busy={q.isFetching}>
      <DataTable columns={columns} rows={q.data.rows} rowKey={rowKey} onRow={onRow} empty={empty} label={label} />
      <Pager page={page} pageSize={pageSize} total={q.data.total} onPage={setPage} />
    </div>
  );
}

export function NoAccess({ what }: { what: string }) {
  return <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">Your role does not include access to {what}.</p>;
}
