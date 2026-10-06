import { NextResponse } from "next/server";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import {
  requireActor,
  handleError,
  HttpError,
  isLeader,
  loadTask,
  notFound,
  publicUser,
  requireLeader,
  setTaskTags,
  taskUpdateSchema,
} from "@/lib/api";
import { tasksChanged } from "@/lib/live";
import { audit } from "@/lib/audit";
import { stopTimers } from "@/lib/timer";
import { notify } from "@/lib/notify";
import { PRIORITY_LABELS, type Priority } from "@/lib/constants";
import { setAssignees, setDependencies, validSprint } from "@/lib/tasks";
import { assertManageProject, assertManageTask, ensureProjectMembers, taskAccess } from "@/lib/projects";

const { tasks, comments, activities, timeEntries } = schema;
type Ctx = { params: Promise<{ id: string }> };

const fmtDate = (d: string | null) => d ?? "sin fecha";

export async function GET(req: Request, { params }: Ctx) {
  try {
    const { id } = await params;
    const actor = await requireActor(req);
    const { manage } = await taskAccess(db, actor, id);
    const base = await loadTask(id);
    const [taskSubtasks, taskComments, taskActivities, logged, files] = await Promise.all([
      db.query.subtasks.findMany({
        where: eq(schema.subtasks.taskId, id),
        with: { doneBy: publicUser, assignee: publicUser },
        orderBy: [asc(schema.subtasks.position), asc(schema.subtasks.createdAt)],
      }),
      db.query.comments.findMany({ where: eq(comments.taskId, id), with: { author: publicUser }, orderBy: asc(comments.createdAt) }),
      db.query.activities.findMany({
        where: eq(activities.taskId, id),
        with: { actor: publicUser },
        orderBy: [desc(activities.createdAt), desc(sql`rowid`)],
      }),
      db
        .select({
          subtaskId: timeEntries.subtaskId,
          ms: sql<number>`sum(coalesce(${timeEntries.endedAt}, ${Date.now()}) - ${timeEntries.startedAt})`,
        })
        .from(timeEntries)
        .where(eq(timeEntries.taskId, id))
        .groupBy(timeEntries.subtaskId),
      db.query.attachments.findMany({
        where: eq(schema.attachments.taskId, id),
        columns: { storageKey: false },
        with: { uploader: publicUser },
        orderBy: asc(schema.attachments.createdAt),
      }),
    ]);
    const lm = new Map(logged.map((l) => [l.subtaskId ?? "_", Math.round((Number(l.ms) / 3_600_000) * 100) / 100]));
    return NextResponse.json({
      ...base,
      canManage: manage,
      subtasks: taskSubtasks.map((s) => ({ ...s, loggedHours: lm.get(s.id) ?? 0 })),
      loggedWithoutSubtask: lm.get("_") ?? 0,
      attachments: files,
      comments: taskComments,
      activities: taskActivities,
    });
  } catch (err) {
    return handleError(err);
  }
}

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const { id } = await params;
    const data = taskUpdateSchema.parse(await req.json());
    const actor = await requireActor(req);
    // El estado es automático (subtareas + revisión): solo el líder edita datos de la tarea
    requireLeader(actor);

    const result = await db.transaction(async (tx) => {
      const before = await assertManageTask(tx, actor, id);

      const logs: { type: string; message: string }[] = [];

      if (data.title !== undefined && data.title !== before.title)
        logs.push({ type: "UPDATED", message: `cambió el título a "${data.title}"` });
      if (data.description !== undefined && data.description !== before.description)
        logs.push({ type: "UPDATED", message: "editó la descripción" });
      if (data.priority && data.priority !== before.priority)
        logs.push({
          type: "UPDATED",
          message: `cambió prioridad: ${PRIORITY_LABELS[before.priority as Priority]} → ${PRIORITY_LABELS[data.priority]}`,
        });
      if (data.dueDate !== undefined && data.dueDate !== before.dueDate)
        logs.push({ type: "UPDATED", message: `cambió vencimiento: ${fmtDate(before.dueDate)} → ${fmtDate(data.dueDate)}` });
      if (data.startDate !== undefined && data.startDate !== before.startDate)
        logs.push({ type: "UPDATED", message: `cambió inicio: ${fmtDate(before.startDate)} → ${fmtDate(data.startDate)}` });
      const start = data.startDate !== undefined ? data.startDate : before.startDate;
      const due = data.dueDate !== undefined ? data.dueDate : before.dueDate;
      if (start && due && start > due) throw new HttpError(400, "La fecha de inicio no puede ser posterior al vencimiento");
      if (data.size !== undefined && data.size !== before.size)
        logs.push({ type: "UPDATED", message: `cambió el tamaño a ${data.size ?? "sin tamaño"}` });

      const { tagIds, assigneeIds, assigneeId, dependsOn, projectId, sprintId, ...fields } = data;

      // cambio de proyecto: hay que poder gestionar el destino; el sprint se reinicia
      const patch: Partial<typeof tasks.$inferInsert> = {};
      const targetProject = projectId ?? before.projectId;
      if (projectId && projectId !== before.projectId) {
        await assertManageProject(tx, actor, projectId);
        const p = await tx.query.projects.findFirst({ where: eq(schema.projects.id, projectId), columns: { name: true } });
        patch.projectId = projectId;
        patch.sprintId = null;
        logs.push({ type: "UPDATED", message: `movió la tarea al proyecto «${p?.name}»` });
        const people = (await tx.select({ u: schema.taskAssignees.userId }).from(schema.taskAssignees).where(eq(schema.taskAssignees.taskId, id))).map((r) => r.u);
        await ensureProjectMembers(tx, projectId, people);
      }
      if (sprintId !== undefined && (sprintId !== before.sprintId || patch.projectId)) {
        if (sprintId) {
          patch.sprintId = await validSprint(tx, targetProject!, sprintId);
          const sp = await tx.query.sprints.findFirst({ where: eq(schema.sprints.id, sprintId), columns: { name: true } });
          logs.push({ type: "UPDATED", message: `la pasó al sprint «${sp?.name}»` });
        } else if (before.sprintId && !patch.projectId) {
          patch.sprintId = null;
          logs.push({ type: "UPDATED", message: "la sacó del sprint (backlog)" });
        }
      }
      if (Object.keys(patch).length) await tx.update(tasks).set(patch).where(eq(tasks.id, id));

      const wanted = assigneeIds ?? (assigneeId !== undefined ? (assigneeId ? [assigneeId] : []) : undefined);
      if (wanted) {
        const { added, removed, addedIds } = await setAssignees(tx, id, wanted);
        if (added.length) logs.push({ type: "ASSIGNED", message: `asignó a ${added.join(", ")}` });
        await notify(tx, addedIds, { type: "ASSIGNED", taskId: id, actorId: actor.id, message: `te asignó «${data.title ?? before.title}»` });
        if (removed.length) logs.push({ type: "ASSIGNED", message: `quitó a ${removed.join(", ")}` });
      }
      if (dependsOn) {
        const prev = (await tx.select().from(schema.taskDependencies).where(eq(schema.taskDependencies.taskId, id)))
          .map((d) => d.dependsOnId)
          .sort()
          .join();
        await setDependencies(tx, id, dependsOn);
        if (prev !== [...new Set(dependsOn)].sort().join())
          logs.push({ type: "UPDATED", message: dependsOn.length ? "cambió las dependencias" : "quitó las dependencias" });
      }
      if (tagIds) await setTaskTags(tx, id, tagIds);
      if (Object.keys(fields).length) await tx.update(tasks).set(fields).where(eq(tasks.id, id));
      if (logs.length) {
        await tx.insert(activities).values(logs.map((l) => ({ ...l, taskId: id, actorId: actor.id })));
      }
      return loadTask(id, tx);
    });

    tasksChanged([id], actor.id);
    return NextResponse.json(result);
  } catch (err) {
    return handleError(err);
  }
}

/** Envía la tarea a la papelera (se puede restaurar durante TRASH_DAYS días). */
export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const t = await db.transaction(async (tx) => {
      const t = await assertManageTask(tx, actor, id);
      await tx.update(tasks).set({ deletedAt: new Date(), deletedById: actor.id }).where(eq(tasks.id, id));
      await tx.insert(activities).values({ taskId: id, actorId: actor.id, type: "DELETED", message: "envió la tarea a la papelera" });
      await stopTimers(tx, { taskId: id });
      return t;
    });
    await audit({ actor, action: "TASK_DELETED", target: { type: "task", id }, req, summary: `eliminó la tarea «${t.title}» (a la papelera)` });
    tasksChanged([id], actor.id);
    return NextResponse.json({ ok: true, id, title: t.title });
  } catch (err) {
    return handleError(err);
  }
}
