import "server-only";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { schema, type DB, type Tx } from "@/db";

type Conn = DB | Tx;
export type NotificationType = "MENTION" | "ASSIGNED" | "REVIEW" | "APPROVED" | "REJECTED";

/** Crea avisos para esas personas (nunca para quien hizo la acción, ni para cuentas desactivadas). */
export async function notify(
  conn: Conn,
  userIds: string[],
  n: { type: NotificationType; taskId: string | null; actorId: string | null; message: string },
) {
  const ids = [...new Set(userIds)].filter((u) => u && u !== n.actorId);
  if (!ids.length) return;
  const active = await conn
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(and(inArray(schema.users.id, ids), isNull(schema.users.disabledAt)));
  if (!active.length) return;
  await conn.insert(schema.notifications).values(active.map((u) => ({ ...n, userId: u.id })));
}

/** Líderes activos (para avisar que hay algo por revisar). */
export async function leaderIds(conn: Conn, except?: string | null) {
  const rows = await conn
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(and(inArray(schema.users.role, ["LEADER", "ADMIN"]), isNull(schema.users.disabledAt), except ? ne(schema.users.id, except) : undefined));
  return rows.map((r) => r.id);
}

/**
 * Menciones dentro de un comentario. Formato guardado: @[Nombre](userId)
 * (el editor lo inserta al elegir a la persona; al mostrarlo se ve como «@Nombre»).
 */
export const MENTION_RE = /@\[([^\]\n]{1,80})\]\(([0-9a-f-]{36})\)/g;
export function mentionedIds(body: string) {
  return [...body.matchAll(MENTION_RE)].map((m) => m[2]);
}

/** Quita el formato de mención para textos cortos ("@[Luis](id)" → "@Luis"). */
export const plainMentions = (body: string) => body.replace(MENTION_RE, "@$1");
