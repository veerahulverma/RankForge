"use client";
import * as React from "react";
import { Monitor, Moon, Smartphone, Sun, Tablet } from "lucide-react";
import { SCREENS, THEMES, type ScreenId } from "@/themes/registry";
import { cn } from "@/lib/utils";

const PREVIEW_PATH = process.env.NEXT_PUBLIC_PREVIEW_PATH ?? "/preview";
const WIDTHS = [320, 375, 390, 430, 768, 1024, 1280, 1440, 1920, 2560];
type Mode = "light" | "dark" | "system";

/**
 * Theme preview: one toolbar, one iframe. The iframe gives each theme a real viewport,
 * so responsive breakpoints behave exactly as they would on a device of that width.
 */
export default function ThemesPage() {
  const [themeId, setThemeId] = React.useState("a");
  const [screen, setScreen] = React.useState<ScreenId>("dashboard");
  const [mode, setMode] = React.useState<Mode>("light");
  const [width, setWidth] = React.useState<number | "fit">("fit");
  const [box, setBox] = React.useState({ w: 1200, h: 700 });
  const stage = React.useRef<HTMLDivElement>(null);
  const [src] = React.useState(() => `${PREVIEW_PATH}#a-dashboard-light`);
  const frame = React.useRef<HTMLIFrameElement>(null);

  React.useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type !== "proto:state") return;
      if (SCREENS.some((s) => s.id === e.data.screen)) setScreen(e.data.screen);
      if (["light", "dark", "system"].includes(e.data.mode)) setMode(e.data.mode);
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);
  React.useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Drive the frame through its hash: no reload, state inside the frame is kept.
  React.useEffect(() => {
    const win = frame.current?.contentWindow;
    const hash = `#${themeId}-${screen}-${mode}`;
    try {
      if (win && win.location.hash !== hash) win.location.hash = hash;
    } catch {
      /* frame not ready yet */
    }
  }, [themeId, screen, mode]);

  const theme = THEMES.find((t) => t.id === themeId)!;
  const w = width === "fit" ? box.w : width;
  const phone = w <= 430;
  const pad = width === "fit" ? 0 : 16;
  const scale = Math.min(1, (box.w - pad * 2) / w);
  const naturalH = phone ? Math.min(844, (box.h - pad * 2) / scale) : (box.h - pad * 2) / scale;
  const seg = "h-9 px-3 text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap";

  return (
    <div data-theme="c" className="flex h-dvh flex-col bg-[#101114] text-[#e9eaee]" style={{ fontFamily: '"Geist Variable", system-ui, sans-serif' }}>
      <header className="shrink-0 border-b border-white/10">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2">
          <div className="mr-auto min-w-0">
            <h1 className="text-sm font-semibold">Theme preview · Phase 1</h1>
            <p className="truncate text-xs text-white/60">Same mock data and behaviour in every theme. Nothing here is final until you pick one.</p>
          </div>
          <label className="flex items-center gap-2 text-xs text-white/60">
            Screen
            <select aria-label="Screen" value={screen} onChange={(e) => setScreen(e.target.value as ScreenId)} className="h-9 rounded-md border border-white/15 bg-[#1b1d22] px-2 text-sm text-white">
              {SCREENS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>
          <div role="radiogroup" aria-label="Viewport" className="flex overflow-hidden rounded-md border border-white/15">
            {([["fit", "Fit", Monitor], [1280, "Laptop", Monitor], [768, "Tablet", Tablet], [390, "Phone", Smartphone]] as const).map(([v, label, Icon]) => (
              <button key={label} type="button" role="radio" aria-checked={width === v} onClick={() => setWidth(v)} className={cn(seg, width === v ? "bg-white text-black" : "hover:bg-white/10")}>
                <Icon className="size-4" /><span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-xs text-white/60">
            Width
            <select aria-label="Exact width" value={width} onChange={(e) => setWidth(e.target.value === "fit" ? "fit" : Number(e.target.value))} className="h-9 rounded-md border border-white/15 bg-[#1b1d22] px-2 text-sm text-white">
              <option value="fit">Fit window</option>
              {WIDTHS.map((x) => <option key={x} value={x}>{x}px</option>)}
            </select>
          </label>
          <div role="radiogroup" aria-label="Colour mode" className="flex overflow-hidden rounded-md border border-white/15">
            {([["light", Sun], ["dark", Moon], ["system", Monitor]] as const).map(([m, Icon]) => (
              <button key={m} type="button" role="radio" aria-checked={mode === m} aria-label={m} title={m} onClick={() => setMode(m)} className={cn(seg, "px-2.5", mode === m ? "bg-white text-black" : "hover:bg-white/10")}>
                <Icon className="size-4" />
              </button>
            ))}
          </div>
        </div>
        <div role="tablist" aria-label="Theme" className="flex gap-1 overflow-x-auto px-3 pb-2 [scrollbar-width:thin]">
          {THEMES.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={themeId === t.id} onClick={() => setThemeId(t.id)} className={cn("flex shrink-0 items-center gap-2 rounded-md border px-3 py-1.5 text-left", themeId === t.id ? "border-white bg-white text-black" : "border-white/15 hover:bg-white/10")}>
              <span className={cn("flex size-6 items-center justify-center rounded text-xs font-bold", themeId === t.id ? "bg-black text-white" : "bg-white/15")}>{t.id.toUpperCase()}</span>
              <span className="text-sm font-medium">{t.name}</span>
            </button>
          ))}
        </div>
        <p className="border-t border-white/10 px-3 py-1.5 text-xs text-white/70">
          <b className="text-white">Theme {theme.id.toUpperCase()}</b> · inspired by {theme.inspiredBy} · {theme.traits.join(" · ")}
        </p>
      </header>
      <div ref={stage} className="relative min-h-0 flex-1 overflow-hidden">
        <div className="absolute left-1/2 top-0 origin-top" style={{ width: w, height: naturalH, transform: `translateX(-50%) translateY(${pad}px) scale(${scale})` }}>
          <iframe ref={frame} title={`Theme ${theme.name} preview`} src={src} className={cn("size-full border-0 bg-white", width !== "fit" && "rounded-lg shadow-2xl ring-1 ring-white/20", phone && "rounded-[1.75rem]")} />
        </div>
        {width !== "fit" && <span className="absolute bottom-2 right-3 rounded bg-black/60 px-2 py-0.5 text-xs tabular-nums text-white/80">{w}px{scale < 1 ? ` · shown at ${Math.round(scale * 100)}%` : ""}</span>}
      </div>
    </div>
  );
}
