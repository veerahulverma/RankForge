"use client";
import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark, BookmarkPlus, Check, CircleAlert, Link2, Loader2, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger, Popover, PopoverContent, PopoverTrigger, Sheet, SheetContent } from "@/components/ui/overlays";
import { SUBSCRIPTION_KEY } from "@/features/billing/plan-usage";
import { api, errorMessage } from "@/lib/api-client";
import { fmtNumber } from "@/lib/utils";
import { isDefaultView, type IdeasView } from "@/modules/keyword-research/view";
import type { ExportFormat } from "@/prototype/screens/ideas";

export interface KeywordList { id: string; name: string; description: string | null; keywords: number; createdAt: string; updatedAt: string }
export const LISTS_KEY = ["kw-lists"];
export const EXPORTS_KEY = ["kw-exports"];
export const useLists = (enabled = true) => useQuery({ queryKey: LISTS_KEY, enabled, queryFn: () => api<KeywordList[]>("GET", "/keywords/lists") });

/* ── Add to list ── */
interface AddResult { added: number; alreadyInList: number; total: number }
export function AddToListSheet({ keywords, seed, country, onClose }: { keywords: string[] | null; seed: string; country: string; onClose: () => void }) {
  const qc = useQueryClient();
  const lists = useLists(!!keywords);
  const [name, setName] = React.useState("");
  const [done, setDone] = React.useState<{ list: KeywordList; result: AddResult } | null>(null);
  const add = useMutation({
    mutationFn: async (target: KeywordList | { create: string }) => {
      const list = "create" in target ? await api<KeywordList>("POST", "/keywords/lists", { name: target.create }) : target;
      qc.invalidateQueries({ queryKey: LISTS_KEY });
      const result = await api<AddResult>("POST", `/keywords/lists/${list.id}/items`, { keywords, seed, country });
      return { list, result };
    },
    onSuccess: (r) => { setDone(r); setName(""); qc.invalidateQueries({ queryKey: LISTS_KEY }); qc.invalidateQueries({ queryKey: ["kw-list", r.list.id] }); },
  });
  const close = () => { setDone(null); add.reset(); setName(""); onClose(); };
  const n = keywords?.length ?? 0;
  return (
    <Sheet open={!!keywords} onOpenChange={(o) => !o && close()}>
      <SheetContent side="right" title="Add to a keyword list" description={`${fmtNumber(n)} ${n === 1 ? "keyword" : "keywords"} selected`}>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
          {done ? (
            <div role="status" className="grid gap-3">
              <p className="flex items-start gap-2 text-sm"><Check className="mt-0.5 size-4 shrink-0 text-good" /><span>Added {fmtNumber(done.result.added)} {done.result.added === 1 ? "keyword" : "keywords"} to <strong className="font-semibold">{done.list.name}</strong>.{done.result.alreadyInList > 0 && ` ${fmtNumber(done.result.alreadyInList)} ${done.result.alreadyInList === 1 ? "was" : "were"} already in the list.`}</span></p>
              <div className="flex flex-wrap gap-2"><Button asChild><Link href={`/keywords/lists/${done.list.id}`}>Open list</Link></Button><Button variant="outline" onClick={close}>Done</Button></div>
            </div>
          ) : (
            <>
              <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) add.mutate({ create: name.trim() }); }}>
                <label htmlFor="new-list-name" className="text-sm font-semibold">New list</label>
                <div className="flex gap-2">
                  <Input id="new-list-name" value={name} maxLength={80} placeholder="List name" onChange={(e) => setName(e.target.value)} />
                  <Button type="submit" disabled={!name.trim() || add.isPending}><Plus />Create and add</Button>
                </div>
              </form>
              <div className="grid gap-2">
                <p className="text-sm font-semibold">Your lists</p>
                {lists.isError ? <p role="alert" className="text-sm text-destructive">{errorMessage(lists.error)}</p> : !lists.data ? <p className="text-sm text-muted-foreground">Loading lists…</p> : lists.data.length === 0 ? <p className="text-sm text-muted-foreground">You have no lists yet. Create one above.</p> : (
                  <ul className="grid gap-1.5">
                    {lists.data.map((l) => (
                      <li key={l.id}>
                        <button type="button" disabled={add.isPending} onClick={() => add.mutate(l)} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md border px-3 text-left text-sm hover:bg-muted disabled:opacity-50">
                          <span className="min-w-0 truncate font-medium">{l.name}</span>
                          <span className="shrink-0 tabular text-xs text-muted-foreground">{fmtNumber(l.keywords)} keywords</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {add.isPending && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Adding keywords…</p>}
              {add.isError && <p role="alert" className="flex items-start gap-2 rounded-md border border-critical/30 bg-critical/10 p-2.5 text-sm"><CircleAlert className="mt-0.5 size-4 shrink-0 text-critical" /><span>{errorMessage(add.error)}</span></p>}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/* ── Saved filters and link sharing ── */
interface SavedFilter { id: string; name: string; view: IdeasView }
const SAVED_KEY = ["kw-saved-filters"];
export function ViewToolbar({ view, applyView }: { view: IdeasView; applyView: (v: IdeasView) => void }) {
  const qc = useQueryClient();
  const saved = useQuery({ queryKey: SAVED_KEY, queryFn: () => api<SavedFilter[]>("GET", "/keywords/saved-filters") });
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [copied, setCopied] = React.useState<"ok" | "blocked" | null>(null);
  const save = useMutation({ mutationFn: () => api<SavedFilter>("POST", "/keywords/saved-filters", { name: name.trim(), view }), onSuccess: () => { setOpen(false); setName(""); qc.invalidateQueries({ queryKey: SAVED_KEY }); } });
  const remove = useMutation({ mutationFn: (id: string) => api("DELETE", `/keywords/saved-filters/${id}`), onSettled: () => qc.invalidateQueries({ queryKey: SAVED_KEY }) });
  React.useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), 2500);
    return () => clearTimeout(t);
  }, [copied]);
  const copyLink = () => navigator.clipboard.writeText(window.location.href).then(() => setCopied("ok"), () => setCopied("blocked"));
  const plain = isDefaultView(view);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="outline"><Bookmark />Saved filters{saved.data?.length ? <span className="tabular text-xs text-muted-foreground">{saved.data.length}</span> : null}</Button></DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          <DropdownMenuLabel>Saved filters</DropdownMenuLabel>
          {saved.isError ? <p className="px-2 py-1.5 text-sm text-destructive">{errorMessage(saved.error)}</p> : !saved.data?.length ? <p className="px-2 py-1.5 text-sm text-muted-foreground">{saved.data ? "Nothing saved yet. Set some filters, then choose Save filters." : "Loading…"}</p> : saved.data.map((f) => (
            <div key={f.id} className="flex items-center">
              <DropdownMenuItem className="min-w-0 flex-1" onSelect={() => applyView(f.view)}><span className="truncate">{f.name}</span></DropdownMenuItem>
              <button type="button" aria-label={`Delete saved filter ${f.name}`} disabled={remove.isPending} onClick={() => remove.mutate(f.id)} className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"><Trash2 className="size-3.5" /></button>
            </div>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Popover open={open} onOpenChange={(o) => { if (o) save.reset(); setOpen(o); }}>
        <PopoverTrigger asChild><Button variant="outline" disabled={plain} title={plain ? "Set a filter, idea type or sort first" : "Save the current idea type, filters and sort"}><BookmarkPlus />Save filters</Button></PopoverTrigger>
        <PopoverContent align="start" className="w-72">
          <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) save.mutate(); }}>
            <label htmlFor="saved-filter-name" className="text-sm font-semibold">Name this filter</label>
            <Input id="saved-filter-name" autoFocus value={name} maxLength={80} placeholder="e.g. Low-competition questions" onChange={(e) => setName(e.target.value)} />
            <p className="text-xs text-muted-foreground">Saves the idea type, filters and sort. It can be applied to any keyword.</p>
            {save.isError && <p role="alert" className="text-xs text-destructive">{errorMessage(save.error)}</p>}
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" size="sm" disabled={!name.trim() || save.isPending}>{save.isPending ? "Saving…" : "Save"}</Button></div>
          </form>
        </PopoverContent>
      </Popover>
      <Button variant="outline" onClick={copyLink} title="Copy a link that opens this keyword with these filters and sort"><Link2 />{copied === "ok" ? "Link copied" : copied === "blocked" ? "Copy blocked by browser" : "Copy link"}</Button>
      <span role="status" className="sr-only">{copied === "ok" ? "Link copied to the clipboard" : ""}</span>
    </>
  );
}

/* ── Exports ── */
export interface ExportRow { id: string; format: ExportFormat; scope: string; filename: string; status: "queued" | "processing" | "ready" | "failed" | "expired"; rowCount: number | null; error: string | null; expiresAt: string | null; createdAt: string; completedAt: string | null }
export type ExportSource = { type: "ideas"; q: string; country: string; view: IdeasView; keywords?: string[] } | { type: "list"; listId: string };
export const exportUrl = (id: string) => `/api/v1/keywords/exports/${id}/download`;

/**
 * Starts an export, waits for the background job and then downloads the file. The status line it returns
 * stays on screen until dismissed, so a slow or failed export is never silent.
 */
export function useExport() {
  const qc = useQueryClient();
  const [state, setState] = React.useState<{ phase: "working" | "ready" | "failed"; text: string; id?: string } | null>(null);
  const run = React.useRef(0);
  const start = async (format: ExportFormat, source: ExportSource) => {
    const mine = ++run.current;
    setState({ phase: "working", text: "Preparing your export…" });
    try {
      let row = await api<ExportRow>("POST", "/keywords/exports", { format, source });
      qc.invalidateQueries({ queryKey: SUBSCRIPTION_KEY });
      qc.invalidateQueries({ queryKey: EXPORTS_KEY });
      for (let i = 0; (row.status === "queued" || row.status === "processing") && i < 90; i++) {
        await new Promise((r) => setTimeout(r, i < 5 ? 500 : 1500));
        if (run.current !== mine) return;
        row = await api<ExportRow>("GET", `/keywords/exports/${row.id}`);
      }
      qc.invalidateQueries({ queryKey: EXPORTS_KEY });
      if (run.current !== mine) return;
      if (row.status === "ready") {
        const a = document.createElement("a");
        a.href = exportUrl(row.id);
        a.download = row.filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setState({ phase: "ready", text: `${row.filename} is ready (${fmtNumber(row.rowCount)} rows). The download has started.`, id: row.id });
      } else if (row.status === "failed") {
        qc.invalidateQueries({ queryKey: SUBSCRIPTION_KEY });
        setState({ phase: "failed", text: row.error ?? "The export could not be created. Please try again." });
      } else setState({ phase: "working", text: "The export is taking longer than usual. It will appear under Exports when it is ready." });
    } catch (e) {
      if (run.current === mine) setState({ phase: "failed", text: errorMessage(e) });
    }
  };
  const node = state ? (
    <div role="status" data-testid="export-status" className="fixed inset-x-3 bottom-20 z-[60] mx-auto flex max-w-md items-start gap-2.5 rounded-md border bg-popover p-3 text-sm text-popover-foreground shadow-lg md:bottom-6">
      {state.phase === "working" ? <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground" /> : state.phase === "ready" ? <Check className="mt-0.5 size-4 shrink-0 text-good" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-critical" />}
      <span className="min-w-0 flex-1 break-words">{state.text} {state.phase === "ready" && state.id && <a className="font-medium text-link hover:underline" href={exportUrl(state.id)}>Download again</a>}{state.phase !== "failed" && <> · <Link className="font-medium text-link hover:underline" href="/keywords/exports">All exports</Link></>}</span>
      <button type="button" aria-label="Dismiss" onClick={() => { run.current++; setState(null); }} className="inline-flex size-7 shrink-0 items-center justify-center rounded-md hover:bg-muted"><X className="size-4" /></button>
    </div>
  ) : null;
  return { start, node, busy: state?.phase === "working" };
}
