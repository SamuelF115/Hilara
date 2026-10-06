import "server-only";
import { sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { zonedParts } from "./clock";
import { runDueReminders, runWeeklySummary } from "./digests";
import { logError } from "./errors";
import { processOutbox, pruneOutbox } from "./mail";

/** Hora (zona del equipo) a la que salen recordatorios y resumen semanal */
const HOUR = Math.min(23, Math.max(0, Number(process.env.REMINDER_HOUR ?? 7)));

/**
 * Marca un trabajo como hecho para `value` (p. ej. la fecha de hoy).
 * Devuelve true solo a quien lo marca primero (seguro con varios procesos).
 */
async function claim(key: string, value: string) {
  const r = await db.run(
    sql`insert into ${schema.appMeta} (key, value) values (${key}, ${value})
        on conflict(key) do update set value = excluded.value where ${schema.appMeta.value} is not excluded.value`,
  );
  return r.rowsAffected > 0;
}

/** Revisa si toca algún trabajo programado. Se llama cada minuto. */
export async function tick(now = new Date()) {
  const z = zonedParts(now);
  const done: string[] = [];
  if (z.hour >= HOUR) {
    if (await claim("job:due_reminders", z.ymd)) {
      const r = await runDueReminders(z.ymd);
      done.push(`recordatorios: ${r.notified} avisos, ${r.emails} correos`);
    }
    if (z.weekday === 1 && (await claim("job:weekly_summary", z.ymd))) {
      const r = await runWeeklySummary(z.ymd);
      done.push(`resumen semanal: ${r.emails} correos`);
    }
    if (await claim("job:prune_outbox", z.ymd)) await pruneOutbox();
  }
  return done;
}

const G = globalThis as unknown as { __ttJobs?: boolean };

/** Arranca el programador (una vez por proceso). */
export function startJobs() {
  if (G.__ttJobs || process.env.JOBS_DISABLED === "1") return;
  G.__ttJobs = true;
  const safe = (name: string, fn: () => Promise<unknown>) => () =>
    fn().catch((err) => {
      console.error(`[jobs] ${name}:`, err);
      void logError("server", err, { path: `tarea programada: ${name}` });
    });
  // primera revisión a los 10 s (deja arrancar el servidor)
  setTimeout(safe("tick", () => tick().then((d) => d.length && console.log("[jobs]", d.join(" · ")))), 10_000);
  setInterval(safe("tick", () => tick().then((d) => d.length && console.log("[jobs]", d.join(" · ")))), 60_000);
  setInterval(safe("correo", () => processOutbox()), 15_000);
  console.log(`[jobs] programador activo (recordatorios a las ${HOUR}:00, zona ${process.env.APP_TIMEZONE || "America/Bogota"})`);
}
