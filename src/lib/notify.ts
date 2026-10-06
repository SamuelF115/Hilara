import "server-only";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { schema, type DB, type Tx } from "@/db";
import { appUrl, enqueueMail, parsePrefs, type EmailPrefKey, type MailKind } from "./mail";
import { esc, fmtDay, layout, p, plain, quote } from "./emailTemplates";
import { publish } from "./live";

type Conn = DB | Tx;
export type NotificationType = "MENTION" | "ASSIGNED" | "REVIEW" | "APPROVED" | "REJECTED" | "DUE";

/** Crea avisos para esas personas (nunca para quien hizo la acción, ni para cuentas desactivadas). */
export async function notify(
  conn: Conn,
  userIds: string[],
  n: { type: NotificationType; taskId: string | null; actorId: string | null; message: string },
  /** texto completo para el correo (motivo del rechazo, comentario…) */
  extra: { detail?: string } = {},
) {
  const ids = [...new Set(userIds)].filter((u) => u && u !== n.actorId);
  if (!ids.length) return;
  const active = await conn
    .select({ id: schema.users.id, email: schema.users.email, name: schema.users.name, role: schema.users.role, emailPrefs: schema.users.emailPrefs })
    .from(schema.users)
    .where(and(inArray(schema.users.id, ids), isNull(schema.users.disabledAt)));
  if (!active.length) return;
  await conn.insert(schema.notifications).values(active.map((u) => ({ ...n, userId: u.id })));
  publish({ kind: "notifications", userIds: active.map((u) => u.id) });
  try {
    await emailNotification(conn, active, n, extra);
  } catch (err) {
    // un fallo armando el correo nunca debe deshacer la acción
    console.error("No se pudo preparar el correo:", err);
  }
}

const PREF_OF: Partial<Record<NotificationType, EmailPrefKey>> = {
  ASSIGNED: "assigned",
  REVIEW: "review",
  APPROVED: "decision",
  REJECTED: "decision",
  MENTION: "mention",
};

/** Ruta donde cada rol abre las tareas */
const taskLink = (role: string, taskId: string) =>
  appUrl(`${role === "ADMIN" || role === "LEADER" ? "/" : "/mis-tareas"}?task=${encodeURIComponent(taskId)}`);

async function emailNotification(
  conn: Conn,
  people: { id: string; email: string; name: string; role: string; emailPrefs: string | null }[],
  n: { type: NotificationType; taskId: string | null; actorId: string | null; message: string },
  extra: { detail?: string },
) {
  const pref = PREF_OF[n.type];
  if (!pref || !n.taskId) return;
  const to = people.filter((u) => parsePrefs(u.emailPrefs)[pref]);
  if (!to.length) return;
  const task = await conn.query.tasks.findFirst({
    where: eq(schema.tasks.id, n.taskId),
    columns: { title: true, dueDate: true, priority: true },
    with: { project: { columns: { name: true } } },
  });
  if (!task) return;
  const actor = n.actorId
    ? (await conn.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, n.actorId)).get())?.name ?? "Alguien"
    : "Alguien";
  const t = `«${task.title}»`;
  const subject: Record<string, string> = {
    ASSIGNED: `${actor} te asignó ${t}`,
    REVIEW: `${t} está lista para revisión`,
    APPROVED: `${actor} aprobó ${t} ✓`,
    REJECTED: `${actor} pidió cambios en ${t}`,
    MENTION: `${actor} te mencionó en ${t}`,
  };
  const intro: Record<string, string> = {
    ASSIGNED: `<strong>${esc(actor)}</strong> te asignó esta tarea.`,
    REVIEW: `<strong>${esc(actor)}</strong> terminó el trabajo y la tarea espera tu revisión.`,
    APPROVED: `<strong>${esc(actor)}</strong> revisó y aprobó la tarea. ¡Buen trabajo!`,
    REJECTED: `<strong>${esc(actor)}</strong> revisó la tarea y pidió estos cambios:`,
    MENTION: `<strong>${esc(actor)}</strong> te mencionó en un comentario:`,
  };
  const facts = [
    task.project?.name && `Proyecto: ${task.project.name}`,
    task.dueDate && `Vence: ${fmtDay(task.dueDate)}`,
  ].filter(Boolean) as string[];
  const cta = n.type === "REVIEW" ? "Revisar la tarea" : "Abrir la tarea";
  for (const u of to) {
    const url = taskLink(u.role, n.taskId);
    const html = layout({
      title: subject[n.type],
      intro: intro[n.type],
      body:
        (extra.detail ? quote(extra.detail) : "") +
        p(`<strong>${esc(task.title)}</strong>${facts.length ? `<br><span style="color:#64748b;font-size:13px">${esc(facts.join(" · "))}</span>` : ""}`),
      cta: { label: cta, url },
    });
    const text = plain([
      subject[n.type],
      "",
      extra.detail ? `"${extra.detail}"` : null,
      `Tarea: ${task.title}`,
      ...facts,
      "",
      `${cta}: ${url}`,
    ]);
    await enqueueMail(conn, { to: u.email, toUserId: u.id, kind: pref as MailKind, subject: subject[n.type].slice(0, 180), html, text });
  }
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
