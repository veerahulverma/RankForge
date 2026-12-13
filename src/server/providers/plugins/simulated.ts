import { generateKeywordIdeas, MOCK_SOURCE } from "@/modules/keyword-research/mock/generator";
import { ProviderError, type ProviderContext, type ProviderPlugin } from "../types";
import { simulate, SIMULATION_FIELDS } from "./simulation";

/**
 * Two stand-ins for paid keyword APIs. They call nothing outside this process and return generated
 * sample rows, always labelled as sample data. They exist to exercise the provider layer: credentials,
 * routing strategies, quotas, country coverage and failover. Both are created disabled.
 */
function checkKey(ctx: ProviderContext) {
  const key = ctx.credentials.apiKey;
  // The stand-in "accepts" any key that starts with sim_, so a wrong key can be rehearsed too.
  if (!key) throw new ProviderError("auth_failed", "no API key on this account");
  if (!key.startsWith("sim_")) throw new ProviderError("auth_failed", "API key was refused");
}

export const simAlphaProvider: ProviderPlugin = {
  manifest: {
    id: "sim-alpha",
    name: "Simulated provider A",
    version: "1.0.0",
    description: "Sample-data stand-in for a paid keyword API that needs an API key (any key starting with sim_ is accepted).",
    capabilities: ["keyword_ideas"],
    authMethod: "api_key",
    credentialFields: [{ key: "apiKey", label: "API key" }],
    settingsFields: SIMULATION_FIELDS,
    simulated: true,
    defaults: { priority: 50, timeoutMs: 5000, cacheTtlSec: 3600, enabled: false, costPerRequest: "0.002000" },
  },
  source: { ...MOCK_SOURCE, providerId: "sim-alpha", providerName: "Simulated provider A" },
  async keywordIdeas({ seed, country }, ctx) {
    checkKey(ctx);
    await simulate(ctx);
    return generateKeywordIdeas(seed, country);
  },
  async healthCheck(ctx) {
    checkKey(ctx);
    await simulate(ctx);
  },
};

export const simBetaProvider: ProviderPlugin = {
  manifest: {
    id: "sim-beta",
    name: "Simulated provider B",
    version: "1.0.0",
    description: "Sample-data stand-in for a cheaper, slower keyword API without a key that covers only some countries.",
    capabilities: ["keyword_ideas"],
    authMethod: "none",
    settingsFields: SIMULATION_FIELDS.map((f) => (f.key === "latencyMs" ? { ...f, default: 150 } : f)),
    simulated: true,
    defaults: { priority: 60, timeoutMs: 5000, cacheTtlSec: 3600, enabled: false, costPerRequest: "0.000500", countries: ["US", "GB", "IN"] },
  },
  source: { ...MOCK_SOURCE, providerId: "sim-beta", providerName: "Simulated provider B" },
  async keywordIdeas({ seed, country }, ctx) {
    await simulate(ctx);
    return generateKeywordIdeas(seed, country);
  },
  healthCheck: (ctx) => simulate(ctx),
};
