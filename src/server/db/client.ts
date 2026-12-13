import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { config } from "../core/config";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;
/** A database handle or an open transaction — repositories accept either. */
export type DbOrTx = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

const g = globalThis as unknown as { __rfPool?: Pool; __rfDb?: Db };

export function db(): Db {
  if (!g.__rfDb) {
    g.__rfPool = new Pool({ connectionString: config().DATABASE_URL, max: 10 });
    g.__rfDb = drizzle(g.__rfPool, { schema });
  }
  return g.__rfDb;
}
export async function closeDb() {
  await g.__rfPool?.end();
  g.__rfPool = undefined;
  g.__rfDb = undefined;
}
export { schema };
