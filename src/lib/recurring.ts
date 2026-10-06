import "server-only";
import { and, eq, lte } from "drizzle-orm";
import { db, schema, type DB, type Tx } from "@/db";
import { createTask, type NewTaskInput } from "./tasks";
import { logError } from "./errors";
import { tasksChanged } from "./live";

type Conn = DB | Tx;
const { recurringRules } = schema;

export type Repeat = {
  frequency: "DAILY" | "WEEKLY" | "MONTHLY";
  weekday?: number | null;
  monthDay?: number | null;
  dueInDays?: number | null;
};

/** Lo que se guarda como "molde" de la tarea (sin fecha: se calcula en cada ejecución). */
export type TaskPayload = Omit<NewTaskInput, "dueDate" | "dependsOn">;

export const toPayload = (i: NewTaskInput): TaskPayload => ({
  title: i.title,
  description: i.description ?? "",
  priority: i.priority ?? "MEDIUM",
  size: i.size ?? null,
  assigneeIds: i.assigneeIds ?? [],
  tagIds: i.tagIds ?? [],
  subtasks: (i.subtasks ?? []).map((s) => ({
    title: s.title,
    description: s.description ?? "",
    assigneeId: s.assigneeId ?? null,
    estimateHours: s.estimateHours ?? null,
  })),
});

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Próxima fecha (00:00 hora del servidor) estrictamente posterior al día de `after`. */
export function nextOccurrence(r: Repeat, after: Date): Date {
  const day = startOfDay(after);
  if (r.frequency === "DAILY") return addDays(day, 1);
  if (r.frequency === "WEEKLY") {
    const diff = ((r.weekday ?? 1) - day.getDay() + 7) % 7 || 7;
    return addDays(day, diff);
  }
  const md = r.monthDay ?? 1;
  const thisMonth = new Date(day.getFullYear(), day.getMonth(), md);
  return thisMonth > day ? thisMonth : new Date(day.getFullYear(), day.getMonth() + 1, md);
}

/** ¿El día de hoy es un día "que toca" según la regla? */
export function matchesToday(r: Repeat, now = new Date()) {
  if (r.frequency === "DAILY") return true;
  if (r.frequency === "WEEKLY") return now.getDay() === r.weekday;
  return now.getDate() === r.monthDay;
}

const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
export function describeRepeat(r: Repeat) {
  const due = r.dueInDays != null ? ` · vence ${r.dueInDays === 0 ? "el mismo día" : `a los ${r.dueInDays} días`}` : "";
  if (r.frequency === "DAILY") return `Cada día${due}`;
  if (r.frequency === "WEEKLY") return `Cada ${WEEKDAYS[r.weekday ?? 1]}${due}`;
  return `El día ${r.monthDay} de cada mes${due}`;
}

/**
 * Crea la regla. La tarea creada ahora cuenta como la de hoy si hoy "toca";
 * la siguiente se genera en la próxima fecha que corresponda.
 */
export async function createRule(conn: Conn, actorId: string, input: NewTaskInput, repeat: Repeat) {
  const now = new Date();
  await conn.insert(recurringRules).values({
    name: input.title,
    frequency: repeat.frequency,
    weekday: repeat.frequency === "WEEKLY" ? repeat.weekday ?? null : null,
    monthDay: repeat.frequency === "MONTHLY" ? repeat.monthDay ?? null : null,
    dueInDays: repeat.dueInDays ?? null,
    payload: JSON.stringify({ ...toPayload(input), projectId: input.projectId ?? null }),
    nextRunAt: nextOccurrence(repeat, now),
    lastRunAt: now,
    createdById: actorId,
  });
}

const titleFor = (name: string, d: Date) =>
  `${name} · ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;

/** Genera la tarea de una regla para hoy (usado por la ejecución automática y "Generar ahora"). */
export async function runRule(conn: Conn, rule: typeof recurringRules.$inferSelect, now = new Date()) {
  const p = JSON.parse(rule.payload) as TaskPayload;
  // si alguien fue desactivado desde que se creó la regla, no se le asigna
  const active = new Set(
    (await conn.select({ id: schema.users.id, off: schema.users.disabledAt }).from(schema.users))
      .filter((u) => !u.off)
      .map((u) => u.id),
  );
  const assigneeIds = (p.assigneeIds ?? []).filter((id) => active.has(id));
  // proyecto de la regla (si se archivó o borró, va a «General»); entra al sprint activo si lo hay
  const project = p.projectId
    ? await conn.select({ id: schema.projects.id, archivedAt: schema.projects.archivedAt }).from(schema.projects).where(eq(schema.projects.id, p.projectId)).get()
    : undefined;
  const projectId = project && !project.archivedAt ? project.id : undefined;
  const sprint = projectId
    ? await conn
        .select({ id: schema.sprints.id })
        .from(schema.sprints)
        .where(and(eq(schema.sprints.projectId, projectId), eq(schema.sprints.status, "ACTIVE")))
        .get()
    : undefined;
  return createTask(
    conn,
    rule.createdById,
    {
      ...p,
      projectId,
      sprintId: sprint?.id ?? null,
      title: titleFor(rule.name, now),
      assigneeIds,
      dueDate: rule.dueInDays != null ? ymd(addDays(now, rule.dueInDays)) : null,
    },
    "creó la tarea (recurrente)",
  );
}

let lastCheck = 0;

/**
 * Genera las tareas recurrentes que tocan. Se llama al cargar el tablero
 * (como mucho una vez por minuto). Si la app estuvo apagada varios días,
 * solo se crea UNA tarea (la de hoy), no una por cada día perdido.
 */
export async function runDueRecurrences(force = false) {
  const now = new Date();
  if (!force && now.getTime() - lastCheck < 60_000) return 0;
  lastCheck = now.getTime();
  let created = 0;
  try {
    const due = await db
      .select()
      .from(recurringRules)
      .where(and(eq(recurringRules.active, true), lte(recurringRules.nextRunAt, now)));
    for (const rule of due) {
      await db.transaction(async (tx) => {
        // "reclama" la regla: si otro proceso ya la ejecutó, no hace nada
        const claimed = await tx
          .update(recurringRules)
          .set({ nextRunAt: nextOccurrence(rule as Repeat, now), lastRunAt: now })
          .where(and(eq(recurringRules.id, rule.id), eq(recurringRules.nextRunAt, rule.nextRunAt)))
          .returning({ id: recurringRules.id });
        if (!claimed.length) return;
        await runRule(tx, rule, now);
        created++;
      });
    }
  } catch (err) {
    await logError("server", err, { path: "recurring" }).catch(() => {});
  }
  if (created) tasksChanged([]);
  return created;
}
