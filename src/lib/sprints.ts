import "server-only";
import { and, asc, count, eq, inArray, isNull } from "drizzle-orm";
import { schema, type DB, type Tx } from "@/db";
import { HttpError, notFound } from "./api";
import { SIZE_POINTS, type Size } from "./constants";

type Conn = DB | Tx;
const { sprints, tasks, activities } = schema;

const DAY = 86_400_000;
const parseDay = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const ymdOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const pts = (size: string | null) => (size && size in SIZE_POINTS ? SIZE_POINTS[size as Size] : 0);

export type SprintReport = {
  closedAt: string;
  plannedEnd: string;
  closedLate: boolean;
  total: number;
  done: number;
  pointsTotal: number;
  pointsDone: number;
  doneTasks: { id: string; title: string; points: number }[];
  movedTasks: { id: string; title: string; status: string; points: number }[];
  movedTo: { kind: "backlog" } | { kind: "sprint"; id: string; name: string };
};

export async function getSprint(conn: Conn, id: string) {
  const s = await conn.select().from(sprints).where(eq(sprints.id, id)).get();
  if (!s) throw notFound("Sprint no encontrado");
  return s;
}

/** Nombre sugerido para el siguiente sprint: «Sprint N». */
export async function nextSprintName(conn: Conn, projectId: string) {
  const [{ n }] = await conn.select({ n: count() }).from(sprints).where(eq(sprints.projectId, projectId));
  return `Sprint ${n + 1}`;
}

export function checkDates(start: string, end: string) {
  if (end < start) throw new HttpError(400, "La fecha de fin debe ser igual o posterior a la de inicio");
  if ((parseDay(end).getTime() - parseDay(start).getTime()) / DAY > 120)
    throw new HttpError(400, "Un sprint no debería durar más de 4 meses");
}

export async function startSprint(conn: Conn, id: string, actorId: string) {
  const s = await getSprint(conn, id);
  if (s.status !== "PLANNED") throw new HttpError(409, s.status === "ACTIVE" ? "El sprint ya está en curso" : "El sprint ya está cerrado");
  const active = await conn
    .select({ name: sprints.name })
    .from(sprints)
    .where(and(eq(sprints.projectId, s.projectId), eq(sprints.status, "ACTIVE")))
    .get();
  if (active) throw new HttpError(409, `Primero cierra «${active.name}»: solo puede haber un sprint en curso por proyecto`);
  await conn.update(sprints).set({ status: "ACTIVE", startedAt: new Date() }).where(eq(sprints.id, id));
  const inSprint = await conn.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.sprintId, id), isNull(tasks.deletedAt)));
  if (inSprint.length)
    await conn
      .insert(activities)
      .values(inSprint.map((t) => ({ taskId: t.id, actorId, type: "UPDATED", message: `inició el sprint «${s.name}»` })));
  return s;
}

/**
 * Cierra el sprint: guarda el resumen y mueve las tareas sin terminar
 * a otro sprint del proyecto, a uno nuevo (misma duración, empieza al día siguiente) o al backlog.
 */
export async function closeSprint(conn: Conn, id: string, actorId: string, moveTo: "backlog" | "new" | string) {
  const s = await getSprint(conn, id);
  if (s.status !== "ACTIVE") throw new HttpError(409, s.status === "PLANNED" ? "El sprint aún no ha empezado" : "El sprint ya está cerrado");

  const rows = await conn
    .select({ id: tasks.id, title: tasks.title, status: tasks.status, size: tasks.size })
    .from(tasks)
    .where(and(eq(tasks.sprintId, id), isNull(tasks.deletedAt)))
    .orderBy(asc(tasks.position));
  const done = rows.filter((t) => t.status === "DONE");
  const open = rows.filter((t) => t.status !== "DONE");

  let target: SprintReport["movedTo"] = { kind: "backlog" };
  if (moveTo === "new") {
    const len = Math.round((parseDay(s.endDate).getTime() - parseDay(s.startDate).getTime()) / DAY);
    const today = new Date();
    const startD = new Date(Math.max(parseDay(s.endDate).getTime() + DAY, new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()));
    const [n] = await conn
      .insert(sprints)
      .values({
        projectId: s.projectId,
        name: await nextSprintName(conn, s.projectId),
        startDate: ymdOf(startD),
        endDate: ymdOf(new Date(startD.getTime() + len * DAY)),
      })
      .returning({ id: sprints.id, name: sprints.name });
    target = { kind: "sprint", id: n.id, name: n.name };
  } else if (moveTo !== "backlog") {
    const t = await getSprint(conn, moveTo);
    if (t.projectId !== s.projectId || t.id === s.id) throw new HttpError(400, "Ese sprint no es de este proyecto");
    if (t.status === "CLOSED") throw new HttpError(400, `«${t.name}» ya está cerrado`);
    target = { kind: "sprint", id: t.id, name: t.name };
  }

  if (open.length) {
    await conn
      .update(tasks)
      .set({ sprintId: target.kind === "sprint" ? target.id : null })
      .where(inArray(tasks.id, open.map((t) => t.id)));
    const msg =
      target.kind === "sprint"
        ? `quedó pendiente al cerrar «${s.name}» y pasó a «${target.name}»`
        : `quedó pendiente al cerrar «${s.name}» y volvió al backlog`;
    await conn.insert(activities).values(open.map((t) => ({ taskId: t.id, actorId, type: "UPDATED", message: msg })));
  }

  const now = new Date();
  const report: SprintReport = {
    closedAt: now.toISOString(),
    plannedEnd: s.endDate,
    closedLate: ymdOf(now) > s.endDate,
    total: rows.length,
    done: done.length,
    pointsTotal: rows.reduce((a, t) => a + pts(t.size), 0),
    pointsDone: done.reduce((a, t) => a + pts(t.size), 0),
    doneTasks: done.map((t) => ({ id: t.id, title: t.title, points: pts(t.size) })),
    movedTasks: open.map((t) => ({ id: t.id, title: t.title, status: t.status, points: pts(t.size) })),
    movedTo: target,
  };
  await conn.update(sprints).set({ status: "CLOSED", closedAt: now, report: JSON.stringify(report) }).where(eq(sprints.id, id));
  return { sprint: s, report };
}

/** Avance por sprint: tareas y puntos (totales / hechos). */
export async function sprintStats(conn: Conn, sprintIds: string[]) {
  const out = new Map<string, { total: number; done: number; points: number; pointsDone: number }>();
  if (!sprintIds.length) return out;
  const rows = await conn
    .select({ sprintId: tasks.sprintId, status: tasks.status, size: tasks.size })
    .from(tasks)
    .where(and(inArray(tasks.sprintId, sprintIds), isNull(tasks.deletedAt)));
  for (const r of rows) {
    const a = out.get(r.sprintId!) ?? { total: 0, done: 0, points: 0, pointsDone: 0 };
    a.total++;
    a.points += pts(r.size);
    if (r.status === "DONE") {
      a.done++;
      a.pointsDone += pts(r.size);
    }
    out.set(r.sprintId!, a);
  }
  return out;
}
