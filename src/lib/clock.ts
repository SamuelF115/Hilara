/**
 * Hora local del equipo para tareas programadas (recordatorios 7 a. m., resumen del lunes).
 * Se toma de APP_TIMEZONE (por defecto America/Bogota), así no depende de la zona del servidor.
 */
export const APP_TZ = process.env.APP_TIMEZONE || "America/Bogota";

/** Partes de la fecha/hora en la zona del equipo */
export function zonedParts(d = new Date(), tz = APP_TZ) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  });
  const parts = Object.fromEntries(f.formatToParts(d).map((p) => [p.type, p.value]));
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
  return {
    ymd: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    weekday,
  };
}

/** Suma días a una fecha "YYYY-MM-DD" */
export function addDaysYmd(ymd: string, n: number) {
  const [y, m, d] = ymd.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}
