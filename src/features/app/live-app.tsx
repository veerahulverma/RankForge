"use client";
import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/overlays";
import { api } from "@/lib/api-client";
import { ProtoProvider, type ColorMode, type RecentSearch } from "@/prototype/context";
import { AppShell } from "@/prototype/shell";
import { getTheme, type ScreenId } from "@/themes/registry";

/** Production theme: A, "Professional Enterprise". */
const THEME = getTheme("a");
export const MODE_KEY = "rf_mode";
export const HISTORY_KEY = ["kw-history"];

const ROUTES: Partial<Record<ScreenId, string>> = {
  dashboard: "/dashboard", search: "/keywords", overview: "/keywords/overview", ideas: "/keywords/ideas", settings: "/settings", admin: "/admin", lists: "/keywords/lists", exports: "/keywords/exports", login: "/login", register: "/register",
};
function screenFor(path: string): ScreenId {
  if (path.startsWith("/keywords/overview")) return "overview";
  if (path.startsWith("/keywords/ideas")) return "ideas";
  if (path.startsWith("/keywords/lists")) return "lists";
  if (path.startsWith("/keywords/exports")) return "exports";
  if (path.startsWith("/keywords")) return "search";
  if (path.startsWith("/settings")) return "settings";
  if (path.startsWith("/admin")) return "admin";
  return "dashboard";
}

export interface LiveUser {
  name: string;
  email: string;
  emailVerified: boolean;
  defaultCountry: string;
  colorMode: ColorMode;
  /** Holds at least one admin permission. Only decides whether the admin area is offered; the server checks every call. */
  isStaff: boolean;
}

export function applyColorMode(mode: ColorMode) {
  const dark = mode === "dark" || (mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const el = document.documentElement;
  el.classList.toggle("dark", dark);
  el.style.colorScheme = dark ? "dark" : "light";
}

/**
 * Connects the shared shell and screens to real routing and the signed-in user.
 * The same components power the theme preview through a different provider.
 */
export function LiveApp({ user, children }: { user: LiveUser; children: React.ReactNode }) {
  const [queryClient] = React.useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } } }));
  return (
    <QueryClientProvider client={queryClient}>
      <Connected user={user}>{children}</Connected>
    </QueryClientProvider>
  );
}

function Connected({ user, children }: { user: LiveUser; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const [mode, setModeState] = React.useState<ColorMode>(user.colorMode);
  const [countryPref, setCountryPref] = React.useState(user.defaultCountry);
  // Search history is recorded by the server on every lookup; this is the user's own view of it.
  const history = useQuery({ queryKey: HISTORY_KEY, staleTime: 0, queryFn: () => api<{ keyword: string; country: string }[]>("GET", "/keywords/history") });
  const recent = React.useMemo<RecentSearch[]>(() => (history.data ?? []).slice(0, 12).map((h) => ({ keyword: h.keyword, country: h.country })), [history.data]);

  React.useEffect(() => {
    document.documentElement.dataset.theme = THEME.id;
    localStorage.setItem(MODE_KEY, mode);
    localStorage.removeItem("rf_recent"); // left over from the browser-only preview
    applyColorMode(mode);
    if (mode !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => applyColorMode("system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [mode]);

  const screen = screenFor(pathname);
  const country = params.get("country") ?? countryPref;
  const keyword = (params.get("q") ?? recent[0]?.keyword ?? "").trim().toLowerCase();

  const go = (s: ScreenId, opts?: { keyword?: string }) => {
    const kw = (opts?.keyword ?? keyword).trim().toLowerCase();
    const base = ROUTES[s] ?? "/dashboard";
    if (s === "overview" || s === "ideas") router.push(kw ? `${base}?q=${encodeURIComponent(kw)}&country=${country}` : "/keywords");
    else router.push(base);
  };
  const setCountry = (c: string) => {
    setCountryPref(c);
    if (params.get("q")) router.replace(`${pathname}?q=${encodeURIComponent(params.get("q")!)}&country=${c}`);
  };
  const setMode = (m: ColorMode) => {
    setModeState(m);
    // Saved to the profile so it follows the user across devices; the local copy avoids a flash on load.
    api("PATCH", "/me", { colorMode: m }).catch(() => undefined);
  };
  const clearRecent = () => {
    queryClient.setQueryData(HISTORY_KEY, []);
    api("DELETE", "/keywords/history").catch(() => undefined).finally(() => queryClient.invalidateQueries({ queryKey: HISTORY_KEY }));
  };
  const signOut = async () => {
    await api("POST", "/auth/logout").catch(() => undefined);
    queryClient.clear();
    // A full page load, on purpose: it discards every piece of in-memory state from the signed-in session.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/login?signedout=1");
  };

  return (
    <ProtoProvider value={{ theme: THEME, screen, go, keyword, country, setCountry, mode, setMode, recent, clearRecent, user: { name: user.name, email: user.email, isStaff: user.isStaff }, signOut, liveData: true }}>
      <TooltipProvider delayDuration={150}>
        <div className="text-sm"><AppShell>{children}</AppShell></div>
      </TooltipProvider>
    </ProtoProvider>
  );
}
