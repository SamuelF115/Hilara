import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { schema, type DB, type Tx } from "@/db";

type Conn = DB | Tx;
const { timeEntries } = schema;

/** Detiene los cronómetros en marcha que coincidan (por usuario, tarea o subtarea). */
export async function stopTimers(conn: Conn, where: { userId?: string; taskId?: string; subtaskId?: string }) {
  const conds = [isNull(timeEntries.endedAt)];
  if (where.userId) conds.push(eq(timeEntries.userId, where.userId));
  if (where.taskId) conds.push(eq(timeEntries.taskId, where.taskId));
  if (where.subtaskId) conds.push(eq(timeEntries.subtaskId, where.subtaskId));
  // un registro de menos de 1 minuto se descarta (clic por error)
  const now = Date.now();
  await conn.delete(timeEntries).where(and(...conds, sql`${now} - ${timeEntries.startedAt} < 60000`));
  await conn.update(timeEntries).set({ endedAt: new Date(now) }).where(and(...conds));
}
