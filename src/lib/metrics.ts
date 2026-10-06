import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { PRIORITIES, SIZE_POINTS, STATUS_LABELS, type Priority, type Size, type Status } from "./constants";

const { tasks, activities, users } = schema;

// ─── Backfill: completa datos de tiempo para tareas creadas antes de las métricas ─────────

const LABEL_TO_STATUS = Object.fromEntries(Object.entries(STATUS_LABELS).map(([k, v]) => [v, k])) as Record<
  string,
  Status
>;

/** Idempotente y barato: solo toca filas con campos nulos. */
export async function backfillMetrics() {
  // 1) MOVED sin estados estructurados → se deducen del mensaje "movió de X a Y"
  const moved = await db
    .select({ id: activities.id, message: activities.message })
    .from(activities)
    .where(and(eq(activities.type, "MOVED"), isNull(activities.toStatus)));
  for (const a of moved) {
    const m = a.message.match(/^movió de (.+) a (.+)$/);
    const from = m && LABEL_TO_STATUS[m[1]];
    const to = m && LABEL_TO_STATUS[m[2]];
    if (from && to) await db.update(activities).set({ fromStatus: from, toStatus: to }).where(eq(activities.id, a.id));
  }

  // 2) CREATED sin estado inicial → el "desde" del primer movimiento, o el estado actual
  const created = await db
    .select({ id: activities.id, taskId: activities.taskId, status: tasks.status })
    .from(activities)
    .innerJoin(tasks, eq(tasks.id, activities.taskId))
    .where(and(eq(activities.type, "CREATED"), isNull(activities.toStatus)));
  for (const a of created) {
    const first = await db
      .select({ fromStatus: activities.fromStatus })
      .from(activities)
      .where(and(eq(activities.taskId, a.taskId), eq(activities.type, "MOVED")))
      .orderBy(asc(activities.createdAt), asc(sql`rowid`))
      .get();
    await db
      .update(activities)
      .set({ toStatus: first?.fromStatus ?? a.status })
      .where(eq(activities.id, a.id));
  }

  // 3) Tareas hechas sin completedAt / iniciadas sin startedAt
  const pending = await db
    .select({
      id: tasks.id,
      status: tasks.status,
      createdAt: tasks.createdAt,
      updatedAt: tasks.updatedAt,
      startedAt: tasks.startedAt,
      completedAt: tasks.completedAt,
    })
    .from(tasks)
    .where(
      sql`(${tasks.status} = 'DONE' and ${tasks.completedAt} is null) or (${tasks.status} <> 'TODO' and ${tasks.startedAt} is null)`,
    );
  for (const t of pending) {
    const moves = await db
      .select({ toStatus: activities.toStatus, createdAt: activities.createdAt })
      .from(activities)
      .where(and(eq(activities.taskId, t.id), eq(activities.type, "MOVED")))
      .orderBy(asc(activities.createdAt), asc(sql`rowid`));
    const patch: { startedAt?: Date; completedAt?: Date } = {};
    if (t.status === "DONE" && !t.completedAt) {
      const lastDone = [...moves].reverse().find((m) => m.toStatus === "DONE");
      patch.completedAt = lastDone?.createdAt ?? t.updatedAt;
    }
    if (t.status !== "TODO" && !t.startedAt) {
      const firstStart = moves.find((m) => m.toStatus && m.toStatus !== "TODO");
      patch.startedAt = firstStart?.createdAt ?? t.createdAt;
    }
    if (Object.keys(patch).length) await db.update(tasks).set(patch).where(eq(tasks.id, t.id));
  }
}

// ─── Cálculo ─────────────────────────────────────────────────────────────────

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type Granularity = "day" | "week" | "month";

export type Metrics = {
  range: { from: string; to: string; days: number | null; granularity: Granularity };
  kpis: {
    completed: number;
    completedPrev: number | null;
    created: number;
    medianCycleHours: number | null;
    medianCyclePrevHours: number | null;
    onTimeRate: number | null;
    onTimeCount: number;
    withDueCount: number;
    open: number;
    overdueOpen: number;
    unassignedOpen: number;
    inReview: number;
    /** puntos (tamaño) de las tareas completadas */
    points: number;
    pointsPrev: number | null;
    sizedCount: number;
    /** revisiones del líder en el periodo */
    approved: number;
    rejected: number;
    rejectionRate: number | null;
    /** horas registradas con el cronómetro en el periodo */
    loggedHours: number;
    /** de las tareas completadas con estimación: horas estimadas vs reales */
    estimateDone: number;
    loggedDone: number;
  };
  series: { key: string; label: string; created: number; completed: number }[];
  people: {
    id: string;
    name: string;
    color: string;
    avatarUpdatedAt: string | null;
    completed: number;
    onTimeRate: number | null;
    withDue: number;
    medianCycleHours: number | null;
    open: number;
    overdue: number;
    inProgress: number;
    stages: Record<"TODO" | "IN_PROGRESS" | "REVIEW", number | null>;
    /** puntos repartidos: una tarea de 3 pts entre 3 personas = 1 pt c/u */
    points: number;
    approved: number;
    rejected: number;
    rejectionRate: number | null;
    loggedHours: number;
  }[];
  teamStages: Record<"TODO" | "IN_PROGRESS" | "REVIEW", number | null>;
  cycleBuckets: { label: string; count: number }[];
  byPriority: { priority: Priority; completed: number; medianCycleHours: number | null }[];
  insights: { tone: "good" | "warning" | "neutral"; text: string }[];
};

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Fecha local "YYYY-MM-DD" (zona horaria del servidor). */
function localDay(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function startOfBucket(d: Date, g: Granularity) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (g === "week") x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); // lunes
  if (g === "month") x.setDate(1);
  return x;
}
function nextBucket(d: Date, g: Granularity) {
  const x = new Date(d);
  if (g === "day") x.setDate(x.getDate() + 1);
  else if (g === "week") x.setDate(x.getDate() + 7);
  else x.setMonth(x.getMonth() + 1);
  return x;
}
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
function bucketLabel(d: Date, g: Granularity) {
  if (g === "month") return `${MONTHS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function fmtHours(h: number | null) {
  if (h === null) return "—";
  if (h < 1) return "menos de 1 h";
  if (h < 24) return `${Math.round(h)} h`;
  const d = h / 24;
  return `${d < 10 ? d.toFixed(1).replace(".", ",") : Math.round(d)} días`;
}

const STAGES = ["TODO", "IN_PROGRESS", "REVIEW"] as const;

export async function computeMetrics(opts: {
  days: number | null;
  userId: string | null;
  now?: Date;
  /** vista personal del miembro: textos en segunda persona */
  personal?: boolean;
  /** proyectos a incluir (null = todos) */
  projectIds?: string[] | null;
}): Promise<Metrics> {
  const now = opts.now ?? new Date();
  await backfillMetrics();

  const [allTasks, team, movesAll, memberRows, entriesAll, estimates] = await Promise.all([
    db
      .select({
        id: tasks.id,
        status: tasks.status,
        priority: tasks.priority,
        size: tasks.size,
        dueDate: tasks.dueDate,
        assigneeId: tasks.assigneeId,
        createdAt: tasks.createdAt,
        startedAt: tasks.startedAt,
        completedAt: tasks.completedAt,
      })
      .from(tasks)
      .where(
        and(
          isNull(tasks.deletedAt),
          opts.projectIds ? inArray(tasks.projectId, opts.projectIds.length ? opts.projectIds : ["-"]) : undefined,
        ),
      ),
    db.select({ id: users.id, name: users.name, color: users.color, avatarUpdatedAt: users.avatarUpdatedAt }).from(users).orderBy(asc(users.name)),
    db
      .select({
        taskId: activities.taskId,
        type: activities.type,
        fromStatus: activities.fromStatus,
        toStatus: activities.toStatus,
        createdAt: activities.createdAt,
      })
      .from(activities)
      .where(inArray(activities.type, ["CREATED", "MOVED", "REJECTED"]))
      .orderBy(asc(activities.createdAt), asc(sql`rowid`)),
    db.select().from(schema.taskAssignees),
    db
      .select({
        taskId: schema.timeEntries.taskId,
        userId: schema.timeEntries.userId,
        startedAt: schema.timeEntries.startedAt,
        endedAt: schema.timeEntries.endedAt,
      })
      .from(schema.timeEntries),
    db
      .select({ taskId: schema.subtasks.taskId, h: sql<number>`sum(${schema.subtasks.estimateHours})` })
      .from(schema.subtasks)
      .groupBy(schema.subtasks.taskId),
  ]);

  // las tareas en la papelera no cuentan
  const liveIds = new Set(allTasks.map((t) => t.id));
  const moves = movesAll.filter((m) => liveIds.has(m.taskId));
  const entries = entriesAll.filter((e) => liveIds.has(e.taskId));

  // Responsables por tarea (varias personas posibles); si no hay filas, el campo antiguo
  const membersOf = new Map<string, string[]>();
  for (const r of memberRows) membersOf.set(r.taskId, [...(membersOf.get(r.taskId) ?? []), r.userId]);
  for (const t of allTasks) if (!membersOf.has(t.id) && t.assigneeId) membersOf.set(t.id, [t.assigneeId]);
  const isMember = (taskId: string, userId: string) => membersOf.get(taskId)?.includes(userId) ?? false;
  const estimateOf = new Map(estimates.map((e) => [e.taskId, e.h == null ? null : Number(e.h)]));
  const entryHours = (e: (typeof entries)[number], a: Date, b: Date) => {
    const s = Math.max(e.startedAt.getTime(), a.getTime());
    const f = Math.min((e.endedAt ?? now).getTime(), b.getTime());
    return f > s ? (f - s) / HOUR : 0;
  };

  const scoped = opts.userId ? allTasks.filter((t) => isMember(t.id, opts.userId!)) : allTasks;
  const sizePts = (t: (typeof allTasks)[number]) => (t.size && t.size in SIZE_POINTS ? SIZE_POINTS[t.size as Size] : 0);
  /** con `share`, cada tarea aporta su parte proporcional (puntos ÷ nº de responsables) */
  const pointsOf = (list: typeof allTasks, share = false) =>
    Math.round(list.reduce((a, t) => a + sizePts(t) / (share ? Math.max(1, membersOf.get(t.id)?.length ?? 1) : 1), 0) * 10) / 10;
  /** Revisiones del líder: aprobaciones (En revisión → Hecho) y rechazos, atribuidas al responsable actual */
  const reviewsIn = (userId: string | null, a: Date, b: Date) => {
    let approved = 0;
    let rejected = 0;
    for (const m of moves) {
      if (m.createdAt < a || m.createdAt > b) continue;
      if (userId && !isMember(m.taskId, userId)) continue;
      if (m.type === "REJECTED") rejected++;
      else if (m.type === "MOVED" && m.fromStatus === "REVIEW" && m.toStatus === "DONE") approved++;
    }
    return { approved, rejected, rejectionRate: approved + rejected ? rejected / (approved + rejected) : null };
  };

  // Rango
  const earliest = allTasks.reduce((m, t) => Math.min(m, t.createdAt.getTime()), now.getTime());
  const from = opts.days ? new Date(now.getTime() - opts.days * DAY) : new Date(earliest);
  const spanDays = Math.max(1, (now.getTime() - from.getTime()) / DAY);
  const prevFrom = opts.days ? new Date(from.getTime() - opts.days * DAY) : null;
  const granularity: Granularity = spanDays <= 14 ? "day" : spanDays <= 120 ? "week" : "month";
  const inRange = (d: Date | null, a: Date, b: Date) => !!d && d >= a && d <= b;

  // Transiciones por tarea → horas en cada etapa (hasta completarse)
  const timeline = new Map<string, { at: number; to: string }[]>();
  for (const m of moves) {
    if (!m.toStatus) continue;
    const arr = timeline.get(m.taskId) ?? [];
    arr.push({ at: m.createdAt.getTime(), to: m.toStatus });
    timeline.set(m.taskId, arr);
  }
  function stageHours(t: (typeof allTasks)[number]) {
    const out: Record<string, number> = { TODO: 0, IN_PROGRESS: 0, REVIEW: 0 };
    const end = (t.completedAt ?? now).getTime();
    const tl = timeline.get(t.id) ?? [{ at: t.createdAt.getTime(), to: "TODO" }];
    for (let i = 0; i < tl.length; i++) {
      const start = tl[i].at;
      const stop = Math.min(i + 1 < tl.length ? tl[i + 1].at : end, end);
      if (stop > start && tl[i].to in out) out[tl[i].to] += (stop - start) / HOUR;
    }
    return out;
  }
  const cycleHours = (t: (typeof allTasks)[number]) =>
    t.completedAt ? (t.completedAt.getTime() - (t.startedAt ?? t.createdAt).getTime()) / HOUR : null;
  const onTime = (t: (typeof allTasks)[number]) =>
    t.dueDate && t.completedAt ? localDay(t.completedAt) <= t.dueDate : null;

  const doneIn = (list: typeof allTasks, a: Date, b: Date) => list.filter((t) => inRange(t.completedAt, a, b));
  const completed = doneIn(scoped, from, now);
  const completedPrev = prevFrom ? doneIn(scoped, prevFrom, from) : null;
  const today = localDay(now);
  const open = scoped.filter((t) => t.status !== "DONE");
  const withDue = completed.filter((t) => t.dueDate);
  const onTimeCount = withDue.filter((t) => onTime(t)).length;

  function hoursOf(userId: string | null) {
    const mineEntries = userId ? entries.filter((e) => e.userId === userId) : entries;
    const loggedHours = mineEntries.reduce((a, e) => a + entryHours(e, from, now), 0);
    // comparación estimado vs real, solo en tareas completadas que tienen estimación
    let estimateDone = 0;
    let loggedDone = 0;
    for (const t of completed) {
      const est = estimateOf.get(t.id);
      if (!est) continue;
      estimateDone += est;
      loggedDone += entries.filter((e) => e.taskId === t.id).reduce((a, e) => a + entryHours(e, new Date(0), now), 0);
    }
    const r = (x: number) => Math.round(x * 10) / 10;
    return { loggedHours: r(loggedHours), estimateDone: r(estimateDone), loggedDone: r(loggedDone) };
  }

  const cycles = completed.map(cycleHours).filter((x): x is number => x !== null);
  const kpis: Metrics["kpis"] = {
    completed: completed.length,
    completedPrev: completedPrev ? completedPrev.length : null,
    created: scoped.filter((t) => inRange(t.createdAt, from, now)).length,
    medianCycleHours: median(cycles),
    medianCyclePrevHours: completedPrev
      ? median(completedPrev.map(cycleHours).filter((x): x is number => x !== null))
      : null,
    onTimeRate: withDue.length ? onTimeCount / withDue.length : null,
    onTimeCount,
    withDueCount: withDue.length,
    open: open.length,
    overdueOpen: open.filter((t) => t.dueDate && t.dueDate < today).length,
    unassignedOpen: opts.userId ? 0 : open.filter((t) => !membersOf.get(t.id)?.length).length,
    inReview: open.filter((t) => t.status === "REVIEW").length,
    points: pointsOf(completed, !!opts.userId),
    pointsPrev: completedPrev ? pointsOf(completedPrev, !!opts.userId) : null,
    sizedCount: completed.filter((t) => t.size).length,
    ...reviewsIn(opts.userId, from, now),
    ...hoursOf(opts.userId),
  };

  // Serie temporal
  const series: Metrics["series"] = [];
  for (let b = startOfBucket(from, granularity); b <= now; b = nextBucket(b, granularity)) {
    const e = nextBucket(b, granularity);
    series.push({
      key: b.toISOString(),
      label: bucketLabel(b, granularity),
      created: scoped.filter((t) => t.createdAt >= b && t.createdAt < e && t.createdAt >= from).length,
      completed: scoped.filter((t) => t.completedAt && t.completedAt >= b && t.completedAt < e && t.completedAt >= from)
        .length,
    });
  }

  // Etapas (promedio de horas por etapa entre las completadas del periodo)
  const stagesOf = (list: typeof allTasks) => {
    const per = list.map(stageHours);
    return Object.fromEntries(STAGES.map((s) => [s, avg(per.map((p) => p[s]))])) as Metrics["teamStages"];
  };

  // Por persona
  let teamShown = team;
  if (opts.projectIds) {
    const ids = new Set(
      opts.projectIds.length
        ? (await db.select({ u: schema.projectMembers.userId }).from(schema.projectMembers).where(inArray(schema.projectMembers.projectId, opts.projectIds))).map((r) => r.u)
        : [],
    );
    teamShown = team.filter((u) => ids.has(u.id));
  }
  const peopleList = opts.userId ? team.filter((u) => u.id === opts.userId) : teamShown;
  const people: Metrics["people"] = peopleList.map((u) => {
    const mine = allTasks.filter((t) => isMember(t.id, u.id));
    const done = doneIn(mine, from, now);
    const due = done.filter((t) => t.dueDate);
    const openMine = mine.filter((t) => t.status !== "DONE");
    return {
      ...u,
      avatarUpdatedAt: u.avatarUpdatedAt?.toISOString() ?? null,
      completed: done.length,
      withDue: due.length,
      onTimeRate: due.length ? due.filter((t) => onTime(t)).length / due.length : null,
      medianCycleHours: median(done.map(cycleHours).filter((x): x is number => x !== null)),
      open: openMine.length,
      overdue: openMine.filter((t) => t.dueDate && t.dueDate < today).length,
      inProgress: openMine.filter((t) => t.status === "IN_PROGRESS").length,
      stages: stagesOf(done),
      points: pointsOf(done, true),
      ...reviewsIn(u.id, from, now),
      loggedHours: Math.round(entries.filter((e) => e.userId === u.id).reduce((a, e) => a + entryHours(e, from, now), 0) * 10) / 10,
    };
  });

  // Distribución del tiempo de ciclo
  const bounds: [string, number][] = [
    ["< 1 día", 24],
    ["1–3 días", 72],
    ["3–7 días", 168],
    ["1–2 sem.", 336],
    ["> 2 sem.", Infinity],
  ];
  const cycleBuckets = bounds.map(([label, max], i) => ({
    label,
    count: cycles.filter((c) => c < max && (i === 0 || c >= bounds[i - 1][1])).length,
  }));

  const byPriority = PRIORITIES.map((p) => {
    const list = completed.filter((t) => t.priority === p);
    return {
      priority: p,
      completed: list.length,
      medianCycleHours: median(list.map(cycleHours).filter((x): x is number => x !== null)),
    };
  });

  const teamStages = stagesOf(completed);

  // ─── Descripciones automáticas ───
  const insights: Metrics["insights"] = [];
  const periodTxt = opts.days ? `los últimos ${opts.days} días` : "todo el historial";
  const who = opts.userId ? peopleList[0]?.name.split(" ")[0] ?? "Esta persona" : "El equipo";
  const you = !!opts.personal;

  if (kpis.completed === 0) {
    insights.push({
      tone: "neutral",
      text: you ? `No has completado tareas en ${periodTxt}.` : `${who} no ha completado tareas en ${periodTxt}.`,
    });
  } else {
    let t = `${you ? "Completaste" : `${who} completó`} ${kpis.completed} ${kpis.completed === 1 ? "tarea" : "tareas"} en ${periodTxt}`;
    if (kpis.points) t += ` (${kpis.points} puntos)`;
    if (kpis.completedPrev !== null) {
      const diff = kpis.completed - kpis.completedPrev;
      t +=
        diff === 0
          ? ", igual que en el periodo anterior."
          : `, ${Math.abs(diff)} ${diff > 0 ? "más" : "menos"} que en el periodo anterior (${kpis.completedPrev}).`;
      insights.push({ tone: diff >= 0 ? "good" : "warning", text: t });
    } else insights.push({ tone: "neutral", text: t + "." });
  }

  if (kpis.medianCycleHours !== null) {
    let t =
      kpis.medianCycleHours < 1
        ? "La mitad de las tareas se termina en menos de 1 hora desde que se empieza"
        : `La mitad de las tareas se termina en ${fmtHours(kpis.medianCycleHours)} o menos desde que se empieza`;
    if (kpis.medianCyclePrevHours !== null) {
      const faster = kpis.medianCycleHours < kpis.medianCyclePrevHours;
      t += faster
        ? ` — más rápido que antes (${fmtHours(kpis.medianCyclePrevHours)}).`
        : kpis.medianCycleHours > kpis.medianCyclePrevHours
          ? ` — más lento que antes (${fmtHours(kpis.medianCyclePrevHours)}).`
          : ".";
      insights.push({ tone: faster ? "good" : "neutral", text: t });
    } else insights.push({ tone: "neutral", text: t + "." });
  }

  if (kpis.onTimeRate !== null) {
    const pct = Math.round(kpis.onTimeRate * 100);
    insights.push({
      tone: pct >= 80 ? "good" : pct >= 50 ? "neutral" : "warning",
      text: `${pct}% de las tareas con fecha límite se entregaron a tiempo (${kpis.onTimeCount} de ${kpis.withDueCount}).`,
    });
  }

  const stageEntries = STAGES.map((s) => [s, teamStages[s]] as const).filter(([, v]) => v !== null && v > 0);
  if (stageEntries.length) {
    const [slowest, hours] = stageEntries.reduce((a, b) => ((b[1] ?? 0) > (a[1] ?? 0) ? b : a));
    const total = stageEntries.reduce((a, [, v]) => a + (v ?? 0), 0);
    if (total > 0 && (hours ?? 0) / total >= 0.4) {
      insights.push({
        tone: slowest === "REVIEW" ? "warning" : "neutral",
        text:
          slowest === "REVIEW"
            ? `Las tareas pasan en promedio ${fmtHours(hours)} esperando revisión: es la etapa más lenta. Revisar más seguido acortaría las entregas.`
            : slowest === "TODO"
              ? `Las tareas esperan en promedio ${fmtHours(hours)} antes de empezarse: es la etapa más larga.`
              : `La mayor parte del tiempo (${fmtHours(hours)} en promedio) se va en ejecución.`,
      });
    }
  }

  if (kpis.estimateDone > 0 && kpis.loggedDone > 0) {
    const diff = (kpis.loggedDone - kpis.estimateDone) / kpis.estimateDone;
    const pct = Math.round(Math.abs(diff) * 100);
    insights.push({
      tone: diff > 0.25 ? "warning" : diff < -0.1 ? "good" : "neutral",
      text:
        pct <= 10
          ? `Las estimaciones son precisas: ${fmtHours(kpis.loggedDone)} reales frente a ${fmtHours(kpis.estimateDone)} estimadas.`
          : `Las tareas completadas llevaron ${fmtHours(kpis.loggedDone)} reales frente a ${fmtHours(kpis.estimateDone)} estimadas (${pct}% ${diff > 0 ? "más" : "menos"}).`,
    });
  }

  const reviewed = kpis.approved + kpis.rejected;
  if (reviewed >= 3 && kpis.rejectionRate !== null) {
    const pct = Math.round(kpis.rejectionRate * 100);
    insights.push({
      tone: pct >= 30 ? "warning" : pct <= 10 ? "good" : "neutral",
      text:
        pct >= 30
          ? `${pct}% de las revisiones terminaron en rechazo (${kpis.rejected} de ${reviewed}). Conviene aclarar mejor los criterios de cada tarea.`
          : `Tasa de rechazo: ${pct}% (${kpis.rejected} de ${reviewed} revisiones).`,
    });
  }

  if (!opts.userId) {
    const ranked = people.filter((p) => p.completed > 0).sort((a, b) => b.completed - a.completed);
    if (ranked.length >= 2) {
      insights.push({
        tone: "neutral",
        text: `Más tareas completadas: ${ranked[0].name} (${ranked[0].completed}).`,
      });
    }
    const loaded = [...people].sort((a, b) => b.open - a.open);
    if (loaded.length >= 2 && loaded[0].open >= 3 && loaded[0].open >= 2 * Math.max(1, loaded[loaded.length - 1].open)) {
      insights.push({
        tone: "warning",
        text: `La carga está desbalanceada: ${loaded[0].name} tiene ${loaded[0].open} tareas abiertas y ${loaded[loaded.length - 1].name} ${loaded[loaded.length - 1].open}.`,
      });
    }
    if (kpis.unassignedOpen > 0) {
      insights.push({
        tone: "warning",
        text: `${kpis.unassignedOpen} ${kpis.unassignedOpen === 1 ? "tarea abierta no tiene" : "tareas abiertas no tienen"} responsable.`,
      });
    }
  }
  if (kpis.overdueOpen > 0) {
    insights.push({
      tone: "warning",
      text: `${kpis.overdueOpen} ${kpis.overdueOpen === 1 ? "tarea abierta está vencida" : "tareas abiertas están vencidas"}.`,
    });
  }

  return {
    range: { from: from.toISOString(), to: now.toISOString(), days: opts.days, granularity },
    kpis,
    series,
    people,
    teamStages,
    cycleBuckets,
    byPriority,
    insights,
  };
}

