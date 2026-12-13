/**
 * Theme registry. A theme = token set (see globals.css `[data-theme]`) + layout recipe.
 * All themes render the same screens, data and behaviour; only tokens and recipes differ.
 */
export type ThemeId = "a" | "b" | "c" | "d" | "e";

export interface ThemeLayout {
  nav: "sidebar" | "topnav";
  sidebar: "light" | "inset" | "simple" | "dark";
  mobileNav: "drawer" | "bottombar";
  filters: "bar" | "sheet" | "presets";
  groups: "panel" | "sheet";
  overview: "cards" | "strip" | "bento" | "guided" | "verdict";
  dashboard: "cards" | "strip" | "bento" | "guided" | "verdict";
  auth: "split" | "centered";
  settings: "side" | "tabs" | "stacked";
  mobileTable: "scroll" | "cards";
  categoryNav: "tabs" | "select";
  tabs: "underline" | "pill";
  density: "compact" | "comfortable";
  gridLines: boolean;
  defaultColumns: string[];
}

export interface ThemeDef {
  id: ThemeId;
  name: string;
  tagline: string;
  inspiredBy: string;
  traits: string[];
  layout: ThemeLayout;
}

const ALL_COLS = ["intent", "volume", "globalVolume", "difficulty", "cpc", "competition", "trafficPotential", "trend", "serpFeatures", "wordCount", "parentTopic", "updatedAt"];

export const THEMES: ThemeDef[] = [
  {
    id: "a",
    name: "Professional Enterprise",
    tagline: "Structured, card-based workspace with a grouped toolkit sidebar.",
    inspiredBy: "Semrush",
    traits: ["Grouped, collapsible sidebar", "Dropdown filter bar", "Keyword groups side panel", "Metric cards"],
    layout: { nav: "sidebar", sidebar: "light", mobileNav: "drawer", filters: "bar", groups: "panel", overview: "cards", dashboard: "cards", auth: "split", settings: "side", mobileTable: "scroll", categoryNav: "tabs", tabs: "underline", density: "comfortable", gridLines: false, defaultColumns: ["intent", "volume", "difficulty", "cpc", "competition", "trend", "serpFeatures", "updatedAt"] },
  },
  {
    id: "b",
    name: "Data Analytics",
    tagline: "Dense, table-first research interface with a top tool bar.",
    inspiredBy: "Ahrefs",
    traits: ["Top navigation + report tabs", "Compact grid tables", "Inline filter bar", "Metric strip"],
    layout: { nav: "topnav", sidebar: "dark", mobileNav: "drawer", filters: "bar", groups: "panel", overview: "strip", dashboard: "strip", auth: "centered", settings: "side", mobileTable: "scroll", categoryNav: "tabs", tabs: "underline", density: "compact", gridLines: true, defaultColumns: ALL_COLS.filter((c) => c !== "competition") },
  },
  {
    id: "c",
    name: "Modern SaaS",
    tagline: "Neutral, spacious shadcn-style product with refined interactions.",
    inspiredBy: "Modern shadcn/ui products",
    traits: ["Inset sidebar", "Filters in a side sheet", "Bento overview", "Card rows on mobile"],
    layout: { nav: "sidebar", sidebar: "inset", mobileNav: "drawer", filters: "sheet", groups: "sheet", overview: "bento", dashboard: "bento", auth: "centered", settings: "tabs", mobileTable: "cards", categoryNav: "tabs", tabs: "pill", density: "comfortable", gridLines: false, defaultColumns: ["intent", "volume", "difficulty", "cpc", "trend", "parentTopic"] },
  },
  {
    id: "d",
    name: "Minimal & Beginner Friendly",
    tagline: "Plain-language guidance, big controls and one-tap filter presets.",
    inspiredBy: "Ubersuggest",
    traits: ["Simple sidebar, bottom tab bar on phones", "One-tap filter presets", "Plain-language verdicts", "Fewer columns by default"],
    layout: { nav: "sidebar", sidebar: "simple", mobileNav: "bottombar", filters: "presets", groups: "sheet", overview: "guided", dashboard: "guided", auth: "centered", settings: "stacked", mobileTable: "cards", categoryNav: "select", tabs: "pill", density: "comfortable", gridLines: false, defaultColumns: ["volume", "difficulty", "cpc", "trend"] },
  },
  {
    id: "e",
    name: "Premium Hybrid",
    tagline: "Enterprise structure, analyst density on demand, beginner-grade explanations.",
    inspiredBy: "Best of Ahrefs, Semrush, Ubersuggest and modern SaaS",
    traits: ["Dark grouped sidebar + bottom bar on phones", "Filter bar with presets", "Opportunity verdict + metric grid", "Groups panel"],
    layout: { nav: "sidebar", sidebar: "dark", mobileNav: "bottombar", filters: "bar", groups: "panel", overview: "verdict", dashboard: "verdict", auth: "split", settings: "side", mobileTable: "cards", categoryNav: "tabs", tabs: "underline", density: "comfortable", gridLines: false, defaultColumns: ["intent", "volume", "difficulty", "cpc", "trafficPotential", "trend", "serpFeatures", "parentTopic"] },
  },
];

export const SCREENS = [
  { id: "dashboard", label: "Dashboard" },
  { id: "search", label: "Keyword search" },
  { id: "overview", label: "Keyword overview + charts" },
  { id: "ideas", label: "Results table + filters" },
  { id: "login", label: "Login" },
  { id: "register", label: "Registration" },
  { id: "settings", label: "User settings" },
  { id: "admin", label: "Admin dashboard" },
] as const;
/** Screens that exist only in the real app (they need an account), so the theme preview does not offer them. */
export type LiveScreenId = "lists" | "exports";
export type ScreenId = (typeof SCREENS)[number]["id"] | LiveScreenId;

export function getTheme(id: string): ThemeDef {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}
