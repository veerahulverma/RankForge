import { eq } from "drizzle-orm";
import { db, schema, type DbOrTx } from "../db/client";
import { liveSuggestProvider } from "./plugins/live-suggest";
import { mockProvider } from "./plugins/mock";
import { simAlphaProvider, simBetaProvider } from "./plugins/simulated";
import type { ProviderPlugin } from "./types";

/** Code that can talk to a data source. Whether and when each is used is decided by database rows. */
const plugins = new Map<string, ProviderPlugin>();
export function registerProvider(p: ProviderPlugin) {
  plugins.set(p.manifest.id, p);
}
export function getPlugin(id: string) {
  return plugins.get(id);
}
export function listPlugins() {
  return [...plugins.values()];
}
registerProvider(liveSuggestProvider);
registerProvider(mockProvider);
registerProvider(simAlphaProvider);
registerProvider(simBetaProvider);

/**
 * Makes sure every registered plugin has its plugin, provider, capability and default account rows.
 * Existing rows are left alone, so priority, enabled state and settings changed by an admin survive.
 */
export async function syncProviders(tx: DbOrTx = db()) {
  for (const p of listPlugins()) {
    const m = p.manifest;
    await tx.insert(schema.plugins).values({ id: `provider:${m.id}`, name: m.name, category: "seo_data_provider", version: m.version, status: "active", manifest: { ...m } })
      .onConflictDoUpdate({ target: schema.plugins.id, set: { version: m.version, manifest: { ...m }, updatedAt: new Date() } });
    const settings = Object.fromEntries((m.settingsFields ?? []).map((f) => [f.key, f.default]));
    await tx.insert(schema.providers).values({ identifier: m.id, pluginId: `provider:${m.id}`, name: m.name, authMethod: m.authMethod, priority: m.defaults.priority, timeoutMs: m.defaults.timeoutMs, cacheTtlSec: m.defaults.cacheTtlSec, enabled: m.defaults.enabled ?? true, costPerRequest: m.defaults.costPerRequest ?? "0", countries: m.defaults.countries ?? [], settings })
      .onConflictDoNothing({ target: schema.providers.identifier });
    const [row] = await tx.select({ id: schema.providers.id }).from(schema.providers).where(eq(schema.providers.identifier, m.id));
    for (const capability of m.capabilities) await tx.insert(schema.providerCapabilities).values({ providerId: row.id, capability }).onConflictDoNothing();
    const accounts = await tx.select({ id: schema.providerAccounts.id }).from(schema.providerAccounts).where(eq(schema.providerAccounts.providerId, row.id));
    if (!accounts.length) await tx.insert(schema.providerAccounts).values({ providerId: row.id, label: "default" });
  }
}
