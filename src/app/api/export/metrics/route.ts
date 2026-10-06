import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, isLeader, requireActor } from "@/lib/api";
import { PRIORITY_LABELS, STATUS_LABELS } from "@/lib/constants";
import { addSheet, newBook, stamp, xlsxResponse } from "@/lib/excel";
import { computeMetrics } from "@/lib/metrics";
import { computeCapacity } from "@/lib/planning";
import { scopeProjects } from "@/lib/projects";

const hrs = (h: number | null) => (h === null ? null : Math.round(h * 10) / 10);
const pct = (r: number | null) => (r === null ? null : r);

/** Métricas a Excel. Mismos parámetros que /api/metrics (?days=&userId=). */
export async function GET(req: Request) {
  try {
    const actor = await requireActor(req);
    const sp = new URL(req.url).searchParams;
    const daysRaw = sp.get("days");
    const days = daysRaw && daysRaw !== "all" ? Math.max(1, Math.min(3650, Number(daysRaw) || 30)) : null;
    // los miembros solo pueden exportar sus propias métricas
    const userId = isLeader(actor) ? sp.get("userId") || null : actor.id;
    const projectIds = isLeader(actor) ? await scopeProjects(db, actor, sp.get("projectId")) : null;
    const m = await computeMetrics({ days, userId, personal: !isLeader(actor), projectIds });
    const who = userId
      ? ((await db.query.users.findFirst({ where: eq(schema.users.id, userId), columns: { name: true } }))?.name ?? "")
      : "Todo el equipo";

    const wb = newBook();
    const k = m.kpis;
    const resumen = addSheet(
      wb,
      "Resumen",
      [
        { header: "Indicador", key: "k", width: 42 },
        { header: "Valor", key: "v", width: 16 },
        { header: "Periodo anterior", key: "p", width: 16 },
      ],
      [
        { k: "Alcance", v: who },
        { k: "Periodo", v: days ? `Últimos ${days} días` : "Todo el historial" },
        { k: "Generado", v: new Date().toLocaleString("es-CO") },
        {},
        { k: "Tareas completadas", v: k.completed, p: k.completedPrev },
        { k: "Puntos completados", v: k.points, p: k.pointsPrev },
        { k: "Tareas creadas", v: k.created },
        { k: "Tiempo de ciclo, mediana (horas)", v: hrs(k.medianCycleHours), p: hrs(k.medianCyclePrevHours) },
        { k: "Entregadas a tiempo (%)", v: pct(k.onTimeRate) },
        { k: "Con fecha límite (completadas)", v: k.withDueCount },
        { k: "Tasa de rechazo (%)", v: pct(k.rejectionRate) },
        { k: "Revisiones aprobadas", v: k.approved },
        { k: "Revisiones rechazadas", v: k.rejected },
        { k: "Abiertas ahora", v: k.open },
        { k: "Vencidas ahora", v: k.overdueOpen },
        { k: "En revisión ahora", v: k.inReview },
        { k: "Sin responsable", v: k.unassignedOpen },
        { k: "Horas registradas", v: k.loggedHours },
        { k: "Horas estimadas (tareas completadas)", v: k.estimateDone },
        { k: "Horas reales (tareas completadas)", v: k.loggedDone },
        {},
        { k: "Resumen automático" },
        ...m.insights.map((i) => ({ k: i.text })),
      ],
    );
    for (const r of [9, 11]) resumen.getCell(`B${r + 1}`).numFmt = "0%";

    addSheet(
      wb,
      "Por persona",
      [
        { header: "Persona", key: "name", width: 22 },
        { header: "Completadas", key: "completed", width: 12 },
        { header: "Puntos", key: "points", width: 9 },
        { header: "A tiempo", key: "onTime", width: 10, fmt: "0%" },
        { header: "Con fecha", key: "withDue", width: 10 },
        { header: "Tasa de rechazo", key: "rej", width: 12, fmt: "0%" },
        { header: "Ciclo mediana (h)", key: "cycle", width: 12, fmt: "0.0" },
        { header: "Horas registradas", key: "logged", width: 12, fmt: "0.0" },
        { header: "Abiertas", key: "open", width: 9 },
        { header: "En curso", key: "inProgress", width: 9 },
        { header: "Vencidas", key: "overdue", width: 9 },
      ],
      m.people.map((p) => ({
        name: p.name,
        completed: p.completed,
        points: p.points,
        onTime: p.onTimeRate,
        withDue: p.withDue,
        rej: p.rejectionRate,
        cycle: hrs(p.medianCycleHours),
        logged: p.loggedHours,
        open: p.open,
        inProgress: p.inProgress,
        overdue: p.overdue,
      })),
    );
    addSheet(
      wb,
      "Creadas vs completadas",
      [
        { header: m.range.granularity === "day" ? "Día" : m.range.granularity === "week" ? "Semana" : "Mes", key: "label", width: 14 },
        { header: "Creadas", key: "created", width: 10 },
        { header: "Completadas", key: "completed", width: 12 },
      ],
      m.series,
    );
    addSheet(
      wb,
      "Tiempo por etapa",
      [
        { header: "Quién", key: "who", width: 22 },
        { header: `${STATUS_LABELS.TODO} (h)`, key: "a", width: 14, fmt: "0.0" },
        { header: `${STATUS_LABELS.IN_PROGRESS} (h)`, key: "b", width: 14, fmt: "0.0" },
        { header: `${STATUS_LABELS.REVIEW} (h)`, key: "c", width: 14, fmt: "0.0" },
      ],
      [
        { who: "Equipo (promedio)", a: hrs(m.teamStages.TODO), b: hrs(m.teamStages.IN_PROGRESS), c: hrs(m.teamStages.REVIEW) },
        ...m.people.map((p) => ({ who: p.name, a: hrs(p.stages.TODO), b: hrs(p.stages.IN_PROGRESS), c: hrs(p.stages.REVIEW) })),
      ],
    );
    addSheet(
      wb,
      "Por prioridad",
      [
        { header: "Prioridad", key: "p", width: 14 },
        { header: "Completadas", key: "n", width: 12 },
        { header: "Ciclo mediana (h)", key: "c", width: 14, fmt: "0.0" },
      ],
      m.byPriority.map((b) => ({ p: PRIORITY_LABELS[b.priority], n: b.completed, c: hrs(b.medianCycleHours) })),
    );
    if (isLeader(actor) && !userId) {
      const cap = await computeCapacity(projectIds);
      addSheet(
        wb,
        "Carga vs capacidad",
        [
          { header: "Persona", key: "name", width: 22 },
          { header: "Capacidad (h/sem)", key: "capacity", width: 13 },
          { header: "Próx. 7 días (h)", key: "weekHours", width: 13, fmt: "0.0" },
          { header: "Carga semana", key: "load", width: 12, fmt: "0%" },
          { header: "Pendiente total (h)", key: "totalHours", width: 14, fmt: "0.0" },
          { header: "Semanas de trabajo", key: "backlogWeeks", width: 13, fmt: "0.0" },
          { header: "Vencido (h)", key: "overdueHours", width: 11, fmt: "0.0" },
          { header: "Sin estimar", key: "unestimated", width: 11 },
        ],
        cap,
      );
    }
    const slug = userId ? who.split(" ")[0].toLowerCase() : "equipo";
    return xlsxResponse(wb, `metricas-${slug}-${stamp()}.xlsx`);
  } catch (err) {
    return handleError(err);
  }
}
