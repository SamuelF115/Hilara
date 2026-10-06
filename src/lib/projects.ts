import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema, type DB, type Tx } from "@/db";
import { HttpError, notFound } from "./api";

export type ActorLike = { id: string; role: string };
import { isAdminRole, isLeaderRole } from "./constants";

type Conn = DB | Tx;
const { projects, projectMembers, tasks, taskAssignees, appMeta } = schema;

/** Proyecto «General» (se crea si no existe). Todo el equipo es miembro. */
export async function defaultProjectId(conn: Conn = db): Promise<string> {
  const meta = await conn.select().from(appMeta).where(eq(appMeta.key, "default_project")).get();
  if (meta?.value) {
    const p = await conn.select({ id: projects.id }).from(projects).where(eq(projects.id, meta.value)).get();
    if (p) return p.id;
  }
  const [p] = await conn
    .insert(projects)
    .values({ name: "General", description: "Proyecto por defecto" })
    .returning({ id: projects.id });
  const everyone = await conn.select({ id: schema.users.id }).from(schema.users);
  if (everyone.length) await conn.insert(projectMembers).values(everyone.map((u) => ({ projectId: p.id, userId: u.id }))).onConflictDoNothing();
  await conn
    .insert(appMeta)
    .values({ key: "default_project", value: p.id })
    .onConflictDoUpdate({ target: appMeta.key, set: { value: p.id } });
  return p.id;
}

/** Proyectos visibles: null = todos (administrador). */
export async function visibleProjectIds(conn: Conn, actor: ActorLike): Promise<string[] | null> {
  if (isAdminRole(actor.role)) return null;
  const rows = await conn.select({ id: projectMembers.projectId }).from(projectMembers).where(eq(projectMembers.userId, actor.id));
  return rows.map((r) => r.id);
}

export async function isProjectMember(conn: Conn, projectId: string, userId: string) {
  const r = await conn
    .select({ u: projectMembers.userId })
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)))
    .get();
  return !!r;
}

/** ¿Puede gestionar el proyecto? (administrador, o líder miembro del proyecto) */
export async function canManageProject(conn: Conn, actor: ActorLike, projectId: string) {
  if (isAdminRole(actor.role)) return true;
  if (!isLeaderRole(actor.role)) return false;
  return isProjectMember(conn, projectId, actor.id);
}

export async function assertManageProject(conn: Conn, actor: ActorLike, projectId: string) {
  const p = await conn.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).get();
  if (!p) throw notFound("Proyecto no encontrado");
  if (!(await canManageProject(conn, actor, projectId))) {
    if (!isLeaderRole(actor.role)) throw new HttpError(403, "Solo un líder puede hacer esto");
    throw new HttpError(403, "No eres miembro de este proyecto");
  }
}

type Access = { task: typeof tasks.$inferSelect; manage: boolean };

/**
 * Acceso a una tarea:
 *  - manage: administrador, o líder miembro del proyecto de la tarea
 *  - ver:    manage, o responsable de la tarea
 * Lanza 404 si no puede ni verla (no revela que existe).
 */
export async function taskAccess(conn: Conn, actor: ActorLike, taskId: string, opts: { deleted?: boolean } = {}): Promise<Access> {
  const task = await conn
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), opts.deleted ? undefined : isNull(tasks.deletedAt)))
    .get();
  if (!task) throw notFound("Tarea no encontrada");
  let manage = isAdminRole(actor.role);
  if (!manage && isLeaderRole(actor.role)) manage = !task.projectId || (await isProjectMember(conn, task.projectId, actor.id));
  if (manage) return { task, manage };
  const member = await conn
    .select({ u: taskAssignees.userId })
    .from(taskAssignees)
    .where(and(eq(taskAssignees.taskId, taskId), eq(taskAssignees.userId, actor.id)))
    .get();
  if (!member) throw notFound("Tarea no encontrada");
  return { task, manage: false };
}

/** Exige poder gestionar la tarea (crear/editar/revisar/borrar). */
export async function assertManageTask(conn: Conn, actor: ActorLike, taskId: string, opts: { deleted?: boolean } = {}) {
  if (!isLeaderRole(actor.role)) {
    await taskAccess(conn, actor, taskId, opts); // 404 si ni siquiera la ve
    throw new HttpError(403, "Solo un líder puede hacer esto");
  }
  const a = await taskAccess(conn, actor, taskId, opts);
  if (!a.manage) throw new HttpError(403, "No eres miembro del proyecto de esta tarea");
  return a.task;
}

/** Agrega personas al proyecto (si no estaban). Devuelve los nombres agregados. */
export async function ensureProjectMembers(conn: Conn, projectId: string, userIds: string[]) {
  if (!userIds.length) return [] as string[];
  const have = new Set(
    (await conn.select({ u: projectMembers.userId }).from(projectMembers).where(eq(projectMembers.projectId, projectId))).map((r) => r.u),
  );
  const add = [...new Set(userIds)].filter((u) => !have.has(u));
  if (!add.length) return [];
  await conn.insert(projectMembers).values(add.map((userId) => ({ projectId, userId }))).onConflictDoNothing();
  return (await conn.select({ name: schema.users.name }).from(schema.users).where(inArray(schema.users.id, add))).map((u) => u.name);
}

/** Líderes del proyecto + administradores (activos), para avisos y menciones. */
export async function projectLeaderIds(conn: Conn, projectId: string | null) {
  const U = schema.users;
  const admins = await conn.select({ id: U.id }).from(U).where(and(eq(U.role, "ADMIN"), isNull(U.disabledAt)));
  const leaders = projectId
    ? await conn
        .select({ id: U.id })
        .from(projectMembers)
        .innerJoin(U, eq(U.id, projectMembers.userId))
        .where(and(eq(projectMembers.projectId, projectId), eq(U.role, "LEADER"), isNull(U.disabledAt)))
    : await conn.select({ id: U.id }).from(U).where(and(eq(U.role, "LEADER"), isNull(U.disabledAt)));
  return [...new Set([...admins, ...leaders].map((x) => x.id))];
}

/** Proyectos para métricas/informes: los visibles, o solo `projectId` si se pide (y lo puede ver). */
export async function scopeProjects(conn: Conn, actor: ActorLike, projectId?: string | null): Promise<string[] | null> {
  const visible = await visibleProjectIds(conn, actor);
  if (!projectId) return visible;
  if (visible && !visible.includes(projectId)) throw notFound("Proyecto no encontrado");
  return [projectId];
}

/** Solo ids de usuarios que existen y están activos. */
export async function validUserIds(conn: Conn, ids: string[]) {
  if (!ids.length) return [] as string[];
  const rows = await conn
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(and(inArray(schema.users.id, ids), isNull(schema.users.disabledAt)));
  return rows.map((r) => r.id);
}

/**
 * Condición SQL "tareas que puede ver" (para búsquedas):
 * administrador todas; líder las de sus proyectos y las suyas; miembro solo las suyas.
 */
export function visibleTasksWhere(actor: ActorLike) {
  if (isAdminRole(actor.role)) return undefined;
  const mine = sql`exists (select 1 from task_assignees ta where ta.task_id = ${tasks.id} and ta.user_id = ${actor.id})`;
  if (!isLeaderRole(actor.role)) return mine;
  return sql`(${mine} or ${tasks.projectId} in (select pm.project_id from project_members pm where pm.user_id = ${actor.id}))`;
}
