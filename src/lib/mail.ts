import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { and, asc, eq, inArray, lt, lte } from "drizzle-orm";
import { db, schema, type DB, type Tx } from "@/db";
import { logError } from "./errors";

type Conn = DB | Tx;
const O = schema.emailOutbox;

/**
 * Correo saliente por SMTP (Hostinger, Brevo, Resend, Gmail…). Se configura en .env:
 *   SMTP_HOST, SMTP_PORT (465 = SSL, 587 = STARTTLS), SMTP_USER, SMTP_PASS, MAIL_FROM, APP_URL
 * Sin SMTP_HOST los correos no se envían: quedan en Administración → Correos para revisarlos.
 */
export function mailConfig() {
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT || 465);
  const user = process.env.SMTP_USER?.trim();
  return {
    enabled: !!host && process.env.MAIL_DISABLED !== "1",
    host: host ?? null,
    port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "1" || process.env.SMTP_SECURE === "true" : port === 465,
    user: user ?? null,
    from: process.env.MAIL_FROM?.trim() || (user ? `Hilara <${user}>` : "Hilara <no-reply@localhost>"),
  };
}

/** URL pública de la app (para los enlaces de los correos). */
export function appUrl(path = "/") {
  const base = (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  return base + (path.startsWith("/") ? path : `/${path}`);
}

let transport: Transporter | null = null;
let transportKey = "";
function getTransport() {
  const c = mailConfig();
  const key = `${c.host}:${c.port}:${c.secure}:${c.user}`;
  if (!transport || key !== transportKey) {
    transport = nodemailer.createTransport({
      host: c.host!,
      port: c.port,
      secure: c.secure,
      auth: c.user ? { user: c.user, pass: process.env.SMTP_PASS ?? "" } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    });
    transportKey = key;
  }
  return transport;
}

export type MailKind = "assigned" | "review" | "decision" | "mention" | "reminders" | "weekly" | "reset" | "test";

/** Deja el correo en la cola (dentro de la misma transacción que el cambio que lo provoca). */
export async function enqueueMail(
  conn: Conn,
  m: { to: string; toUserId?: string | null; kind: MailKind; subject: string; html: string; text: string },
) {
  const enabled = mailConfig().enabled;
  const [row] = await conn
    .insert(O)
    .values({
      toEmail: m.to,
      toUserId: m.toUserId ?? null,
      kind: m.kind,
      subject: m.subject,
      html: m.html,
      text: m.text,
      status: enabled ? "PENDING" : "LOGGED",
    })
    .returning({ id: O.id });
  if (enabled) kickOutbox();
  return row.id;
}

const BACKOFF_MIN = [1, 5, 30, 120];
let running = false;
let again = false; // llegó correo nuevo mientras se enviaba otro lote
let kickTimer: ReturnType<typeof setTimeout> | null = null;

/** Procesa la cola pronto (sin bloquear la respuesta). */
export function kickOutbox() {
  if (kickTimer) return;
  kickTimer = setTimeout(() => {
    kickTimer = null;
    processOutbox().catch(() => {});
  }, 300);
}

/** Envía los correos pendientes. Reintenta 4 veces con espera creciente; después queda FAILED. */
export async function processOutbox(limit = 20) {
  if (!mailConfig().enabled) return 0;
  if (running) {
    // no se pierde: al terminar el lote actual se vuelve a revisar la cola
    again = true;
    return 0;
  }
  running = true;
  again = false;
  let sent = 0;
  try {
    const due = await db
      .select()
      .from(O)
      .where(and(eq(O.status, "PENDING"), lte(O.sendAfter, new Date())))
      .orderBy(asc(O.createdAt))
      .limit(limit);
    const c = mailConfig();
    for (const m of due) {
      try {
        await getTransport().sendMail({ from: c.from, to: m.toEmail, subject: m.subject, html: m.html, text: m.text });
        await db.update(O).set({ status: "SENT", sentAt: new Date(), attempts: m.attempts + 1, lastError: null }).where(eq(O.id, m.id));
        sent++;
      } catch (err) {
        const attempts = m.attempts + 1;
        const msg = (err as Error).message?.slice(0, 500) ?? "Error";
        await db
          .update(O)
          .set({
            attempts,
            lastError: msg,
            status: attempts > BACKOFF_MIN.length ? "FAILED" : "PENDING",
            sendAfter: new Date(Date.now() + (BACKOFF_MIN[attempts - 1] ?? 120) * 60_000),
          })
          .where(eq(O.id, m.id));
        if (attempts > BACKOFF_MIN.length) void logError("server", err, { path: `correo: ${m.kind} → ${m.toEmail}` });
      }
    }
  } finally {
    running = false;
    if (again) kickOutbox();
  }
  return sent;
}

/** Envío inmediato (prueba de configuración). Lanza el error de SMTP si falla. */
export async function sendNow(to: string, subject: string, html: string, text: string) {
  const c = mailConfig();
  if (!c.enabled) throw new Error("El correo no está configurado (falta SMTP_HOST en .env)");
  await getTransport().sendMail({ from: c.from, to, subject, html, text });
}

/** Reintentar ahora los fallidos. */
export async function retryFailed() {
  const r = await db
    .update(O)
    .set({ status: "PENDING", attempts: 0, sendAfter: new Date() })
    .where(inArray(O.status, ["FAILED"]))
    .returning({ id: O.id });
  kickOutbox();
  return r.length;
}

/** Se guardan 90 días. */
export async function pruneOutbox() {
  await db.delete(O).where(lt(O.createdAt, new Date(Date.now() - 90 * 86_400_000)));
}

// ─── Preferencias de cada persona ───────────────────────────────────────────

export const EMAIL_PREFS = [
  ["assigned", "Cuando me asignan una tarea"],
  ["review", "Cuando una tarea queda lista para revisión (líderes)"],
  ["decision", "Cuando aprueban mi tarea o piden cambios"],
  ["mention", "Cuando me mencionan en un comentario"],
  ["reminders", "Recordatorio de vencimientos (7 a. m.: vence mañana, vence hoy, vencidas)"],
  ["weekly", "Resumen semanal (lunes 7 a. m.)"],
] as const;
export type EmailPrefKey = (typeof EMAIL_PREFS)[number][0];

export function parsePrefs(raw: string | null | undefined): Record<EmailPrefKey, boolean> {
  let saved: Partial<Record<EmailPrefKey, boolean>> = {};
  try {
    saved = raw ? JSON.parse(raw) : {};
  } catch {
    /* valor dañado: todo activo */
  }
  return Object.fromEntries(EMAIL_PREFS.map(([k]) => [k, saved[k] !== false])) as Record<EmailPrefKey, boolean>;
}
