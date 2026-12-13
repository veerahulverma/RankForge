import type { DataSource, KeywordRow } from "@/modules/keyword-research/types";

/** What a tool can ask the provider layer for. Tools name a capability, never a provider. */
export type Capability = "keyword_ideas" | "serp";
export const CAPABILITIES: Capability[] = ["keyword_ideas", "serp"];

export interface KeywordIdeasInput {
  seed: string;
  country: string;
  language: string;
}

export interface ProviderContext {
  signal: AbortSignal;
  /** Admin-editable settings from the provider's database row. */
  settings: Record<string, unknown>;
  /** Decrypted credentials of the account being used. Server memory only; never logged or returned. */
  credentials: Record<string, string>;
}

/** One admin-editable setting of a provider. Drives validation and the settings form. */
export interface SettingField {
  key: string;
  label: string;
  help?: string;
  type: "number" | "select" | "boolean";
  default: number | string | boolean;
  min?: number;
  max?: number;
  options?: { value: string; label: string }[];
}

/**
 * A data provider plugin. It turns a provider-specific source into the normalized schema.
 * Configuration (enabled, priority, timeout, cache time, accounts) lives in the database, not here.
 */
export interface ProviderPlugin {
  manifest: {
    id: string;
    name: string;
    version: string;
    description: string;
    capabilities: Capability[];
    authMethod: "none" | "api_key";
    /** Secret fields an account needs, e.g. an API key. Values are stored encrypted. */
    credentialFields?: { key: string; label: string }[];
    settingsFields?: SettingField[];
    /** True for providers that generate sample data instead of calling a real service. */
    simulated?: boolean;
    /** Values used only when the provider row is first created. */
    defaults: { priority: number; timeoutMs: number; cacheTtlSec: number; enabled?: boolean; costPerRequest?: string; countries?: string[] };
  };
  /** What clients are told about the origin of the data. Never contains upstream addresses. */
  source: DataSource;
  keywordIdeas?(input: KeywordIdeasInput, ctx: ProviderContext): Promise<KeywordRow[]>;
  /** A cheap call that proves the provider answers. Falls back to a small real request when absent. */
  healthCheck?(ctx: ProviderContext): Promise<void>;
}

export type ProviderErrorCode =
  | "timeout" | "rate_limited" | "upstream_error" | "bad_response"
  /** The account's credentials were refused. */
  | "auth_failed"
  /** The provider says the account's quota or credits are used up. */
  | "quota_exhausted"
  /** The provider cannot serve this request (country, language, operation). Not a fault. */
  | "unsupported"
  /** The request itself is wrong. No other provider is tried. */
  | "invalid_input";

export class ProviderError extends Error {
  constructor(readonly code: ProviderErrorCode, message: string) {
    super(message);
  }
}
