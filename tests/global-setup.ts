import { migrate } from "drizzle-orm/node-postgres/migrator";
import { sql } from "drizzle-orm";
import { closeDb, db } from "../src/server/db/client";
import { seedPermissions } from "../src/server/permissions";
import { syncProviders } from "../src/server/providers/registry";
import { seedBillingDefaults, seedKeywordToolLimits } from "../src/server/billing/plans";

/** Rebuilds the test database from the real migrations before the run. */
export default async function setup() {
  if (!process.env.DATABASE_URL?.endsWith("_test")) throw new Error("Refusing to run tests against a non-test database.");
  await db().execute(sql`drop schema if exists public cascade; create schema public; drop schema if exists drizzle cascade;`);
  await migrate(db(), { migrationsFolder: "./drizzle" });
  await seedPermissions();
  await syncProviders();
  await seedBillingDefaults();
  await seedKeywordToolLimits();
  await closeDb();
}
