import { generateKeywordIdeas, MOCK_SOURCE } from "@/modules/keyword-research/mock/generator";
import type { ProviderPlugin } from "../types";
import { simulate, SIMULATION_FIELDS } from "./simulation";

/** Deterministic sample data. Always labelled as mock wherever it is shown. */
export const mockProvider: ProviderPlugin = {
  manifest: {
    id: "mock",
    name: "Mock data provider",
    version: "1.1.0",
    description: "Generated sample keywords for development and as a clearly labelled fallback.",
    capabilities: ["keyword_ideas"],
    authMethod: "none",
    settingsFields: SIMULATION_FIELDS,
    simulated: true,
    defaults: { priority: 100, timeoutMs: 5000, cacheTtlSec: 3600 },
  },
  source: MOCK_SOURCE,
  async keywordIdeas({ seed, country }, ctx) {
    await simulate(ctx);
    return generateKeywordIdeas(seed, country);
  },
  healthCheck: (ctx) => simulate(ctx),
};
