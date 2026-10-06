import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db, schema, type DB, type Tx } from "@/db";
import { appUrl, enqueueMail } from "./mail";
import { esc, layout, p, plain } from "./emailTemplates";

type Conn = DB | Tx;
const R = schema.passwordResets;
const hash = (t: string) => createHash("sha256").update(t).digest("hex");

/** Crea un enlace de un solo uso (invalida los anteriores de esa persona). */
export async function createResetLink(conn: Conn, userId: string, hours: number, ip?: string | null) {
  const token = randomBytes(32).toString("base64url");
  await conn.update(R).set({ usedAt: new Date() }).where(and(eq(R.userId, userId), isNull(R.usedAt)));
  await conn.insert(R).values({ userId, tokenHash: hash(token), expiresAt: new Date(Date.now() + hours * 3_600_000), ip: ip ?? null });
  return appUrl(`/restablecer?token=${token}`);
}

/** Enlace válido → la persona (sin marcarlo como usado). */
export async function findReset(token: string) {
  if (!token || token.length > 100) return null;
  const row = await db
    .select({ id: R.id, userId: R.userId, name: schema.users.name, email: schema.users.email, role: schema.users.role })
    .from(R)
    .innerJoin(schema.users, eq(schema.users.id, R.userId))
    .where(and(eq(R.tokenHash, hash(token)), isNull(R.usedAt), gt(R.expiresAt, new Date()), isNull(schema.users.disabledAt)))
    .get();
  return row ?? null;
}

export async function markResetUsed(conn: Conn, id: string) {
  const r = await conn.update(R).set({ usedAt: new Date() }).where(and(eq(R.id, id), isNull(R.usedAt))).returning({ id: R.id });
  return r.length > 0;
}

/** Correo «crea una contraseña nueva» */
export async function sendResetEmail(conn: Conn, user: { id: string; name: string; email: string }, ip?: string | null) {
  const url = await createResetLink(conn, user.id, 1, ip);
  await enqueueMail(conn, {
    to: user.email,
    toUserId: user.id,
    kind: "reset",
    subject: "Crea una contraseña nueva para Team Tasks",
    html: layout({
      title: "Restablecer tu contraseña",
      intro: `Hola ${esc(user.name.split(" ")[0])}, alguien (probablemente tú) pidió cambiar la contraseña de tu cuenta.`,
      body: p("El enlace sirve <strong>una sola vez</strong> y vence en <strong>1 hora</strong>. Si no lo pediste, ignora este correo: tu contraseña sigue igual."),
      cta: { label: "Crear contraseña nueva", url },
      footer: "Por seguridad, nunca te pediremos tu contraseña por correo.",
    }),
    text: plain([
      `Hola ${user.name.split(" ")[0]},`,
      "",
      "Para crear una contraseña nueva abre este enlace (vale 1 hora y sirve una sola vez):",
      url,
      "",
      "Si no lo pediste, ignora este correo.",
    ]),
  });
}

/** Correo de bienvenida con enlace para crear su contraseña (vale 72 h) */
export async function sendInviteEmail(conn: Conn, user: { id: string; name: string; email: string }, invitedBy: string) {
  const url = await createResetLink(conn, user.id, 72);
  await enqueueMail(conn, {
    to: user.email,
    toUserId: user.id,
    kind: "reset",
    subject: `${invitedBy} te invitó a Team Tasks`,
    html: layout({
      title: "Bienvenido a Team Tasks",
      intro: `Hola ${esc(user.name.split(" ")[0])}, <strong>${esc(invitedBy)}</strong> te agregó al equipo.`,
      body: p("Crea tu contraseña con el botón (el enlace vale 72 horas). Después entras con tu correo y esa contraseña."),
      cta: { label: "Crear mi contraseña", url },
      footer: "Si no esperabas esta invitación, puedes ignorar este correo.",
    }),
    text: plain([`Hola ${user.name.split(" ")[0]},`, "", `${invitedBy} te agregó a Team Tasks. Crea tu contraseña aquí (vale 72 horas):`, url]),
  });
}
