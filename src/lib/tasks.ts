import "server-only";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { db, schema, type DB, type Tx } from "@/db";
import { HttpError, nextPosition, setTaskTags } from "./api";
import { notify } from "./notify";
import { defaultProjectId, ensureProjectMembers, taskAccess } from "./projects";

/** Valida que el sprint sea del proyecto y no esté cerrado. Devuelve su id. */
export async function validSprint(conn: Conn, projectId: string, sprintId: string) {
  const s = await conn.select().from(schema.sprints).where(eq(schema.sprints.id, sprintId)).get();
  if (!s || s.projectId !== projectId) throw new HttpError(400, "Ese sprint no es de este proyecto");
  if (s.status === "CLOSED") throw new HttpError(400, `El sprint «${s.name}» ya está cerrado`);
  return s.id;
}

const { tasks, taskAssignees, taskDependencies, users, subtasks } = schema;
type Conn = DB | Tx;

// ─── Responsables ────────────────────────────────────────────────────────────

export async function assigneeIdsOf(conn: Conn, taskId: string) {
  const rows = await conn.select({ userId: taskAssignees.userId }).from(taskAssignees).where(eq(taskAssignees.taskId, taskId));
  return rows.map((r) => r.userId);
}

export async function isTaskMember(conn: Conn, taskId: string, userId: string) {
  const row = await conn
    .select({ u: taskAssignees.userId })
    .from(taskAssignees)
    .where(and(eq(taskAssignees.taskId, taskId), eq(taskAssignees.userId, userId)))
    .get();
  return !!row;
}

/** Ids de las tareas donde el usuario es responsable. */
export async function taskIdsOfUser(conn: Conn, userId: string) {
  const rows = await conn.select({ t: taskAssignees.taskId }).from(taskAssignees).where(eq(taskAssignees.userId, userId));
  return rows.map((r) => r.t);
}

/**
 * Reemplaza los responsables (valida que existan y estén activos).
 * Mantiene tasks.assigneeId = primero (compatibilidad) y libera subtareas de quien sale.
 * Devuelve { added, removed } con nombres para el historial.
 */
export async function setAssignees(conn: Conn, taskId: string, ids: string[]) {
  const wanted = [...new Set(ids)];
  const before = await assigneeIdsOf(conn, taskId);
  if (wanted.length) {
    const found = await conn
      .select({ id: users.id, name: users.name, disabledAt: users.disabledAt })
      .from(users)
      .where(inArray(users.id, wanted));
    if (found.length !== wanted.length) throw new HttpError(400, "Algún responsable no existe");
    const off = found.find((u) => u.disabledAt && !before.includes(u.id));
    if (off) throw new HttpError(400, `${off.name} está desactivado y no puede recibir tareas`);
  }
  const removed = before.filter((id) => !wanted.includes(id));
  const added = wanted.filter((id) => !before.includes(id));
  if (removed.length) {
    await conn.delete(taskAssignees).where(and(eq(taskAssignees.taskId, taskId), inArray(taskAssignees.userId, removed)));
    // sus subtareas pendientes quedan "para cualquiera" del equipo
    await conn
      .update(subtasks)
      .set({ assigneeId: null })
      .where(and(eq(subtasks.taskId, taskId), inArray(subtasks.assigneeId, removed)));
  }
  if (added.length) await conn.insert(taskAssignees).values(added.map((userId) => ({ taskId, userId })));
  await conn.update(tasks).set({ assigneeId: wanted[0] ?? null }).where(eq(tasks.id, taskId));
  // quien recibe una tarea pasa a ser miembro del proyecto (si no lo era)
  const t = await conn.select({ p: tasks.projectId }).from(tasks).where(eq(tasks.id, taskId)).get();
  const joined = t?.p ? await ensureProjectMembers(conn, t.p, added) : [];

  const names = async (list: string[]) =>
    list.length
      ? (await conn.select({ name: users.name }).from(users).where(inArray(users.id, list))).map((u) => u.name)
      : [];
  return { added: await names(added), removed: await names(removed), addedIds: added, joined };
}

/**
 * ¿Puede este usuario marcar esta subtarea?
 * Sí si es líder, o si es responsable de la tarea y la subtarea es suya (o no tiene dueño).
 */
export async function canToggleSubtask(
  conn: Conn,
  actor: { id: string; role: string },
  sub: { taskId: string; assigneeId: string | null },
) {
  if (actor.role === "LEADER" || actor.role === "ADMIN") {
    const a = await taskAccess(conn, actor, sub.taskId).catch(() => null);
    if (a?.manage) return true;
  }
  if (!(await isTaskMember(conn, sub.taskId, actor.id))) return false;
  return sub.assigneeId === null || sub.assigneeId === actor.id;
}

// ─── Dependencias ────────────────────────────────────────────────────────────

/** Tareas de las que depende y que todavía no están Hechas. */
export async function openBlockers(conn: Conn, taskId: string) {
  return conn
    .select({ id: tasks.id, title: tasks.title, status: tasks.status })
    .from(taskDependencies)
    .innerJoin(tasks, eq(tasks.id, taskDependencies.dependsOnId))
    .where(and(eq(taskDependencies.taskId, taskId), ne(tasks.status, "DONE"), isNull(tasks.deletedAt)));
}

export async function assertNotBlocked(conn: Conn, taskId: string) {
  const b = await openBlockers(conn, taskId);
  if (b.length) {
    throw new HttpError(
      409,
      `Esta tarea está bloqueada hasta que se termine: ${b.map((x) => `«${x.title}»`).join(", ")}`,
    );
  }
}

/** Reemplaza las dependencias evitando ciclos (A→B→A) y auto-dependencia. */
export async function setDependencies(conn: Conn, taskId: string, dependsOn: string[]) {
  const wanted = [...new Set(dependsOn)].filter((d) => d !== taskId);
  if (wanted.length) {
    const exist = await conn.select({ id: tasks.id }).from(tasks).where(and(inArray(tasks.id, wanted), isNull(tasks.deletedAt)));
    if (exist.length !== wanted.length) throw new HttpError(400, "Alguna tarea de la dependencia no existe");
    // ¿alguna de las elegidas depende (directa o indirectamente) de esta? → ciclo
    const all = await conn.select().from(taskDependencies);
    const graph = new Map<string, string[]>();
    for (const e of all) if (e.taskId !== taskId) graph.set(e.taskId, [...(graph.get(e.taskId) ?? []), e.dependsOnId]);
    const reaches = (from: string, seen = new Set<string>()): boolean => {
      if (from === taskId) return true;
      if (seen.has(from)) return false;
      seen.add(from);
      return (graph.get(from) ?? []).some((n) => reaches(n, seen));
    };
    const cyc = wanted.find((w) => reaches(w));
    if (cyc) throw new HttpError(400, "Esa dependencia crearía un ciclo (una tarea esperaría a la otra para siempre)");
  }
  await conn.delete(taskDependencies).where(eq(taskDependencies.taskId, taskId));
  if (wanted.length) await conn.insert(taskDependencies).values(wanted.map((d) => ({ taskId, dependsOnId: d })));
}

/** Usuarios activos (para validar) */
export async function activeUserIds(conn: Conn) {
  return (await conn.select({ id: users.id }).from(users).where(isNull(users.disabledAt))).map((u) => u.id);
}



// ─── Crear tarea (usado por: crear, duplicar, plantillas y recurrentes) ─────

export type NewTaskInput = {
  title: string;
  description?: string;
  priority?: string;
  dueDate?: string | null;
  startDate?: string | null;
  size?: string | null;
  assigneeIds?: string[];
  tagIds?: string[];
  dependsOn?: string[];
  projectId?: string | null;
  sprintId?: string | null;
  subtasks?: {
    title: string;
    description?: string;
    dueDate?: string | null;
    assigneeId?: string | null;
    estimateHours?: number | null;
  }[];
};

export async function createTask(conn: Conn, actorId: string | null, input: NewTaskInput, createdMessage = "creó la tarea") {

  const assigneeIds = [...new Set(input.assigneeIds ?? [])];
  const projectId = input.projectId || (await defaultProjectId(conn));
  const sprintId = input.sprintId ? await validSprint(conn, projectId, input.sprintId) : null;
  const [created] = await conn
    .insert(tasks)
    .values({
      title: input.title,
      description: input.description ?? "",
      priority: input.priority ?? "MEDIUM",
      dueDate: input.dueDate ?? null,
      startDate: input.startDate ?? null,
      size: input.size ?? null,
      status: "TODO",
      position: await nextPosition("TODO", conn),
      createdById: actorId,
      projectId,
      sprintId,
    })
    .returning({ id: tasks.id });
  const taskId = created.id;

  await conn
    .insert(schema.activities)
    .values({ taskId, actorId, type: "CREATED", message: createdMessage, toStatus: "TODO" });
  const { added, addedIds } = await setAssignees(conn, taskId, assigneeIds);
  if (added.length) {
    await conn
      .insert(schema.activities)
      .values({ taskId, actorId, type: "ASSIGNED", message: `asignó a ${added.join(", ")}` });
    await notify(conn, addedIds, { type: "ASSIGNED", taskId, actorId, message: `te asignó «${input.title}»` });
  }
  if (input.tagIds?.length) await setTaskTags(conn, taskId, input.tagIds);
  if (input.dependsOn?.length) await setDependencies(conn, taskId, input.dependsOn);
  if (input.subtasks?.length) {
    await conn.insert(subtasks).values(
      input.subtasks.map((s, i) => ({
        taskId,
        title: s.title,
        description: s.description ?? "",
        dueDate: s.dueDate ?? null,
        assigneeId: s.assigneeId && assigneeIds.includes(s.assigneeId) ? s.assigneeId : null,
        estimateHours: s.estimateHours ?? null,
        position: i,
      })),
    );
  }
  return taskId;
}

/** Borra la tarea y todo lo que cuelga de ella (sin depender de PRAGMA foreign_keys). */
export async function deleteTaskDeep(conn: Conn, taskId: string) {
  const S = schema;
  await conn.delete(S.timeEntries).where(eq(S.timeEntries.taskId, taskId));
  await conn.delete(S.attachments).where(eq(S.attachments.taskId, taskId));
  await conn.delete(S.subtasks).where(eq(S.subtasks.taskId, taskId));
  await conn.delete(S.taskTags).where(eq(S.taskTags.taskId, taskId));
  await conn.delete(S.taskAssignees).where(eq(S.taskAssignees.taskId, taskId));
  await conn.delete(S.taskDependencies).where(eq(S.taskDependencies.taskId, taskId));
  await conn.delete(S.taskDependencies).where(eq(S.taskDependencies.dependsOnId, taskId));
  await conn.delete(S.comments).where(eq(S.comments.taskId, taskId));
  await conn.delete(S.activities).where(eq(S.activities.taskId, taskId));
  return conn.delete(S.tasks).where(eq(S.tasks.id, taskId)).returning({ id: S.tasks.id });
}
