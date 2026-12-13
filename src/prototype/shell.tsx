"use client";
import * as React from "react";
import {
  BarChart3, ChevronDown, ChevronsLeft, ChevronsRight, Gauge, Home, KeyRound, LayoutDashboard, Link2, ListFilter, LogOut, Menu, Monitor, Moon,
  MoreHorizontal, Search, Settings, ShieldCheck, Stethoscope, Sun, Telescope, UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { Badge } from "@/components/ui/display";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, Sheet, SheetContent } from "@/components/ui/overlays";
import type { ScreenId } from "@/themes/registry";
import { cn } from "@/lib/utils";
import { MockBadge } from "./bits";
import { useProto, type ColorMode } from "./context";

interface NavItem { label: string; screen?: ScreenId; planned?: boolean; liveOnly?: boolean }
interface NavGroup { label: string; icon: React.ComponentType<{ className?: string }>; items: NavItem[]; simple?: boolean }

/** Navigation model. Planned modules are listed (disabled) so the hierarchy can be judged now. */
export const NAV: NavGroup[] = [
  { label: "Dashboard", icon: LayoutDashboard, items: [{ label: "Dashboard", screen: "dashboard" }] },
  {
    label: "Keyword Research", icon: KeyRound, simple: true,
    items: [
      { label: "Keyword search", screen: "search" },
      { label: "Keyword overview", screen: "overview" },
      { label: "Keyword ideas", screen: "ideas" },
      { label: "Keyword lists", screen: "lists", liveOnly: true },
      { label: "Exports", screen: "exports", liveOnly: true },
    ],
  },
  { label: "Competitive Research", icon: Telescope, items: [{ label: "Domain overview", planned: true }, { label: "Organic research", planned: true }, { label: "Keyword gap", planned: true }] },
  { label: "Link Building", icon: Link2, items: [{ label: "Backlink analytics", planned: true }, { label: "Backlink gap", planned: true }] },
  { label: "Site Health", icon: Stethoscope, items: [{ label: "Site audit", planned: true }, { label: "Technical SEO", planned: true }] },
  { label: "Account", icon: UserRound, simple: true, items: [{ label: "Settings", screen: "settings" }, { label: "Usage & limits", planned: true }] },
  { label: "Administration", icon: ShieldCheck, simple: true, items: [{ label: "Admin dashboard", screen: "admin" }] },
];

/** In the real app the admin area is offered to staff only, and entries without a page yet are left to the preview. */
function useNav() {
  const { user } = useProto();
  // The preview has no account, so pages that need one are listed but not offered.
  if (!user) return NAV.map((g) => ({ ...g, items: g.items.filter((i) => i.label !== "Exports").map((i) => (i.liveOnly ? { label: i.label, planned: true } : i)) }));
  return NAV.filter((g) => g.label !== "Administration" || user.isStaff).map((g) => (g.label === "Account" ? { ...g, items: g.items.filter((i) => i.screen) } : g));
}

const TITLES: Record<ScreenId, string> = {
  dashboard: "Dashboard", search: "Keyword search", overview: "Keyword overview", ideas: "Keyword ideas",
  login: "Log in", register: "Create account", settings: "Settings", admin: "Admin dashboard", lists: "Keyword lists", exports: "Exports",
};

export function Logo({ collapsed, className }: { collapsed?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-bold tracking-tight", className)}>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
        <BarChart3 className="size-4.5" />
      </span>
      {!collapsed && <span className="truncate text-base">RankForge</span>}
    </span>
  );
}

function SidebarNav({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const { screen, go, theme } = useProto();
  const simple = theme.layout.sidebar === "simple";
  const visible = useNav();
  const groups = simple ? visible.filter((g) => g.simple || g.items.length === 1) : visible;
  const [open, setOpen] = React.useState<Record<string, boolean>>({ "Keyword Research": true, Account: simple, Administration: simple });
  const nav = (s: ScreenId) => {
    go(s);
    onNavigate?.();
  };
  return (
    <nav aria-label="Main" className="flex-1 overflow-y-auto px-2 py-2 scrollbar-thin">
      <ul className="grid gap-0.5">
        {groups.map((g) => {
          const single = g.items.length === 1 && g.items[0].screen;
          const active = g.items.some((i) => i.screen === screen);
          const itemCls = (on: boolean) =>
            cn(
              "flex w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm font-medium transition-colors",
              simple ? "min-h-11" : "min-h-9",
              on ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground hover:bg-sidebar-accent/60",
              collapsed && "justify-center px-0",
            );
          if (single) {
            return (
              <li key={g.label}>
                <button type="button" title={collapsed ? g.label : undefined} aria-current={active ? "page" : undefined} className={itemCls(active)} onClick={() => nav(g.items[0].screen!)}>
                  <g.icon className="size-4.5 shrink-0" />
                  {!collapsed && <span className="truncate">{g.items[0].label}</span>}
                </button>
              </li>
            );
          }
          if (collapsed) {
            const first = g.items.find((i) => i.screen);
            return (
              <li key={g.label}>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" title={g.label} aria-label={g.label} className={itemCls(active)}>
                      <g.icon className="size-4.5 shrink-0" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent side="right" align="start">
                    <DropdownMenuLabel>{g.label}</DropdownMenuLabel>
                    {g.items.map((i) => (
                      <DropdownMenuItem key={i.label} disabled={!i.screen} onSelect={() => i.screen && nav(i.screen)}>
                        {i.label}
                        {i.planned && <Badge tone="muted" className="ml-auto">Planned</Badge>}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <span className="sr-only">{first?.label}</span>
              </li>
            );
          }
          const isOpen = open[g.label] ?? active;
          return (
            <li key={g.label}>
              <button type="button" aria-expanded={isOpen} className={itemCls(false)} onClick={() => setOpen((o) => ({ ...o, [g.label]: !isOpen }))}>
                <g.icon className="size-4.5 shrink-0" />
                <span className="flex-1 truncate">{g.label}</span>
                <ChevronDown className={cn("size-4 shrink-0 text-sidebar-muted transition-transform", isOpen && "rotate-180")} />
              </button>
              {isOpen && (
                <ul className="mb-1 ml-4.5 mt-0.5 grid gap-0.5 border-l border-sidebar-border pl-2.5">
                  {g.items.map((i) => (
                    <li key={i.label}>
                      <button
                        type="button"
                        disabled={!i.screen}
                        aria-current={i.screen === screen ? "page" : undefined}
                        onClick={() => i.screen && nav(i.screen)}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors",
                          simple ? "min-h-10" : "min-h-8",
                          i.screen === screen ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "text-sidebar-foreground hover:bg-sidebar-accent/60",
                          !i.screen && "cursor-not-allowed text-sidebar-muted hover:bg-transparent",
                        )}
                      >
                        <span className="flex-1 truncate">{i.label}</span>
                        {i.planned && <span className="rounded-sm border border-sidebar-border px-1 text-[0.65rem] uppercase tracking-wide text-sidebar-muted">Planned</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function PlanCard() {
  const { go } = useProto();
  return (
    <div className="m-2 rounded-md border border-sidebar-border p-3 text-sidebar-foreground">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold">Pro plan</span>
        <span className="text-sidebar-muted">Searches today</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-sidebar-accent">
        <div className="h-full w-[42%] rounded-full bg-primary" />
      </div>
      <div className="mt-1.5 flex items-center justify-between text-xs text-sidebar-muted">
        <span className="tabular">126 / 300</span>
        <button type="button" className="font-medium text-sidebar-accent-foreground hover:underline" onClick={() => go("dashboard")}>View usage</button>
      </div>
    </div>
  );
}

function ModeToggle() {
  const { mode, setMode } = useProto();
  const Icon = mode === "dark" ? Moon : mode === "light" ? Sun : Monitor;
  const opts: { id: ColorMode; label: string; icon: typeof Sun }[] = [
    { id: "light", label: "Light", icon: Sun },
    { id: "dark", label: "Dark", icon: Moon },
    { id: "system", label: "System", icon: Monitor },
  ];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Colour mode: ${mode}`} className="text-inherit hover:bg-foreground/10">
          <Icon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {opts.map((o) => (
          <DropdownMenuItem key={o.id} onSelect={() => setMode(o.id)}>
            <o.icon className="size-4" />
            {o.label}
            {mode === o.id && <span className="ml-auto text-xs text-muted-foreground">Active</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu() {
  const { go, user, signOut } = useProto();
  const name = user?.name ?? "Jordan Demo";
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label="Account menu" className="flex size-(--control-h) shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
          {initials}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>
          <span className="block truncate text-sm text-foreground">{name}</span>
          <span className="block truncate font-normal">{user?.email ?? "jordan@demo.example"}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => go("settings")}><Settings className="size-4" />Settings</DropdownMenuItem>
        {(!user || user.isStaff) && <DropdownMenuItem onSelect={() => go("admin")}><ShieldCheck className="size-4" />Admin panel</DropdownMenuItem>}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => (signOut ? signOut() : go("login"))}><LogOut className="size-4" />Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function QuickSearch({ className, dark }: { className?: string; dark?: boolean }) {
  const { go } = useProto();
  const [q, setQ] = React.useState("");
  return (
    <form
      role="search"
      className={cn("relative min-w-0", className)}
      onSubmit={(e) => {
        e.preventDefault();
        if (q.trim()) go("overview", { keyword: q });
        setQ("");
      }}
    >
      <Search className={cn("pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2", dark ? "text-sidebar-muted" : "text-muted-foreground")} />
      <Input aria-label="Quick keyword lookup" placeholder="Look up a keyword…" value={q} onChange={(e) => setQ(e.target.value)} className={cn("pl-8", dark && "border-sidebar-border bg-sidebar-accent text-sidebar-foreground placeholder:text-sidebar-muted")} />
    </form>
  );
}

function BottomBar({ onMore }: { onMore: () => void }) {
  const { screen, go } = useProto();
  const items: { id: ScreenId; label: string; icon: typeof Home }[] = [
    { id: "dashboard", label: "Home", icon: Home },
    { id: "search", label: "Search", icon: Search },
    { id: "ideas", label: "Ideas", icon: ListFilter },
    { id: "overview", label: "Overview", icon: Gauge },
  ];
  return (
    <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden">
      {items.map((i) => (
        <button key={i.id} type="button" aria-current={screen === i.id ? "page" : undefined} onClick={() => go(i.id)} className={cn("flex min-h-14 flex-col items-center justify-center gap-0.5 text-[0.7rem] font-medium", screen === i.id ? "text-primary" : "text-muted-foreground")}>
          <i.icon className="size-5" />
          {i.label}
        </button>
      ))}
      <button type="button" onClick={onMore} className="flex min-h-14 flex-col items-center justify-center gap-0.5 text-[0.7rem] font-medium text-muted-foreground">
        <MoreHorizontal className="size-5" />
        More
      </button>
    </nav>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { theme, screen, go, user } = useProto();
  const L = theme.layout;
  const [collapsed, setCollapsed] = React.useState(false);
  const [drawer, setDrawer] = React.useState(false);
  const bottom = L.mobileNav === "bottombar";
  const inset = L.sidebar === "inset";
  const kwScreens: ScreenId[] = ["search", "overview", "ideas"];

  const drawerEl = (
    <Sheet open={drawer} onOpenChange={setDrawer}>
      <SheetContent side="left" title="Menu" className="bg-sidebar text-sidebar-foreground">
        <div className="px-4 pt-3"><Logo /></div>
        <SidebarNav onNavigate={() => setDrawer(false)} />
        {!user && <PlanCard />}
      </SheetContent>
    </Sheet>
  );
  const menuBtn = (
    <Button variant="ghost" size="icon" aria-label="Open menu" className={cn("text-inherit hover:bg-foreground/10 md:hidden", bottom && "hidden")} onClick={() => setDrawer(true)}>
      <Menu />
    </Button>
  );

  if (L.nav === "topnav") {
    const link = (s: ScreenId, label: string, on: boolean) => (
      <button type="button" onClick={() => go(s)} aria-current={on ? "page" : undefined} className={cn("h-full border-b-2 px-3 text-sm font-medium", on ? "border-[#ff8a3d] text-white" : "border-transparent text-sidebar-foreground/80 hover:text-white")}>
        {label}
      </button>
    );
    return (
      <div className="flex min-h-dvh flex-col bg-background">
        <header className="sticky top-0 z-30 bg-sidebar text-sidebar-foreground">
          <div className="flex h-12 items-center gap-2 px-3">
            {menuBtn}
            <button type="button" onClick={() => go("dashboard")} aria-label="Dashboard"><Logo className="text-white" /></button>
            <div className="ml-4 hidden h-full items-stretch md:flex">
              {link("dashboard", "Dashboard", screen === "dashboard")}
              {link("search", "Keywords Explorer", kwScreens.includes(screen))}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="flex h-full items-center gap-1 px-3 text-sm font-medium text-sidebar-foreground/80 hover:text-white">
                    All tools <ChevronDown className="size-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-60">
                  {NAV.filter((g) => g.items.some((i) => i.planned)).map((g) => (
                    <React.Fragment key={g.label}>
                      <DropdownMenuLabel>{g.label}</DropdownMenuLabel>
                      {g.items.map((i) => (
                        <DropdownMenuItem key={i.label} disabled={!i.screen} onSelect={() => i.screen && go(i.screen)}>
                          {i.label}
                          {i.planned && <Badge tone="muted" className="ml-auto">Planned</Badge>}
                        </DropdownMenuItem>
                      ))}
                    </React.Fragment>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              {link("admin", "Admin", screen === "admin")}
            </div>
            <QuickSearch dark className="ml-auto hidden w-56 lg:block" />
            <div className="ml-auto flex items-center gap-1 lg:ml-2">
              <MockBadge short />
              <ModeToggle />
              <UserMenu />
            </div>
          </div>
          {kwScreens.includes(screen) && (
            <div className="flex h-10 items-stretch gap-1 overflow-x-auto border-t border-sidebar-border bg-background px-3 text-foreground scrollbar-thin">
              {(["search", "overview", "ideas"] as const).map((s) => (
                <button key={s} type="button" onClick={() => go(s)} aria-current={screen === s ? "page" : undefined} className={cn("shrink-0 border-b-2 px-2.5 text-sm", screen === s ? "border-primary font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
                  {s === "search" ? "New search" : s === "overview" ? "Overview" : "Matching terms"}
                </button>
              ))}
              <span className="ml-auto hidden items-center text-xs text-muted-foreground sm:flex">Keyword lists · planned</span>
            </div>
          )}
        </header>
        {drawerEl}
        <main className="mx-auto w-full max-w-[1800px] flex-1 px-3 py-4 md:px-5">{children}</main>
      </div>
    );
  }

  return (
    <div className={cn("flex min-h-dvh", inset ? "bg-sidebar" : "bg-background")}>
      <aside className={cn("sticky top-0 hidden h-dvh shrink-0 flex-col bg-sidebar text-sidebar-foreground transition-[width] md:flex", !inset && "border-r border-sidebar-border", collapsed ? "w-16" : L.sidebar === "simple" ? "w-60" : "w-62")}>
        <div className={cn("flex h-14 items-center px-3", collapsed && "justify-center px-0")}>
          <button type="button" onClick={() => go("dashboard")} aria-label="Dashboard"><Logo collapsed={collapsed} /></button>
        </div>
        <SidebarNav collapsed={collapsed} />
        {!collapsed && !user && <PlanCard />}
        <button type="button" onClick={() => setCollapsed((c) => !c)} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} className="flex h-10 items-center justify-center gap-2 border-t border-sidebar-border text-xs text-sidebar-muted hover:text-sidebar-foreground">
          {collapsed ? <ChevronsRight className="size-4" /> : <><ChevronsLeft className="size-4" />Collapse</>}
        </button>
      </aside>
      <div className={cn("flex min-w-0 flex-1 flex-col bg-background", inset && "md:my-2 md:mr-2 md:rounded-xl md:border md:shadow-card")}>
        <header className={cn("sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur md:px-5", inset && "md:rounded-t-xl")}>
          {menuBtn}
          {bottom && <span className="md:hidden"><Logo /></span>}
          <span className={cn("truncate text-sm font-semibold", bottom ? "hidden md:inline" : "")}>{TITLES[screen]}</span>
          <QuickSearch className="ml-auto hidden w-64 md:block" />
          <div className="ml-auto flex items-center gap-1 md:ml-2">
            <MockBadge short />
            <ModeToggle />
            <UserMenu />
          </div>
        </header>
        <main className={cn("mx-auto w-full max-w-[1680px] flex-1 px-3 py-4 md:px-6 md:py-6", bottom && "pb-20 md:pb-6")}>{children}</main>
      </div>
      {drawerEl}
      {bottom && <BottomBar onMore={() => setDrawer(true)} />}
    </div>
  );
}
