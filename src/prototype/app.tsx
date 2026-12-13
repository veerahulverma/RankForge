"use client";
import * as React from "react";
import { TooltipProvider } from "@/components/ui/overlays";
import { getTheme, SCREENS, type ScreenId } from "@/themes/registry";
import { ProtoProvider, type ColorMode, type RecentSearch } from "./context";
import { AppShell } from "./shell";
import { AdminScreen } from "./screens/admin";
import { AuthScreen } from "./screens/auth";
import { DashboardScreen } from "./screens/dashboard";
import { IdeasScreen } from "./screens/ideas";
import { OverviewScreen } from "./screens/overview";
import { SearchScreen } from "./screens/search";
import { SettingsScreen } from "./screens/settings";

const DEFAULT_RECENT: RecentSearch[] = [
  { keyword: "email marketing", country: "US" },
  { keyword: "crm software", country: "GB" },
  { keyword: "running shoes", country: "IN" },
  { keyword: "standing desk", country: "US" },
];

function parseHash(hash: string) {
  const [t, s, m] = hash.replace(/^#/, "").split("-");
  return {
    themeId: t || "a",
    screen: (SCREENS.some((x) => x.id === s) ? s : "dashboard") as ScreenId,
    mode: (m === "dark" || m === "system" ? m : "light") as ColorMode,
  };
}

/** The whole prototype app for one theme. State lives here so navigation inside the frame is instant. */
export function PrototypeApp() {
  const [ready, setReady] = React.useState(false);
  const [themeId, setThemeId] = React.useState("a");
  const [screen, setScreen] = React.useState<ScreenId>("dashboard");
  const [mode, setModeState] = React.useState<ColorMode>("light");
  const [keyword, setKeyword] = React.useState("email marketing");
  const [country, setCountry] = React.useState("US");
  const [recent, setRecent] = React.useState<RecentSearch[]>(DEFAULT_RECENT);
  const [systemDark, setSystemDark] = React.useState(false);

  React.useEffect(() => {
    const apply = () => {
      const h = parseHash(window.location.hash);
      setThemeId(h.themeId);
      setScreen(h.screen);
      setModeState(h.mode);
      setReady(true);
    };
    apply();
    window.addEventListener("hashchange", apply);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onMq = () => setSystemDark(mq.matches);
    onMq();
    mq.addEventListener("change", onMq);
    return () => {
      window.removeEventListener("hashchange", apply);
      mq.removeEventListener("change", onMq);
    };
  }, []);

  const dark = mode === "dark" || (mode === "system" && systemDark);
  React.useEffect(() => {
    const el = document.documentElement;
    el.dataset.theme = themeId;
    el.classList.toggle("dark", dark);
    el.style.colorScheme = dark ? "dark" : "light";
  }, [themeId, dark]);

  const report = (next: { screen?: ScreenId; mode?: ColorMode }) => {
    const s = next.screen ?? screen;
    const m = next.mode ?? mode;
    window.history.replaceState(null, "", `#${themeId}-${s}-${m}`);
    window.parent?.postMessage({ type: "proto:state", screen: s, mode: m }, "*");
  };
  const go = (s: ScreenId, opts?: { keyword?: string }) => {
    if (opts?.keyword) {
      const kw = opts.keyword.trim().toLowerCase();
      setKeyword(kw);
      setRecent((r) => [{ keyword: kw, country }, ...r.filter((x) => !(x.keyword === kw && x.country === country))].slice(0, 12));
    }
    setScreen(s);
    report({ screen: s });
    window.scrollTo({ top: 0 });
  };
  const setMode = (m: ColorMode) => {
    setModeState(m);
    report({ mode: m });
  };

  if (!ready) return null;
  const theme = getTheme(themeId);
  const body =
    screen === "dashboard" ? <DashboardScreen /> :
    screen === "search" ? <SearchScreen /> :
    screen === "overview" ? <OverviewScreen /> :
    screen === "ideas" ? <IdeasScreen key={`${keyword}`} /> :
    screen === "settings" ? <SettingsScreen /> :
    screen === "admin" ? <AdminScreen /> : null;

  return (
    <ProtoProvider value={{ theme, screen, go, keyword, country, setCountry, mode, setMode, recent, clearRecent: () => setRecent([]) }}>
      <TooltipProvider delayDuration={150}>
        <div className="text-sm">
          {screen === "login" || screen === "register" ? <AuthScreen mode={screen} /> : <AppShell>{body}</AppShell>}
        </div>
      </TooltipProvider>
    </ProtoProvider>
  );
}
