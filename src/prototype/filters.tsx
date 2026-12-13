"use client";
import * as React from "react";
import { ChevronDown, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, NativeSelect, Switch } from "@/components/ui/form";
import { Popover, PopoverContent, PopoverTrigger, Sheet, SheetClose, SheetContent, SheetTrigger } from "@/components/ui/overlays";
import { INTENT_META, KD_BANDS, SERP_FEATURE_META } from "@/modules/keyword-research/constants";
import { ALL_FIELDS, countActiveFilters, type FieldAvailability } from "@/modules/keyword-research/query";
import { EMPTY_FILTERS, type Intent, type KeywordFilters, type SerpFeature } from "@/modules/keyword-research/types";
import { cn } from "@/lib/utils";

/** Which metrics the rows on screen carry. A filter on a missing metric is shown as unavailable instead of silently emptying the table. */
const FieldsContext = React.createContext<FieldAvailability>(ALL_FIELDS);
export const FieldsProvider = FieldsContext.Provider;
const useFields = () => React.useContext(FieldsContext);
export const UNAVAILABLE = "Not available from the current data source";
function Gate({ field, children }: { field: keyof FieldAvailability; children: React.ReactNode }) {
  if (useFields()[field]) return <>{children}</>;
  return (
    <fieldset disabled className="grid gap-1.5">
      <div className="opacity-50">{children}</div>
      <p className="text-xs text-muted-foreground">{UNAVAILABLE}.</p>
    </fieldset>
  );
}

type Patch = (p: Partial<KeywordFilters>) => void;
interface FP { filters: KeywordFilters; patch: Patch }

/** Number input that commits after a short pause (debounced), so typing doesn't re-query per keystroke. */
function NumberField({ label, value, onCommit, step }: { label: string; value?: number; onCommit: (v?: number) => void; step?: number }) {
  const [text, setText] = React.useState(value?.toString() ?? "");
  const [seen, setSeen] = React.useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value?.toString() ?? "");
  }
  React.useEffect(() => {
    const parsed = text.trim() === "" ? undefined : Number(text);
    if (parsed === value || (parsed != null && Number.isNaN(parsed))) return;
    const t = setTimeout(() => onCommit(parsed), 300);
    return () => clearTimeout(t);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Input aria-label={label} placeholder={label} inputMode="decimal" type="number" min={0} step={step} value={text} onChange={(e) => setText(e.target.value)} />;
}

function Range({ label, min, max, onMin, onMax, step, presets }: { label: string; min?: number; max?: number; onMin: (v?: number) => void; onMax: (v?: number) => void; step?: number; presets?: { label: string; min?: number; max?: number }[] }) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1.5 text-sm font-semibold">{label}</legend>
      {presets && (
        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => {
            const on = p.min === min && p.max === max;
            return (
              <button key={p.label} type="button" aria-pressed={on} onClick={() => { onMin(on ? undefined : p.min); onMax(on ? undefined : p.max); }} className={cn("min-h-8 rounded-full border px-2.5 text-xs font-medium", on ? "border-primary bg-accent text-accent-foreground" : "hover:bg-muted")}>
                {p.label}
              </button>
            );
          })}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <NumberField label={`Min`} value={min} onCommit={onMin} step={step} />
        <NumberField label={`Max`} value={max} onCommit={onMax} step={step} />
      </div>
    </fieldset>
  );
}

function TermsField({ label, hint, terms, mode, onTerms, onMode }: { label: string; hint: string; terms: string[]; mode: "any" | "all"; onTerms: (t: string[]) => void; onMode: (m: "any" | "all") => void }) {
  const [text, setText] = React.useState(terms.join(", "));
  const [seen, setSeen] = React.useState(terms);
  if (seen !== terms) {
    setSeen(terms);
    if (terms.join(",") !== parse(text).join(",")) setText(terms.join(", "));
  }
  React.useEffect(() => {
    const next = parse(text);
    if (next.join(",") === terms.join(",")) return;
    const t = setTimeout(() => onTerms(next), 300);
    return () => clearTimeout(t);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1.5 text-sm font-semibold">{label}</legend>
      <Input aria-label={label} placeholder="e.g. best, how to" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{hint}</span>
        <NativeSelect aria-label={`${label} logic`} size="sm" className="w-28" value={mode} onChange={(e) => onMode(e.target.value as "any" | "all")}>
          <option value="any">Any word</option>
          <option value="all">All words</option>
        </NativeSelect>
      </div>
    </fieldset>
  );
}
function parse(s: string) {
  return s.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
}

function toggle<T>(list: T[], v: T) {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

export const VolumeFilter = ({ filters, patch }: FP) => (
  <Gate field="volume">
  <Range label="Search volume" min={filters.volumeMin} max={filters.volumeMax} onMin={(v) => patch({ volumeMin: v })} onMax={(v) => patch({ volumeMax: v })}
    presets={[{ label: "10K+", min: 10000 }, { label: "1K–10K", min: 1000, max: 10000 }, { label: "100–1K", min: 100, max: 1000 }, { label: "Under 100", max: 100 }]} />
  </Gate>
);
export const KdFilter = ({ filters, patch }: FP) => (
  <Gate field="difficulty">
  <Range label="Keyword difficulty" min={filters.kdMin} max={filters.kdMax} onMin={(v) => patch({ kdMin: v })} onMax={(v) => patch({ kdMax: v })}
    presets={KD_BANDS.map((b) => ({ label: `${b.label} ${b.max === 100 ? `${b.min}+` : `${b.min}–${b.max}`}`, min: b.min, max: b.max }))} />
  </Gate>
);
export const CpcFilter = ({ filters, patch }: FP) => <Gate field="cpc"><Range label="CPC (USD)" step={0.1} min={filters.cpcMin} max={filters.cpcMax} onMin={(v) => patch({ cpcMin: v })} onMax={(v) => patch({ cpcMax: v })} /></Gate>;
export const WordsFilter = ({ filters, patch }: FP) => (
  <Range label="Word count" min={filters.wordsMin} max={filters.wordsMax} onMin={(v) => patch({ wordsMin: v })} onMax={(v) => patch({ wordsMax: v })} presets={[{ label: "Long-tail 4+", min: 4 }, { label: "1–2 words", min: 1, max: 2 }]} />
);
export const IntentFilter = ({ filters, patch }: FP) => (
  <fieldset className="grid gap-1">
    <legend className="mb-1.5 text-sm font-semibold">Search intent</legend>
    {(Object.keys(INTENT_META) as Intent[]).map((i) => (
      <label key={i} className="flex min-h-9 items-center gap-2.5 text-sm">
        <Checkbox checked={filters.intents.includes(i)} onCheckedChange={() => patch({ intents: toggle(filters.intents, i) })} />
        <span>{INTENT_META[i].label}</span>
      </label>
    ))}
  </fieldset>
);
export const IncludeFilter = ({ filters, patch }: FP) => (
  <TermsField label="Include keywords" hint="Comma-separated" terms={filters.include} mode={filters.includeMode} onTerms={(t) => patch({ include: t })} onMode={(m) => patch({ includeMode: m })} />
);
export const ExcludeFilter = ({ filters, patch }: FP) => (
  <TermsField label="Exclude keywords" hint="Comma-separated" terms={filters.exclude} mode={filters.excludeMode} onTerms={(t) => patch({ exclude: t })} onMode={(m) => patch({ excludeMode: m })} />
);
export const SerpFilter = ({ filters, patch }: FP) => (
  <Gate field="serpFeatures">
  <fieldset className="grid gap-1">
    <legend className="mb-1.5 text-sm font-semibold">SERP features</legend>
    <div className="grid grid-cols-2 gap-x-3">
      {(Object.keys(SERP_FEATURE_META) as SerpFeature[]).map((f) => (
        <label key={f} className="flex min-h-9 items-center gap-2.5 text-sm">
          <Checkbox checked={filters.serpFeatures.includes(f)} onCheckedChange={() => patch({ serpFeatures: toggle(filters.serpFeatures, f) })} />
          <span className="truncate">{SERP_FEATURE_META[f].label}</span>
        </label>
      ))}
    </div>
  </fieldset>
  </Gate>
);
export const MoreFilter = ({ filters, patch }: FP) => (
  <div className="grid gap-3">
    <label className="flex min-h-9 items-center justify-between gap-3 text-sm font-medium">
      Questions only
      <Switch checked={filters.questionsOnly} onCheckedChange={(v) => patch({ questionsOnly: v })} />
    </label>
    <Gate field="branded">
      <label className="grid gap-1.5 text-sm font-medium">
        Brand terms
        <NativeSelect value={filters.branded} onChange={(e) => patch({ branded: e.target.value as KeywordFilters["branded"] })}>
          <option value="any">Branded and non-branded</option>
          <option value="branded">Branded only</option>
          <option value="non_branded">Non-branded only</option>
        </NativeSelect>
      </label>
    </Gate>
  </div>
);

export function AllFilters(p: FP) {
  return (
    <div className="grid gap-5">
      <VolumeFilter {...p} />
      <KdFilter {...p} />
      <IntentFilter {...p} />
      <IncludeFilter {...p} />
      <ExcludeFilter {...p} />
      <CpcFilter {...p} />
      <WordsFilter {...p} />
      <SerpFilter {...p} />
      <MoreFilter {...p} />
    </div>
  );
}

function FilterSheetButton({ filters, patch, total, label = "Filters", className, side }: FP & { total: number; label?: string; className?: string; side: "right" | "bottom" }) {
  const n = countActiveFilters(filters);
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline" className={className}>
          <SlidersHorizontal />
          {label}
          {n > 0 && <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground">{n}</span>}
        </Button>
      </SheetTrigger>
      <SheetContent side={side} title="Filters" description={`${total.toLocaleString()} keywords match`}>
        <div className="flex-1 overflow-y-auto p-4"><AllFilters filters={filters} patch={patch} /></div>
        <div className="flex gap-2 border-t p-3">
          <Button variant="outline" className="flex-1" onClick={() => patch({ ...EMPTY_FILTERS })}>Clear all</Button>
          <SheetClose asChild><Button className="flex-1">Show {total.toLocaleString()} results</Button></SheetClose>
        </div>
      </SheetContent>
    </Sheet>
  );
}

const PRESETS: { id: string; label: string; help: string; needs?: keyof FieldAvailability; apply: Partial<KeywordFilters>; on: (f: KeywordFilters) => boolean }[] = [
  { id: "easy", label: "Easy to rank", help: `Difficulty ${KD_BANDS[0].max} or lower`, needs: "difficulty", apply: { kdMin: KD_BANDS[0].min, kdMax: KD_BANDS[0].max }, on: (f) => f.kdMax === KD_BANDS[0].max },
  { id: "volume", label: "Popular", help: "1,000+ searches a month", needs: "volume", apply: { volumeMin: 1000, volumeMax: undefined }, on: (f) => f.volumeMin === 1000 && f.volumeMax == null },
  { id: "questions", label: "Questions", help: "Phrased as a question", apply: { questionsOnly: true }, on: (f) => f.questionsOnly },
  { id: "buyer", label: "Ready to buy", help: "Commercial or transactional intent", apply: { intents: ["commercial", "transactional"] }, on: (f) => f.intents.length === 2 && f.intents.includes("transactional") && f.intents.includes("commercial") },
  { id: "longtail", label: "Long-tail", help: "Four or more words", apply: { wordsMin: 4, wordsMax: undefined }, on: (f) => f.wordsMin === 4 },
];
const PRESET_OFF: Record<string, Partial<KeywordFilters>> = {
  easy: { kdMin: undefined, kdMax: undefined }, volume: { volumeMin: undefined }, questions: { questionsOnly: false }, buyer: { intents: [] }, longtail: { wordsMin: undefined },
};

export function PresetChips({ filters, patch }: FP) {
  const fields = useFields();
  return (
    <div className="flex flex-wrap gap-2">
      {PRESETS.map((p) => {
        const on = p.on(filters);
        const off = !!p.needs && !fields[p.needs];
        return (
          <button key={p.id} type="button" aria-pressed={on} disabled={off} title={off ? UNAVAILABLE : p.help} onClick={() => patch(on ? PRESET_OFF[p.id] : p.apply)} className={cn("min-h-(--control-h) rounded-full border px-3.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50", on ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}>
            {p.label}
          </button>
        );
      })}
    </div>
  );
}

function Pop({ label, active, children, wide, needs }: { label: string; active: boolean; children: React.ReactNode; wide?: boolean; needs?: keyof FieldAvailability }) {
  const fields = useFields();
  // An unavailable filter that is already set (from a saved view) stays reachable so it can be cleared with its chip.
  if (needs && !fields[needs] && !active) return <span title={`${label}: ${UNAVAILABLE.toLowerCase()}`}><Button variant="outline" disabled>{label}<ChevronDown className="size-3.5 opacity-70" /></Button></span>;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" className={cn(active && "border-primary bg-accent text-accent-foreground hover:bg-accent")}>
          {label}
          <ChevronDown className="size-3.5 opacity-70" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className={wide ? "w-80" : undefined}>{children}</PopoverContent>
    </Popover>
  );
}

/** Filter entry point. Desktop style depends on the theme; phones always get a bottom sheet. */
export function FilterControls({ filters, patch, total, style }: FP & { total: number; style: "bar" | "sheet" | "presets" }) {
  const p = { filters, patch };
  const f = filters;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 md:hidden">
        <FilterSheetButton {...p} total={total} side="bottom" />
        {style === "presets" && <div className="w-full"><PresetChips {...p} /></div>}
      </div>
      <div className="hidden flex-wrap items-center gap-2 md:flex">
        {style === "bar" && (
          <>
            <Pop label="Volume" needs="volume" active={f.volumeMin != null || f.volumeMax != null}><VolumeFilter {...p} /></Pop>
            <Pop label="KD" needs="difficulty" active={f.kdMin != null || f.kdMax != null}><KdFilter {...p} /></Pop>
            <Pop label="Intent" active={f.intents.length > 0}><IntentFilter {...p} /></Pop>
            <Pop label="CPC" needs="cpc" active={f.cpcMin != null || f.cpcMax != null}><CpcFilter {...p} /></Pop>
            <Pop label="Include" active={f.include.length > 0}><IncludeFilter {...p} /></Pop>
            <Pop label="Exclude" active={f.exclude.length > 0}><ExcludeFilter {...p} /></Pop>
            <Pop label="More filters" wide active={f.wordsMin != null || f.wordsMax != null || f.serpFeatures.length > 0 || f.questionsOnly || f.branded !== "any"}>
              <div className="grid gap-4"><WordsFilter {...p} /><SerpFilter {...p} /><MoreFilter {...p} /></div>
            </Pop>
          </>
        )}
        {style === "sheet" && <FilterSheetButton {...p} total={total} side="right" />}
        {style === "presets" && (
          <>
            <PresetChips {...p} />
            <FilterSheetButton {...p} total={total} side="right" label="More filters" />
          </>
        )}
      </div>
    </>
  );
}

export function ActiveChips({ filters, patch }: FP) {
  const f = filters;
  const chips: { key: string; label: string; clear: Partial<KeywordFilters> }[] = [];
  const range = (a?: number, b?: number) => (a != null && b != null ? `${a}–${b}` : a != null ? `≥ ${a}` : `≤ ${b}`);
  if (f.group) chips.push({ key: "group", label: `Group: ${f.group}`, clear: { group: undefined } });
  if (f.volumeMin != null || f.volumeMax != null) chips.push({ key: "vol", label: `Volume ${range(f.volumeMin, f.volumeMax)}`, clear: { volumeMin: undefined, volumeMax: undefined } });
  if (f.kdMin != null || f.kdMax != null) chips.push({ key: "kd", label: `KD ${range(f.kdMin, f.kdMax)}`, clear: { kdMin: undefined, kdMax: undefined } });
  if (f.cpcMin != null || f.cpcMax != null) chips.push({ key: "cpc", label: `CPC ${range(f.cpcMin, f.cpcMax)}`, clear: { cpcMin: undefined, cpcMax: undefined } });
  if (f.wordsMin != null || f.wordsMax != null) chips.push({ key: "words", label: `Words ${range(f.wordsMin, f.wordsMax)}`, clear: { wordsMin: undefined, wordsMax: undefined } });
  f.intents.forEach((i) => chips.push({ key: `i-${i}`, label: INTENT_META[i].label, clear: { intents: f.intents.filter((x) => x !== i) } }));
  if (f.include.length) chips.push({ key: "inc", label: `Include ${f.includeMode}: ${f.include.join(", ")}`, clear: { include: [] } });
  if (f.exclude.length) chips.push({ key: "exc", label: `Exclude ${f.excludeMode}: ${f.exclude.join(", ")}`, clear: { exclude: [] } });
  f.serpFeatures.forEach((s) => chips.push({ key: `s-${s}`, label: SERP_FEATURE_META[s].label, clear: { serpFeatures: f.serpFeatures.filter((x) => x !== s) } }));
  if (f.questionsOnly) chips.push({ key: "q", label: "Questions only", clear: { questionsOnly: false } });
  if (f.branded !== "any") chips.push({ key: "b", label: f.branded === "branded" ? "Branded" : "Non-branded", clear: { branded: "any" } });
  f.excludedGroups.forEach((g) => chips.push({ key: `xg-${g}`, label: `Hidden group: ${g}`, clear: { excludedGroups: f.excludedGroups.filter((x) => x !== g) } }));
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Active filters">
      {chips.map((c) => (
        <span key={c.key} className="inline-flex min-h-7 items-center gap-1 rounded-full border bg-accent pl-2.5 pr-1 text-xs font-medium text-accent-foreground">
          {c.label}
          <button type="button" aria-label={`Remove filter: ${c.label}`} onClick={() => patch(c.clear)} className="inline-flex size-5 items-center justify-center rounded-full hover:bg-foreground/10">
            <X className="size-3" />
          </button>
        </span>
      ))}
      <Button variant="link" size="sm" onClick={() => patch({ ...EMPTY_FILTERS })}>Clear all</Button>
    </div>
  );
}
