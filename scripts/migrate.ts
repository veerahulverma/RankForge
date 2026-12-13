import { migrate } from "drizzle-orm/node-postgres/migrator";
import { closeDb, db } from "../src/server/db/client";
import { seedPermissions } from "../src/server/permissions";
import { syncProviders } from "../src/server/providers/registry";
import { seedBillingDefaults, seedKeywordToolLimits } from "../src/server/billing/plans";

async function main() {
  await migrate(db(), { migrationsFolder: "./drizzle" });
  await db().transaction((tx) => seedPermissions(tx));
  await db().transaction((tx) => syncProviders(tx));
  if (await db().transaction((tx) => seedBillingDefaults(tx))) console.log("Created starter plans and limits (edit them in the admin panel).");
  if (await db().transaction((tx) => seedKeywordToolLimits(tx))) console.log("Added limits for keyword lists, saved filters and exports (edit them in the admin panel).");
  console.log("Migrations applied; permissions, system roles and data providers are in sync.");
  await closeDb();
}
main().catch((e) => { console.error(e); process.exit(1); });
