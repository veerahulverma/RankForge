import { and, eq, isNotNull, lt, or } from "drizzle-orm";
import { logger } from "../core/logger";
import { db, schema } from "../db/client";
import { registerJob } from "./index";
import { expireDue, failStuck, runExport } from "../keywords/exports";
import { pruneLogs } from "../admin/maintenance";

/**
 * Phase 1 mail transport (development and test only): marks the message sent and logs it.
 * In production the message stays queued until a real transport is configured. A real transport becomes a
 * notification plugin later; nothing else changes because callers only write to the outbox.
 */
registerJob("email.send", async (payload) => {
  const id = String(payload.outboxId);
  const [mail] = await db().select().from(schema.emailOutbox).where(eq(schema.emailOutbox.id, id));
  if (!mail || mail.status === "sent") return;
  if (process.env.NODE_ENV === "production") {
    // No real transport exists yet. Leave the message queued rather than claim it was sent.
    logger.warn("email not delivered: no email transport configured", { outboxId: id, template: mail.template });
    return;
  }
  logger.info("email (dev transport)", { to: mail.toEmail, template: mail.template, link: (mail.payload as { url?: string }).url });
  await db().update(schema.emailOutbox).set({ status: "sent", sentAt: new Date(), attempts: mail.attempts + 1 }).where(eq(schema.emailOutbox.id, id));
});

registerJob("maintenance.cleanup", async () => {
  const now = new Date();
  const monthAgo = new Date(now.getTime() - 30 * 86_400_000);
  await db().delete(schema.sessions).where(or(lt(schema.sessions.expiresAt, monthAgo), and(isNotNull(schema.sessions.revokedAt), lt(schema.sessions.revokedAt, monthAgo))));
  await db().delete(schema.emailTokens).where(lt(schema.emailTokens.expiresAt, monthAgo));
  await db().delete(schema.refreshTokens).where(lt(schema.refreshTokens.expiresAt, now));
  await expireDue();
  const stuck = await failStuck();
  if (stuck) logger.warn("unfinished exports closed and refunded", { count: stuck });
  // Sign-in links in old messages are useless once their token has expired; do not keep them.
  await db().update(schema.emailOutbox).set({ payload: {} }).where(lt(schema.emailOutbox.createdAt, new Date(now.getTime() - 7 * 86_400_000)));
  const pruned = await pruneLogs(now);
  if (Object.values(pruned).some((n) => n > 0)) logger.info("old log rows deleted", pruned);
});

registerJob("keywords.export", async (payload) => {
  await runExport(String(payload.exportId));
});
