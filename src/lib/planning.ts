import "server-only";
import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { HttpError } from "./api";
import { SIZE_POINTS, type Size } from "./constants";

const DAY = 86_400_000;
const T = schema.tasks;
const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseDay = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const fmtDay = (d: Date) => d.toLocaleDateString("es-CO", { day: "numeric", month: "short" });

// ─── Burndown (por etiqueta, sprint o proyecto) ─────────────────────────────

export type BurnUnit = "points" | "tasks" | "hours";
export type BurnScope = { kind: "tag" | "sprint" | "project"; id: string };

/** `visible`: proyectos que puede ver quien consulta (null = todos). */
export async function computeBurndown(sc: BurnScope, unit: BurnUnit, visible: string[] | null = null, now = new Date()) {
  const inVisible = visible ? inArray(T.projectId, visible.length ? visible : ["-"]) : undefined;
  const cols = { id: T.id, title: T.title, size: T.size, createdAt: T.createdAt, completedAt: T.completedAt, status: T.status };
  let info: { id: string; name: string; color: string; targetDate: string | null; startDate: string | null };
  let rows: { id: string; title: string; size: string | null; createdAt: Date; completedAt: Date | null; status: string }[];
  if (sc.kind === "tag") {
    const tag = await db.query.tags.findFirst({ where: eq(schema.tags.id, sc.id) });
    if (!tag) throw new HttpError(404, "Etiqueta no encontrada");
    info = { id: tag.id, name: tag.name, color: tag.color, targetDate: tag.targetDate, startDate: null };
    rows = await db
      .select(cols)
      .from(T)
      .innerJoin(schema.taskTags, eq(schema.taskTags.taskId, T.id))
      .where(and(eq(schema.taskTags.tagId, sc.id), isNull(T.deletedAt), inVisible));
  } else if (sc.kind === "sprint") {
    const sp = await db.query.sprints.findFirst({ where: eq(schema.sprints.id, sc.id), with: { project: { columns: { color: true } } } });
    if (!sp || (visible && !visible.includes(sp.projectId))) throw new HttpError(404, "Sprint no encontrado");
    info = { id: sp.id, name: sp.name, color: sp.project.color, targetDate: sp.endDate, startDate: sp.startDate };
    rows = await db.select(cols).from(T).where(and(eq(T.sprintId, sc.id), isNull(T.deletedAt)));
  } else {
    if (visible && !visible.includes(sc.id)) throw new HttpError(404, "Proyecto no encontrado");
    const pr = await db.query.projects.findFirst({ where: eq(schema.projects.id, sc.id) });
    if (!pr) throw new HttpError(404, "Proyecto no encontrado");
    info = { id: pr.id, name: pr.name, color: pr.color, targetDate: pr.targetDate, startDate: null };
    rows = await db.select(cols).from(T).where(and(eq(T.projectId, sc.id), isNull(T.deletedAt)));
  }

  const hours = new Map<string, number>();
  if (unit === "hours" && rows.length) {
    const h = await db
      .select({ taskId: schema.subtasks.taskId, h: sql<number>`coalesce(sum(${schema.subtasks.estimateHours}), 0)` })
      .from(schema.subtasks)
      .where(inArray(schema.subtasks.taskId, rows.map((r) => r.id)))
      .groupBy(schema.subtasks.taskId);
    for (const x of h) hours.set(x.taskId, Number(x.h));
  }
  // tareas sin tamaño cuentan 1 punto para no desaparecer del gráfico
  const value = (t: (typeof rows)[number]) =>
    unit === "tasks" ? 1 : unit === "hours" ? (hours.get(t.id) ?? 0) : t.size && t.size in SIZE_POINTS ? SIZE_POINTS[t.size as Size] : 1;

  const today = parseDay(ymd(now));
  const empty = { scope: { kind: sc.kind, id: info.id, name: info.name, color: info.color, targetDate: info.targetDate }, unit, series: [], total: 0, done: 0, remaining: 0, forecast: null, todayIndex: -1, unestimated: 0, ideal: false };
  if (!rows.length) return empty;

  const start = info.startDate
    ? parseDay(info.startDate)
    : parseDay(ymd(new Date(Math.min(...rows.map((r) => r.createdAt.getTime())))));
  const target = info.targetDate ? parseDay(info.targetDate) : null;
  const end = new Date(Math.max(today.getTime(), target?.getTime() ?? 0));
  const spanDays = Math.round((end.getTime() - start.getTime()) / DAY);
  const stepDays = spanDays > 180 ? 7 : spanDays > 90 ? 3 : 1;

  const points: Date[] = [];
  for (let d = new Date(start); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + stepDays)) points.push(d);
  if (points[points.length - 1].getTime() !== end.getTime()) points.push(end);

  const at = (d: Date) => {
    const eod = d.getTime() + DAY - 1;
    let scope = 0;
    let done = 0;
    for (const t of rows) {
      if (t.createdAt.getTime() > eod) continue;
      const v = value(t);
      scope += v;
      if (t.status === "DONE" && t.completedAt && t.completedAt.getTime() <= eod) done += v;
    }
    return { scope, done };
  };

  const scopeAtStart = at(start).scope;
  const totalNow = at(today);
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const series = points.map((d) => {
    const future = d > today;
    const { scope, done } = at(d);
    let ideal: number | null = null;
    if (target) {
      const p = (d.getTime() - start.getTime()) / Math.max(DAY, target.getTime() - start.getTime());
      ideal = d > target ? null : r1(Math.max(0, totalNow.scope * (1 - p)));
    }
    return { date: ymd(d), label: fmtDay(d), remaining: future ? null : r1(scope - done), scope: future ? null : r1(scope), ideal };
  });

  // pronóstico: ritmo de las últimas 2 semanas (o desde el inicio si es más corto)
  const windowStart = new Date(Math.max(start.getTime(), today.getTime() - 14 * DAY));
  const days = Math.max(1, (today.getTime() - windowStart.getTime()) / DAY);
  const rate = (totalNow.done - at(windowStart).done) / days;
  const remaining = totalNow.scope - totalNow.done;
  let forecast: { date: string; label: string; onTrack: boolean | null } | null = null;
  if (remaining <= 0) forecast = { date: ymd(today), label: "completado", onTrack: true };
  else if (rate > 0) {
    const f = new Date(today.getTime() + Math.ceil(remaining / rate) * DAY);
    forecast = { date: ymd(f), label: fmtDay(f), onTrack: target ? f <= target : null };
  }

  return {
    ...empty,
    series,
    total: r1(totalNow.scope),
    done: r1(totalNow.done),
    remaining: r1(remaining),
    scopeAtStart: r1(scopeAtStart),
    ratePerWeek: r1(rate * 7),
    forecast,
    ideal: !!target,
    todayIndex: series.findIndex((p) => p.date === ymd(today)),
    unestimated: unit === "hours" ? rows.filter((t) => !hours.get(t.id)).length : unit === "points" ? rows.filter((t) => !t.size).length : 0,
  };
}

// ─── Carga vs. capacidad ────────────────────────────────────────────────────

export const DEFAULT_WEEKLY_HOURS = 40;

export async function computeCapacity(visible: string[] | null = null, now = new Date()) {
  const inVisible = visible ? inArray(T.projectId, visible.length ? visible : ["-"]) : undefined;
  const S = schema.subtasks;
  const today = ymd(now);
  const in7 = ymd(new Date(now.getTime() + 7 * DAY));

  const [people, subs, members, logged, noSubs] = await Promise.all([
    db
      .select({ id: schema.users.id, name: schema.users.name, color: schema.users.color, role: schema.users.role, avatarUpdatedAt: schema.users.avatarUpdatedAt, weeklyHours: schema.users.weeklyHours })
      .from(schema.users)
      .where(isNull(schema.users.disabledAt))
      .orderBy(schema.users.name),
    db
      .select({ id: S.id, taskId: S.taskId, assigneeId: S.assigneeId, estimate: S.estimateHours, due: S.dueDate, taskDue: T.dueDate })
      .from(S)
      .innerJoin(T, eq(T.id, S.taskId))
      .where(and(eq(S.done, false), ne(T.status, "DONE"), isNull(T.deletedAt), inVisible)),
    db
      .select({ taskId: schema.taskAssignees.taskId, userId: schema.taskAssignees.userId })
      .from(schema.taskAssignees)
      .innerJoin(T, eq(T.id, schema.taskAssignees.taskId))
      .where(and(ne(T.status, "DONE"), isNull(T.deletedAt), inVisible)),
    db
      .select({
        subtaskId: schema.timeEntries.subtaskId,
        ms: sql<number>`sum(coalesce(${schema.timeEntries.endedAt}, ${now.getTime()}) - ${schema.timeEntries.startedAt})`,
      })
      .from(schema.timeEntries)
      .groupBy(schema.timeEntries.subtaskId),
    // tareas abiertas sin subtareas (no tienen estimación posible)
    db
      .select({ taskId: schema.taskAssignees.taskId, userId: schema.taskAssignees.userId })
      .from(schema.taskAssignees)
      .innerJoin(T, eq(T.id, schema.taskAssignees.taskId))
      .where(and(ne(T.status, "DONE"), isNull(T.deletedAt), inVisible, sql`not exists (select 1 from subtasks s where s.task_id = ${T.id})`)),
  ]);

  const membersOf = new Map<string, string[]>();
  for (const m of members) membersOf.set(m.taskId, [...(membersOf.get(m.taskId) ?? []), m.userId]);
  const loggedOf = new Map(logged.filter((l) => l.subtaskId).map((l) => [l.subtaskId!, Number(l.ms) / 3_600_000]));

  type Acc = { total: number; week: number; overdue: number; unestimated: number };
  const acc = new Map<string, Acc>(people.map((p) => [p.id, { total: 0, week: 0, overdue: 0, unestimated: 0 }]));

  for (const s of subs) {
    const owners = s.assigneeId ? [s.assigneeId] : (membersOf.get(s.taskId) ?? []);
    if (!owners.length) continue;
    const share = 1 / owners.length;
    const due = s.due ?? s.taskDue;
    for (const o of owners) {
      const a = acc.get(o);
      if (!a) continue;
      if (s.estimate == null) {
        a.unestimated += 1;
        continue;
      }
      const left = Math.max(0, s.estimate - (loggedOf.get(s.id) ?? 0)) * share;
      a.total += left;
      if (due && due <= in7) a.week += left;
      if (due && due < today) a.overdue += left;
    }
  }
  for (const n of noSubs) {
    const a = acc.get(n.userId);
    if (a) a.unestimated += 1;
  }

  const r1 = (n: number) => Math.round(n * 10) / 10;
  // un líder solo ve a las personas de sus proyectos
  let shown = people;
  if (visible) {
    const ids = new Set(
      visible.length
        ? (await db.select({ u: schema.projectMembers.userId }).from(schema.projectMembers).where(inArray(schema.projectMembers.projectId, visible))).map((r) => r.u)
        : [],
    );
    shown = people.filter((p) => ids.has(p.id));
  }
  return shown.map((p) => {
    const a = acc.get(p.id)!;
    const capacity = p.weeklyHours ?? DEFAULT_WEEKLY_HOURS;
    return {
      id: p.id,
      name: p.name,
      color: p.color,
      role: p.role,
      avatarUpdatedAt: p.avatarUpdatedAt?.toISOString() ?? null,
      capacity,
      customCapacity: p.weeklyHours != null,
      weekHours: r1(a.week),
      totalHours: r1(a.total),
      overdueHours: r1(a.overdue),
      unestimated: a.unestimated,
      /** carga de los próximos 7 días / capacidad semanal */
      load: capacity > 0 ? a.week / capacity : null,
      /** semanas de trabajo pendiente con su capacidad */
      backlogWeeks: capacity > 0 ? r1(a.total / capacity) : null,
    };
  });
}
