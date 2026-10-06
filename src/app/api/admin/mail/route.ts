import { NextResponse } from "next/server";
import { z } from "zod";
import { and, count, desc, eq, gte } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, HttpError, requireActor, requireAdmin } from "@/lib/api";
import { APP_TZ, zonedParts } from "@/lib/clock";
import { runDueReminders, runWeeklySummary } from "@/lib/digests";
import { layout, p, plain } from "@/lib/emailTemplates";
import { appUrl, enqueueMail, mailConfig, processOutbox, retryFailed, sendNow } from "@/lib/mail";

const O = schema.emailOutbox;

/** Estado del correo y últimos envíos (solo administrador). */
export async function GET(req: Request) {
  try {
    requireAdmin(await requireActor(req));
    const c = mailConfig();
    const [recent, [pending], [failed], [sent]] = await Promise.all([
      db
        .select({ id: O.id, toEmail: O.toEmail, kind: O.kind, subject: O.subject, status: O.status, attempts: O.attempts, lastError: O.lastError, createdAt: O.createdAt, sentAt: O.sentAt })
        .from(O)
        .orderBy(desc(O.createdAt))
        .limit(60),
      db.select({ n: count() }).from(O).where(eq(O.status, "PENDING")),
      db.select({ n: count() }).from(O).where(eq(O.status, "FAILED")),
      db.select({ n: count() }).from(O).where(and(eq(O.status, "SENT"), gte(O.sentAt, new Date(Date.now() - 86_400_000)))),
    ]);
    return NextResponse.json({
      config: {
        enabled: c.enabled,
        host: c.host,
        port: c.port,
        secure: c.secure,
        user: c.user,
        from: c.from,
        appUrl: appUrl("/"),
        timezone: APP_TZ,
        reminderHour: Number(process.env.REMINDER_HOUR ?? 7),
      },
      counts: { pending: pending.n, failed: failed.n, sent24h: sent.n },
      recent,
    });
  } catch (err) {
    return handleError(err);
  }
}

const actionSchema = z.object({ action: z.enum(["test", "reminders", "weekly", "retry", "flush"]) });

/** Acciones: correo de prueba, ejecutar recordatorios/resumen ahora, reintentar fallidos. */
export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    requireAdmin(actor);
    const { action } = actionSchema.parse(await req.json());
    const today = zonedParts().ymd;
    if (action === "test") {
      const subject = "Correo de prueba de Team Tasks ✓";
      const html = layout({
        title: "¡El correo funciona!",
        intro: `Hola ${actor.name.split(" ")[0]}, este es un correo de prueba.`,
        body: p("Si lo recibiste, Team Tasks ya puede enviar avisos, recordatorios, el resumen semanal y los enlaces para recuperar la contraseña."),
        cta: { label: "Abrir Team Tasks", url: appUrl("/") },
      });
      const text = plain(["¡El correo funciona!", "Team Tasks ya puede enviar avisos y recordatorios."]);
      if (!mailConfig().enabled) {
        await enqueueMail(db, { to: actor.email, toUserId: actor.id, kind: "test", subject, html, text });
        return NextResponse.json({ ok: true, message: "Sin SMTP configurado: el correo quedó en la lista (sin enviar) para que veas cómo se ve." });
      }
      try {
        await sendNow(actor.email, subject, html, text);
      } catch (err) {
        throw new HttpError(502, `El servidor de correo respondió: ${(err as Error).message}`);
      }
      return NextResponse.json({ ok: true, message: `Correo de prueba enviado a ${actor.email}. Revisa también la carpeta de spam.` });
    }
    if (action === "reminders") {
      const r = await runDueReminders(today);
      await processOutbox();
      return NextResponse.json({ ok: true, message: `Recordatorios generados: ${r.notified} avisos en la campana y ${r.emails} correos.` });
    }
    if (action === "weekly") {
      const r = await runWeeklySummary(today);
      await processOutbox();
      return NextResponse.json({ ok: true, message: `Resumen semanal generado: ${r.emails} correos.` });
    }
    if (action === "retry") {
      const n = await retryFailed();
      return NextResponse.json({ ok: true, message: `${n} correos vuelven a la cola.` });
    }
    const n = await processOutbox(100);
    return NextResponse.json({ ok: true, message: `${n} correos enviados.` });
  } catch (err) {
    return handleError(err);
  }
}
