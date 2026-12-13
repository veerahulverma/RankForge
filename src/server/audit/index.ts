import { and, desc, eq, ilike, sql } from "drizzle-orm";
import { db, schema, type DbOrTx } from "../db/client";
import { redact } from "../core/logger";

export interface RequestMeta {
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string;
}
export interface AuditEntry {
  category: "auth" | "admin" | "user" | "security" | "billing" | "system";
  action: string;
  actorId?: string | null;
  impersonatorId?: string | null;
  targetType?: string;
  targetId?: string;
  meta?: Record<string, unknown>;
}

/** Appends to the audit log. Metadata is redacted before it is stored. */
export async function audit(entry: AuditEntry, req: RequestMeta = {}, tx: DbOrTx = db()) {
  await tx.insert(schema.auditLogs).values({
    category: entry.category,
    action: entry.action,
    actorId: entry.actorId ?? null,
    impersonatorId: entry.impersonatorId ?? null,
    targetType: entry.targetType,
    targetId: entry.targetId,
    ip: req.ip ?? null,
    userAgent: req.userAgent?.slice(0, 300) ?? null,
    requestId: req.requestId,
    meta: redact(entry.meta ?? {}) as Record<string, unknown>,
  });
}

export async function listAuditLogs(q: { page: number; pageSize: number; category?: string; action?: string; actorId?: string }) {
  const where = and(
    q.category ? eq(schema.auditLogs.category, q.category) : undefined,
    q.action ? ilike(schema.auditLogs.action, `%${q.action.replace(/[%_]/g, "")}%`) : undefined,
    q.actorId ? eq(schema.auditLogs.actorId, q.actorId) : undefined,
  );
  const [rows, [{ total }]] = await Promise.all([
    db().select().from(schema.auditLogs).where(where).orderBy(desc(schema.auditLogs.createdAt)).limit(q.pageSize).offset((q.page - 1) * q.pageSize),
    db().select({ total: sql<number>`count(*)::int` }).from(schema.auditLogs).where(where),
  ]);
  return { rows, total };
}
