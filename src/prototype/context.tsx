"use client";
import * as React from "react";
import type { ScreenId, ThemeDef } from "@/themes/registry";

export type ColorMode = "light" | "dark" | "system";

export interface RecentSearch {
  keyword: string;
  country: string;
}

interface ProtoState {
  theme: ThemeDef;
  screen: ScreenId;
  go: (screen: ScreenId, opts?: { keyword?: string }) => void;
  keyword: string;
  country: string;
  setCountry: (c: string) => void;
  mode: ColorMode;
  setMode: (m: ColorMode) => void;
  recent: RecentSearch[];
  clearRecent: () => void;
  /** Set in the real application; absent in the theme preview, which shows sample account data. */
  user?: { name: string; email: string; isStaff?: boolean };
  signOut?: () => void;
  /** True when keyword data comes from the server's provider pipeline instead of the in-browser sample generator. */
  liveData?: boolean;
}

const Ctx = React.createContext<ProtoState | null>(null);
export const ProtoProvider = Ctx.Provider;

export function useProto() {
  const v = React.useContext(Ctx);
  if (!v) throw new Error("useProto must be used inside ProtoProvider");
  return v;
}

/** Simulates request latency so loading skeletons are part of what gets compared. */
export function useSimulatedLoading(key: string, ms = 350) {
  const [loadedKey, setLoadedKey] = React.useState<string | null>(null);
  React.useEffect(() => {
    const t = setTimeout(() => setLoadedKey(key), ms);
    return () => clearTimeout(t);
  }, [key, ms]);
  return loadedKey !== key;
}

export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = React.useState(value);
  React.useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
