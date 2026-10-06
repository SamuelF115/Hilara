import "server-only";
import { lt } from "drizzle-orm";
import { db, schema, type DB, type Tx } from "@/db";

type Conn = DB | Tx;

export type AuditAction =
  | "LOGIN"
  | "LOGIN_FAILED"
  | "LOGOUT_ALL"
  | "SESSION_REVOKED"
  | "PASSWORD_CHANGED"
  | "USER_CREATED"
  | "USER_UPDATED"
  | "USER_ROLE"
  | "USER_DISABLED"
  | "USER_ENABLED"
  | "USER_DELETED"
  | "PASSWORD_RESET"
  | "USER_SESSIONS_CLOSED"
  | "CAPACITY"
  | "TASK_DELETED"
  | "TASK_RESTORED"
  | "TASK_PURGED"
  | "TASKS_IMPORTED"
  | "TAG_DELETED"
  | "TEMPLATE_DELETED"
  | "RECURRING_DELETED"
  | "PROJECT_CREATED"
  | "PROJECT_UPDATED"
  | "PROJECT_ARCHIVED"
  | "PROJECT_DELETED"
  | "SPRINT_STARTED"
  | "SPRINT_CLOSED"
  | "PASSWORD_RESET_REQUESTED"
  | "BACKUP_CREATED"
  | "BACKUP_DOWNLOADED";

export function clientIp(req: Request | null | undefined) {
  if (!req) return null;
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
}

/** Guarda una entrada de auditoría. Nunca hace fallar la operación principal. */
export async function audit(
  entry: {
    actor: { id: string; name: string } | null;
    action: AuditAction;
    summary: string;
    target?: { type: string; id: string } | null;
    details?: Record<string, unknown> | null;
    req?: Request | null;
  },
  conn: Conn = db,
) {
  try {
    await conn.insert(schema.auditLogs).values({
      actorId: entry.actor?.id ?? null,
      actorName: entry.actor?.name ?? null,
      action: entry.action,
      summary: entry.summary.slice(0, 500),
      targetType: entry.target?.type ?? null,
      targetId: entry.target?.id ?? null,
      details: entry.details ? JSON.stringify(entry.details).slice(0, 4000) : null,
      ip: clientIp(entry.req),
      createdAt: new Date(),
    });
  } catch (e) {
    console.error("audit:", e);
  }
}

/** Se conserva 1 año. */
export async function pruneAudit() {
  await db.delete(schema.auditLogs).where(lt(schema.auditLogs.createdAt, new Date(Date.now() - 365 * 86_400_000)));
}
