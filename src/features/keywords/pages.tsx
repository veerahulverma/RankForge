"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, CircleAlert, Download, FileDown, FolderOpen, ListChecks, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, Skeleton, type BadgeTone } from "@/components/ui/display";
import { Checkbox, Input, Textarea } from "@/components/ui/form";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/overlays";
import { useSubscription } from "@/features/billing/plan-usage";
import { api, ApiError, errorMessage } from "@/lib/api-client";
import { fmtCurrency, fmtDate, fmtNumber, MISSING } from "@/lib/utils";
import type { Intent } from "@/modules/keyword-research/types";
import { CountrySelect, DifficultyBadge, EmptyState, IntentBadge, PageHeader } from "@/prototype/bits";
import { useProto } from "@/prototype/context";
import type { ExportFormat } from "@/prototype/screens/ideas";
import { ConfirmButton } from "@/components/ui/confirm";
import { MAX_KEYWORDS_PER_REQUEST } from "@/modules/platform/constants";
import { ActionError as Inline } from "@/features/admin/shared";
import { EXPORTS_KEY, exportUrl, LISTS_KEY, useExport, useLists, type ExportRow, type KeywordList } from "./tools";

const FORMATS: [ExportFormat, string][] = [["csv", "CSV"], ["xlsx", "Excel (XLSX)"], ["json", "JSON"]];
function Problem({ error, retry }: { error: unknown; retry?: () => void }) {
  return <EmptyState icon={<CircleAlert className="size-5" />} title="This could not be loaded" body={errorMessage(error)} action={retry && <Button variant="outline" onClick={retry}>Try again</Button>} />;
}
function ConfirmDelete({ label, onConfirm, pending }: { label: string; onConfirm: () => void; pending?: boolean }) {
  return <ConfirmButton variant="ghost" size="icon-sm" aria-label={label} title={label} confirmLabel="Delete" pending={pending} pendingLabel="Deleting…" onConfirm={onConfirm}><Trash2 /></ConfirmButton>;
}
/** The plan's allowance for a capacity limit, when one applies. */
function useAllowance(key: string) {
  const sub = useSubscription();
  const l = sub.data?.usage.find((u) => u.key === key);
  return l ? l.limit : undefined;
}

/* ── All lists ── */
export function KeywordListsPage() {
  const qc = useQueryClient();
  const lists = useLists();
  const cap = useAllowance("keyword.lists");
  const [name, setName] = React.useState("");
  const [editing, setEditing] = React.useState<{ id: string; name: string } | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: LISTS_KEY });
  const create = useMutation({ mutationFn: () => api<KeywordList>("POST", "/keywords/lists", { name: name.trim() }), onSuccess: () => { setName(""); refresh(); } });
  const rename = useMutation({ mutationFn: (a: { id: string; name: string }) => api("PATCH", `/keywords/lists/${a.id}`, { name: a.name.trim() }), onSuccess: () => { setEditing(null); refresh(); } });
  const remove = useMutation({ mutationFn: (id: string) => api("DELETE", `/keywords/lists/${id}`), onSuccess: refresh });
  const count = lists.data?.length ?? 0;
  return (
    <div>
      <PageHeader title="Keyword lists" description={`Keep the keywords you want to work on.${typeof cap === "number" ? ` ${fmtNumber(count)} of ${fmtNumber(cap)} lists used on your plan.` : ""}`} />
      <Card className="mb-4"><CardContent className="p-4">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) create.mutate(); }}>
          <div className="grid min-w-0 flex-1 basis-64 gap-1.5"><label htmlFor="list-name" className="text-sm font-medium">New list</label><Input id="list-name" value={name} maxLength={80} placeholder="e.g. Spring campaign" onChange={(e) => setName(e.target.value)} /></div>
          <Button type="submit" disabled={!name.trim() || create.isPending}><Plus />{create.isPending ? "Creating…" : "Create list"}</Button>
        </form>
        <div className="mt-2 empty:hidden">{create.error instanceof ApiError && create.error.code === "limit_exceeded" ? <p role="alert" className="text-sm text-destructive">{create.error.message} <Link className="font-medium text-link hover:underline" href="/settings?tab=plan">See plans</Link></p> : <Inline error={create.error} />}</div>
      </CardContent></Card>
      <Card className="overflow-hidden">
        {lists.isError ? <Problem error={lists.error} retry={() => lists.refetch()} /> : !lists.data ? <div className="grid gap-2 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10" />)}</div> : lists.data.length === 0 ? (
          <EmptyState icon={<FolderOpen className="size-5" />} title="No lists yet" body="Create a list above, or select keywords in Keyword ideas and choose “Add to list”." />
        ) : (
          <ul className="divide-y">
            {lists.data.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                {editing?.id === l.id ? (
                  <form className="flex min-w-0 flex-1 basis-64 flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (editing.name.trim()) rename.mutate(editing); }}>
                    <Input aria-label="List name" autoFocus className="min-w-0 flex-1" value={editing.name} maxLength={80} onChange={(e) => setEditing({ id: l.id, name: e.target.value })} />
                    <Button type="submit" size="sm" disabled={!editing.name.trim() || rename.isPending}>Save</Button><Button type="button" variant="ghost" size="sm" onClick={() => { setEditing(null); rename.reset(); }}>Cancel</Button>
                    <span className="w-full empty:hidden"><Inline error={rename.error} /></span>
                  </form>
                ) : (
                  <>
                    <Link href={`/keywords/lists/${l.id}`} className="min-w-0 flex-1 basis-48 truncate text-sm font-semibold text-link hover:underline">{l.name}</Link>
                    <span className="tabular text-sm text-muted-foreground">{fmtNumber(l.keywords)} {l.keywords === 1 ? "keyword" : "keywords"}</span>
                    <span className="hidden text-xs text-muted-foreground sm:inline">Updated {fmtDate(l.updatedAt)}</span>
                    <span className="ml-auto inline-flex items-center gap-1">
                      <Button variant="ghost" size="icon-sm" aria-label={`Rename ${l.name}`} title="Rename" onClick={() => { rename.reset(); setEditing({ id: l.id, name: l.name }); }}><Pencil /></Button>
                      <ConfirmDelete label={`Delete ${l.name}`} pending={remove.isPending && remove.variables === l.id} onConfirm={() => remove.mutate(l.id)} />
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <div className="mt-2"><Inline error={remove.error} /></div>
    </div>
  );
}

/* ── One list ── */
interface Snapshot { intent?: Intent | null; volume?: number | null; difficulty?: number | null; cpc?: number | null; source?: { providerName: string; isMock: boolean }; fetchedAt?: string }
interface Item { id: string; keyword: string; country: string; metrics: Snapshot; notes: string | null; tags: string[]; createdAt: string }
interface Detail { list: KeywordList; items: Item[]; total: number }
const PAGE = 50;

function NoteCell({ item, listId }: { item: Item; listId: string }) {
  const qc = useQueryClient();
  const [text, setText] = React.useState<string | null>(null);
  const save = useMutation({ mutationFn: () => api("PATCH", `/keywords/lists/${listId}/items/${item.id}`, { notes: text?.trim() ? text.trim() : null }), onSuccess: () => { setText(null); qc.invalidateQueries({ queryKey: ["kw-list", listId] }); } });
  if (text === null) return <button type="button" title="Edit note" onClick={() => setText(item.notes ?? "")} className="block min-h-8 w-full max-w-64 truncate rounded-md px-1.5 text-left text-sm hover:bg-muted">{item.notes || <span className="text-muted-foreground">Add a note</span>}</button>;
  return (
    <form className="flex min-w-56 items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Input aria-label={`Note for ${item.keyword}`} autoFocus size="sm" value={text} maxLength={500} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setText(null)} />
      <Button type="submit" size="sm" disabled={save.isPending}>Save</Button>
      {save.isError && <span role="alert" className="text-xs text-destructive">{errorMessage(save.error)}</span>}
    </form>
  );
}

export function KeywordListPage({ id }: { id: string }) {
  const qc = useQueryClient();
  const router = useRouter();
  const { country: defaultCountry } = useProto();
  const [page, setPage] = React.useState(1);
  const [search, setSearch] = React.useState("");
  const [term, setTerm] = React.useState("");
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [adding, setAdding] = React.useState(false);
  const [text, setText] = React.useState("");
  const [country, setCountry] = React.useState(defaultCountry);
  const exp = useExport();
  const cap = useAllowance("keyword.list_keywords");
  React.useEffect(() => {
    const t = setTimeout(() => { setTerm(search.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [search]);
  const q = useQuery({
    queryKey: ["kw-list", id, page, term],
    placeholderData: (prev) => prev,
    queryFn: async (): Promise<Detail> => {
      const res = await fetch(`/api/v1/keywords/lists/${id}?page=${page}&pageSize=${PAGE}${term ? `&search=${encodeURIComponent(term)}` : ""}`, { credentials: "same-origin" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json) throw new ApiError(res.status, json?.error?.code ?? "internal_error", json?.error?.message ?? "Something went wrong. Please try again.");
      return { list: json.data.list, items: json.data.items, total: json.meta.total };
    },
  });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["kw-list", id] }); qc.invalidateQueries({ queryKey: LISTS_KEY }); };
  const words = text.split(/[\n,]+/).map((w) => w.trim()).filter(Boolean);
  const add = useMutation({ mutationFn: () => api<{ added: number; alreadyInList: number }>("POST", `/keywords/lists/${id}/items`, { keywords: words, country }), onSuccess: () => { setText(""); refresh(); } });
  const remove = useMutation({ mutationFn: (ids: string[]) => api("POST", `/keywords/lists/${id}/items/remove`, { ids }), onSuccess: () => { setSelected(new Set()); refresh(); } });
  const removeList = useMutation({ mutationFn: () => api("DELETE", `/keywords/lists/${id}`), onSuccess: () => { qc.invalidateQueries({ queryKey: LISTS_KEY }); router.push("/keywords/lists"); } });

  if (q.isError) {
    const gone = q.error instanceof ApiError && (q.error.status === 404 || q.error.status === 422);
    return gone ? <EmptyState icon={<FolderOpen className="size-5" />} title="This list does not exist" body="It may have been deleted." action={<Button asChild><Link href="/keywords/lists">All lists</Link></Button>} /> : <Problem error={q.error} retry={() => q.refetch()} />;
  }
  if (!q.data) return <div className="grid gap-4"><Skeleton className="h-14" /><Skeleton className="h-72" /></div>;
  const { list, items, total } = q.data;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const ids = items.map((i) => i.id);
  const allOn = ids.length > 0 && ids.every((i) => selected.has(i));
  const toggle = (i: string) => setSelected((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  return (
    <div>
      <p className="mb-2 text-sm"><Link href="/keywords/lists" className="inline-flex items-center gap-1 text-link hover:underline"><ChevronLeft className="size-4" />All lists</Link></p>
      <PageHeader
        title={list.name}
        description={`${fmtNumber(list.keywords)} ${list.keywords === 1 ? "keyword" : "keywords"}${typeof cap === "number" ? ` of ${fmtNumber(cap)} allowed per list on your plan` : ""}. Numbers are as they were when each keyword was saved.`}
        actions={
          <>
            <Button variant="outline" onClick={() => { add.reset(); setAdding((a) => !a); }}><Plus />Add keywords</Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button disabled={list.keywords === 0 || exp.busy}><Download />Export</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end"><DropdownMenuLabel>Export the whole list</DropdownMenuLabel>{FORMATS.map(([f, label]) => <DropdownMenuItem key={f} onSelect={() => exp.start(f, { type: "list", listId: id })}>{label}</DropdownMenuItem>)}</DropdownMenuContent>
            </DropdownMenu>
            <ConfirmDelete label="Delete this list" pending={removeList.isPending} onConfirm={() => removeList.mutate()} />
          </>
        }
      />
      {adding && (
        <Card className="mb-4"><CardContent className="grid gap-3 p-4">
          <div className="grid gap-1.5"><label htmlFor="add-keywords" className="text-sm font-medium">Keywords to add</label><Textarea id="add-keywords" rows={4} value={text} placeholder={"One keyword per line, or separated by commas"} onChange={(e) => setText(e.target.value)} /><p className="text-xs text-muted-foreground">Keywords typed here are saved without numbers. To save a keyword with its numbers, add it from Keyword ideas.</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <CountrySelect value={country} onChange={setCountry} className="w-48" />
            <Button disabled={!words.length || words.length > MAX_KEYWORDS_PER_REQUEST || add.isPending} onClick={() => add.mutate()}>{add.isPending ? "Adding…" : `Add ${words.length ? fmtNumber(words.length) : ""} ${words.length === 1 ? "keyword" : "keywords"}`}</Button>
            {words.length > MAX_KEYWORDS_PER_REQUEST && <span role="alert" className="text-sm text-destructive">Add up to {MAX_KEYWORDS_PER_REQUEST.toLocaleString("en-US")} keywords at a time.</span>}
            {add.isSuccess && <span role="status" className="text-sm text-good">Added {fmtNumber(add.data.added)}{add.data.alreadyInList ? `, ${fmtNumber(add.data.alreadyInList)} already in the list` : ""}.</span>}
          </div>
          <Inline error={add.error} />
        </CardContent></Card>
      )}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
          {selected.size > 0 ? (
            <span className="flex flex-wrap items-center gap-2 text-sm"><span className="font-semibold tabular">{fmtNumber(selected.size)} selected</span><Button variant="outline" size="sm" disabled={remove.isPending} onClick={() => remove.mutate([...selected])}><Trash2 />{remove.isPending ? "Removing…" : "Remove from list"}</Button><Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Clear</Button></span>
          ) : <span className="text-sm text-muted-foreground"><span data-testid="list-total" className="font-semibold tabular text-foreground">{fmtNumber(total)}</span> {term ? "matching" : ""} {total === 1 ? "keyword" : "keywords"}</span>}
          <div className="relative ml-auto w-full sm:w-64"><Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Search this list" size="sm" className="pl-8" placeholder="Search this list" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        </div>
        <Inline error={remove.error} />
        {total === 0 ? (
          <EmptyState icon={<ListChecks className="size-5" />} title={term ? "No keywords match your search" : "This list is empty"} body={term ? "Try a different word." : "Add keywords here, or select them in Keyword ideas and choose “Add to list”."} action={term ? <Button variant="outline" onClick={() => setSearch("")}>Clear search</Button> : <Button asChild variant="outline"><Link href="/keywords">Find keywords</Link></Button>} />
        ) : (
          <>
            <div className="overflow-x-auto scrollbar-thin">
              <table className="w-full text-sm">
                <thead><tr className="bg-muted text-left text-xs font-semibold">
                  <th className="w-10 px-3 py-2"><Checkbox aria-label="Select all keywords on this page" checked={allOn ? true : ids.some((i) => selected.has(i)) ? "indeterminate" : false} onCheckedChange={(v) => setSelected((s) => { const n = new Set(s); ids.forEach((i) => (v ? n.add(i) : n.delete(i))); return n; })} /></th>
                  <th className="px-2 py-2">Keyword</th><th className="px-3 py-2">Country</th><th className="px-3 py-2">Intent</th><th className="px-3 py-2 text-right">Volume</th><th className="px-3 py-2 text-right">KD</th><th className="px-3 py-2 text-right">CPC</th><th className="px-3 py-2">Data from</th><th className="px-3 py-2">Note</th>
                </tr></thead>
                <tbody>
                  {items.map((i) => {
                    const m = i.metrics;
                    return (
                      <tr key={i.id} className="border-t hover:bg-muted/50">
                        <td className="px-3 py-1.5"><Checkbox aria-label={`Select ${i.keyword}`} checked={selected.has(i.id)} onCheckedChange={() => toggle(i.id)} /></td>
                        <td className="max-w-[60vw] px-2 py-1.5 md:max-w-xs"><Link href={`/keywords/overview?q=${encodeURIComponent(i.keyword)}&country=${i.country}`} className="block truncate font-medium text-link hover:underline" title={i.keyword}>{i.keyword}</Link></td>
                        <td className="px-3 py-1.5 text-muted-foreground">{i.country}</td>
                        <td className="px-3 py-1.5">{m.source ? <IntentBadge intent={m.intent ?? null} /> : MISSING}</td>
                        <td className="px-3 py-1.5 text-right tabular">{fmtNumber(m.volume)}</td>
                        <td className="px-3 py-1.5 text-right"><DifficultyBadge value={m.difficulty ?? null} /></td>
                        <td className="px-3 py-1.5 text-right tabular">{fmtCurrency(m.cpc)}</td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-xs text-muted-foreground">{m.source ? <>{m.source.isMock ? <Badge tone="warning">Sample data</Badge> : m.source.providerName}{m.fetchedAt && ` · ${fmtDate(m.fetchedAt)}`}</> : "Added by hand"}</td>
                        <td className="px-3 py-1.5"><NoteCell item={i} listId={id} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {pages > 1 && (
              <div className="flex items-center justify-end gap-1.5 border-t px-3 py-2 text-sm">
                <span className="tabular text-muted-foreground">Page {page} of {fmtNumber(pages)}</span>
                <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}><ChevronLeft /></Button>
                <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}><ChevronRight /></Button>
              </div>
            )}
          </>
        )}
      </Card>
      <div className="mt-2"><Inline error={removeList.error} /></div>
      {exp.node}
    </div>
  );
}

/* ── Exports ── */
const STATUS: Record<ExportRow["status"], { label: string; tone: BadgeTone }> = {
  queued: { label: "Waiting", tone: "muted" }, processing: { label: "Preparing", tone: "primary" }, ready: { label: "Ready", tone: "good" }, failed: { label: "Failed", tone: "critical" }, expired: { label: "Expired", tone: "muted" },
};
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export function KeywordExportsPage() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: EXPORTS_KEY, staleTime: 0,
    queryFn: () => api<ExportRow[]>("GET", "/keywords/exports"),
    // Keep checking while something is still being prepared.
    refetchInterval: (query) => (query.state.data?.some((e) => e.status === "queued" || e.status === "processing") ? 2000 : false),
  });
  const remove = useMutation({ mutationFn: (id: string) => api("DELETE", `/keywords/exports/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: EXPORTS_KEY }) });
  return (
    <div>
      <PageHeader title="Exports" description="Files you exported from keyword ideas and lists. Files are deleted automatically after they expire." />
      <Card className="overflow-hidden">
        {q.isError ? <Problem error={q.error} retry={() => q.refetch()} /> : !q.data ? <div className="grid gap-2 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10" />)}</div> : q.data.length === 0 ? (
          <EmptyState icon={<FileDown className="size-5" />} title="No exports yet" body="Use the Export button in Keyword ideas or in a keyword list." action={<Button asChild variant="outline"><Link href="/keywords">Find keywords</Link></Button>} />
        ) : (
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full text-sm">
              <thead><tr className="bg-muted text-left text-xs font-semibold"><th className="px-3 py-2">File</th><th className="px-3 py-2">Status</th><th className="px-3 py-2 text-right">Rows</th><th className="px-3 py-2">Created</th><th className="px-3 py-2">Available until</th><th aria-label="Actions" className="px-3 py-2" /></tr></thead>
              <tbody>
                {q.data.map((e) => (
                  <tr key={e.id} className="border-t">
                    <td className="max-w-[60vw] px-3 py-2 md:max-w-sm"><span className="block truncate font-medium" title={e.filename}>{e.filename}</span>{e.status === "failed" && e.error && <span className="block text-xs text-destructive">{e.error}</span>}</td>
                    <td className="px-3 py-2"><Badge tone={STATUS[e.status].tone}>{STATUS[e.status].label}</Badge></td>
                    <td className="px-3 py-2 text-right tabular">{fmtNumber(e.rowCount)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{when(e.createdAt)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{e.status === "ready" && e.expiresAt ? when(e.expiresAt) : MISSING}</td>
                    <td className="px-3 py-2"><span className="flex items-center justify-end gap-1">{e.status === "ready" && <Button asChild variant="outline" size="sm"><a href={exportUrl(e.id)} download={e.filename}><Download />Download</a></Button>}<ConfirmDelete label={`Delete ${e.filename}`} pending={remove.isPending && remove.variables === e.id} onConfirm={() => remove.mutate(e.id)} /></span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <div className="mt-2"><Inline error={remove.error} /></div>
    </div>
  );
}
