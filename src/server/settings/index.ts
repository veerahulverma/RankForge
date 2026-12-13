import { eq } from "drizzle-orm";
import { z, type ZodType } from "zod";
import { err } from "../core/errors";
import { db, schema } from "../db/client";

/** Every system setting, its type and its value when no admin has set it. Values live in `system_settings`. */
export const SETTINGS = {
  "registration.enabled": { schema: z.boolean(), default: true, label: "Allow new registrations", description: "When off, the registration page and API refuse new accounts." },
  "billing.default_plan": { schema: z.string().min(1).max(60), default: "free", label: "Default plan", description: "Slug of the plan that applies to users without an active subscription." },
  "keywords.require_verified_email": { schema: z.boolean(), default: false, label: "Require a verified email to search", description: "When on, keyword searches are refused until the user confirms their email address." },
  "exports.retention_hours": { schema: z.number().int().min(1).max(720), default: 24, label: "Keep export files for (hours)", description: "Export files are deleted this many hours after they are created. Applies to new exports." },
  "logs.retention_days": { schema: z.number().int().min(35).max(3650), default: 90, label: "Keep activity logs for (days)", description: "Provider requests, sign-in attempts, usage events and finished background jobs older than this are deleted hourly. The audit log is kept. Minimum 35 days." },
} satisfies Record<string, { schema: ZodType; default: unknown; label: string; description: string }>;
export type SettingKey = keyof typeof SETTINGS;
type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]["schema"]>;

export async function getSetting<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
  const [row] = await db().select().from(schema.systemSettings).where(eq(schema.systemSettings.key, key));
  if (!row) return SETTINGS[key].default as SettingValue<K>;
  const parsed = SETTINGS[key].schema.safeParse(row.value);
  return (parsed.success ? parsed.data : SETTINGS[key].default) as SettingValue<K>;
}
export async function listSettings() {
  const rows = await db().select().from(schema.systemSettings);
  return (Object.keys(SETTINGS) as SettingKey[]).map((key) => {
    const row = rows.find((r) => r.key === key);
    const def = SETTINGS[key];
    return { key, label: def.label, description: def.description, type: typeof def.default, value: row ? row.value : def.default, isDefault: !row, updatedAt: row?.updatedAt ?? null };
  });
}
export async function setSetting(key: string, value: unknown, updatedBy: string) {
  if (!(key in SETTINGS)) throw err.notFound("Setting");
  const parsed = SETTINGS[key as SettingKey].schema.safeParse(value);
  if (!parsed.success) throw err.validation({ value: "This value is not valid for the setting." });
  if (key === "billing.default_plan") {
    const [plan] = await db().select({ id: schema.plans.id, archivedAt: schema.plans.archivedAt }).from(schema.plans).where(eq(schema.plans.slug, parsed.data as string));
    if (!plan || plan.archivedAt) throw err.validation({ value: "No active plan has this slug." });
  }
  await db().insert(schema.systemSettings).values({ key, value: parsed.data, updatedBy }).onConflictDoUpdate({ target: schema.systemSettings.key, set: { value: parsed.data, updatedBy, updatedAt: new Date() } });
  return parsed.data;
}
