import { ProviderError, type ProviderContext, type SettingField } from "../types";

/** Controls shared by every sample-data provider, so failures and slowness can be rehearsed from the admin panel. */
export const SIMULATION_FIELDS: SettingField[] = [
  { key: "latencyMs", label: "Added delay (ms)", help: "How long each call waits before answering.", type: "number", default: 0, min: 0, max: 20000 },
  { key: "failureRate", label: "Failure rate (%)", help: "Share of calls that fail on purpose. 100 fails every call.", type: "number", default: 0, min: 0, max: 100 },
  {
    key: "failureMode", label: "Kind of failure", type: "select", default: "upstream_error",
    options: [
      { value: "upstream_error", label: "Server error" }, { value: "timeout", label: "Timeout" }, { value: "rate_limited", label: "Rate limited" },
      { value: "quota_exhausted", label: "Quota used up" }, { value: "bad_response", label: "Unreadable answer" },
    ],
  },
];

const MODES = ["upstream_error", "timeout", "rate_limited", "quota_exhausted", "bad_response"] as const;

/** Waits and fails as the settings say. `random` is injectable so tests are exact. */
export async function simulate(ctx: ProviderContext, random: () => number = Math.random) {
  const delay = Math.min(20000, Math.max(0, Number(ctx.settings.latencyMs) || 0));
  if (delay > 0) {
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(resolve, delay);
      const abort = () => { clearTimeout(t); reject(new ProviderError("timeout", "simulated call exceeded the time limit")); };
      if (ctx.signal.aborted) abort();
      else ctx.signal.addEventListener("abort", abort, { once: true });
    });
  }
  const rate = Math.min(100, Math.max(0, Number(ctx.settings.failureRate) || 0));
  if (rate > 0 && random() * 100 < rate) {
    const mode = MODES.find((m) => m === ctx.settings.failureMode) ?? "upstream_error";
    throw new ProviderError(mode, `simulated failure (${mode})`);
  }
}
