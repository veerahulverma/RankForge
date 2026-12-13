import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("en-US");

/** Missing metrics are rendered as an em dash — never as zero. */
export const MISSING = "—";

export function fmtCompact(n: number | null | undefined) {
  return n == null ? MISSING : compact.format(n);
}
export function fmtNumber(n: number | null | undefined) {
  return n == null ? MISSING : full.format(n);
}
export function fmtCurrency(n: number | null | undefined, currency = "USD") {
  return n == null
    ? MISSING
    : new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(n);
}
export function fmtPercent(n: number | null | undefined, digits = 0) {
  return n == null ? MISSING : `${n > 0 ? "+" : ""}${n.toFixed(digits)}%`;
}
export function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export const fmtMoney = (cents: number, currency = "USD") => new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
/** A plan limit value: null is unlimited, undefined means the plan does not include it. */
export const fmtLimit = (v: number | null | undefined) => (v === null ? "Unlimited" : v === undefined ? "Not included" : v.toLocaleString("en-US"));
