/** Deterministic mock data for the non-keyword prototype screens (dashboard, admin). */
export const ACCOUNT = {
  name: "Jordan Demo",
  email: "jordan@demo.example",
  plan: "Pro",
  price: "$49 / month",
  renews: "2027-01-04",
  credits: 1840,
  limits: [
    { id: "searches_day", label: "Keyword searches", period: "today", used: 126, total: 300, resets: "Resets in 9h 12m" },
    { id: "export_rows", label: "Export rows", period: "this month", used: 31200, total: 50000, resets: "Resets Jan 4" },
    { id: "lists", label: "Keyword lists", period: "total", used: 9, total: 10, resets: "Does not reset" },
    { id: "api", label: "API requests", period: "this month", used: 2100, total: 10000, resets: "Resets Jan 4" },
  ],
  lists: [
    { name: "Q1 blog topics", keywords: 148, updated: "2026-11-29" },
    { name: "Product page targets", keywords: 62, updated: "2026-11-27" },
    { name: "Competitor gaps", keywords: 311, updated: "2026-11-20" },
  ],
  exports: [
    { name: "email-marketing-us.csv", rows: 1276, status: "Ready", when: "2026-11-30" },
    { name: "crm-software-gb.xlsx", rows: 8400, status: "Ready", when: "2026-11-28" },
    { name: "running-shoes-all.csv", rows: 25000, status: "Expired", when: "2026-11-12" },
  ],
  notifications: [
    { title: "You have used 90% of your keyword lists", tone: "warning" as const, when: "2h ago" },
    { title: "Export crm-software-gb.xlsx is ready", tone: "good" as const, when: "Yesterday" },
    { title: "Your plan renews on Jan 4, 2027", tone: "neutral" as const, when: "3 days ago" },
  ],
};

function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 4294967296;
  };
}

export type AdminRange = 7 | 30 | 90;

export function adminData(range: AdminRange) {
  const r = seeded(42);
  const days = Array.from({ length: 90 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 11, 1) - (89 - i) * 86_400_000);
    const weekday = d.getUTCDay();
    const wk = weekday === 0 || weekday === 6 ? 0.6 : 1;
    const growth = 1 + i / 160;
    return {
      label: d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }),
      registrations: Math.round((18 + r() * 14) * wk * growth),
      revenue: Math.round((1900 + r() * 900) * growth),
      mock: Math.round((5200 + r() * 1800) * wk * growth),
      simA: Math.round((2600 + r() * 1200) * wk * growth),
      simB: Math.round((900 + r() * 700) * wk * growth),
      searches: Math.round((3100 + r() * 900) * wk * growth),
      exports: Math.round((140 + r() * 80) * wk * growth),
    };
  }).slice(-range);
  const sum = (k: "registrations" | "revenue" | "mock" | "simA" | "simB" | "searches" | "exports") => days.reduce((a, b) => a + b[k], 0);
  const requests = sum("mock") + sum("simA") + sum("simB");
  return {
    days,
    kpis: [
      { label: "Total users", value: 12480, delta: 4.2, format: "n" },
      { label: "Active users", value: Math.round(3900 + range * 21), delta: 2.1, format: "n" },
      { label: "New registrations", value: sum("registrations"), delta: 8.4, format: "n" },
      { label: "Active subscriptions", value: 2764, delta: 1.3, format: "n" },
      { label: "MRR", value: 86300, delta: 3.6, format: "$" },
      { label: "Revenue", value: sum("revenue"), delta: 5.9, format: "$" },
      { label: "API requests", value: requests, delta: 11.2, format: "n" },
      { label: "API cost", value: Math.round(requests * 0.0021), delta: -2.4, format: "$" },
    ] as { label: string; value: number; delta: number; format: "n" | "$" }[],
    secondary: { expired: 184, suspended: 23, searches: sum("searches"), exports: sum("exports") },
    providers: [
      { name: "Mock Provider", status: "Healthy", tone: "good" as const, latency: 180, success: 99.9, quota: 12, fallback: 0.1 },
      { name: "Simulated Provider A", status: "Degraded", tone: "warning" as const, latency: 940, success: 96.2, quota: 71, fallback: 4.8 },
      { name: "Simulated Provider B", status: "Cooling down", tone: "critical" as const, latency: 0, success: 81.4, quota: 100, fallback: 31.0 },
    ],
    tools: [
      { key: "ideas", label: "Keyword ideas", value: Math.round(sum("searches") * 0.52) },
      { key: "overview", label: "Keyword overview", value: Math.round(sum("searches") * 0.31) },
      { key: "serp", label: "SERP overview", value: Math.round(sum("searches") * 0.11) },
      { key: "lists", label: "Keyword lists", value: Math.round(sum("searches") * 0.06) },
    ],
    system: [
      { name: "API", status: "Operational", tone: "good" as const },
      { name: "Database", status: "Operational", tone: "good" as const },
      { name: "Cache", status: "Operational", tone: "good" as const },
      { name: "Job queue", status: "38 jobs waiting", tone: "warning" as const },
    ],
    activity: [
      { who: "admin@demo.example", what: "Changed plan of user #8841 to Business", when: "4 min ago" },
      { who: "system", what: "Simulated Provider B circuit opened after 5 timeouts", when: "22 min ago" },
      { who: "support@demo.example", what: "Reset usage counters for user #7710", when: "1h ago" },
      { who: "billing@demo.example", what: "Recorded manual payment for invoice INV-2041", when: "3h ago" },
      { who: "system", what: "Nightly export cleanup removed 214 expired files", when: "7h ago" },
    ],
  };
}
