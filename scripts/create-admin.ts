// Usage: npm run admin:create -- <email> <password> [name]
import { eq, sql } from "drizzle-orm";
import { closeDb, db, schema } from "../src/server/db/client";
import { hashPassword, passwordSchema } from "../src/server/auth/passwords";
import { assignRole } from "../src/server/permissions";

async function main() {
  const [email, password, name = "Administrator"] = process.argv.slice(2);
  if (!email || !password) throw new Error("Usage: npm run admin:create -- <email> <password> [name]");
  passwordSchema.parse(password);
  const [existing] = await db().select().from(schema.users).where(eq(sql`lower(${schema.users.email})`, email.toLowerCase()));
  const id = existing?.id ?? (await db().insert(schema.users).values({ email: email.toLowerCase(), passwordHash: await hashPassword(password), emailVerifiedAt: new Date() }).returning({ id: schema.users.id }))[0].id;
  if (!existing) await db().insert(schema.userProfiles).values({ userId: id, name });
  await assignRole(id, "user");
  await assignRole(id, "super_admin");
  console.log(`${existing ? "Existing user promoted" : "Created"}: ${email} is a super administrator.`);
  await closeDb();
}
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
