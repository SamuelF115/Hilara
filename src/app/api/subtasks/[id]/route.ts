import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, HttpError, isLeader, loadTask, notFound, requireActor, requireLeader, subtaskUpdateSchema } from "@/lib/api";
import { tasksChanged } from "@/lib/live";
import { recomputeStatus } from "@/lib/workflow";
import { assertNotBlocked, canToggleSubtask, isTaskMember } from "@/lib/tasks";
import { stopTimers } from "@/lib/timer";
import { assertManageTask, taskAccess } from "@/lib/projects";

const { tasks, subtasks, activities } = schema;
type Ctx = { params: Promise<{ id: string }> };

/**
 * Líder: edita cualquier campo.
 * Responsable: solo marca/desmarca (`done`), y no mientras la tarea está en revisión o aprobada.
 * Tras el cambio se recalcula el estado de la tarea principal.
 */
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const data = subtaskUpdateSchema.parse(await req.json());

    const task = await db.transaction(async (tx) => {
      const sub = await tx.query.subtasks.findFirst({ where: eq(subtasks.id, id) });
      if (!sub) throw notFound("Subtarea no encontrada");
      const { task: parent, manage } = await taskAccess(tx, actor, sub.taskId);

      if (!manage) {
        if (Object.keys(data).some((k) => k !== "done")) throw new HttpError(403, "Solo un líder puede editar subtareas");
        if (!(await isTaskMember(tx, parent.id, actor.id))) throw new HttpError(403, "Esta tarea no está asignada a ti");
        if (!(await canToggleSubtask(tx, actor, sub))) throw new HttpError(403, "Esta subtarea le corresponde a otra persona");
        if (data.done) await assertNotBlocked(tx, parent.id);
        if (parent.status === "REVIEW") throw new HttpError(409, "La tarea está en revisión: espera la respuesta del líder");
        if (parent.status === "DONE") throw new HttpError(409, "La tarea ya fue aprobada");
      }

      if (data.assigneeId && !(await isTaskMember(tx, parent.id, data.assigneeId)))
        throw new HttpError(400, "La subtarea solo puede asignarse a un responsable de la tarea");

      const patch: Partial<typeof subtasks.$inferInsert> = { ...data };
      if (data.assigneeId !== undefined && data.assigneeId !== sub.assigneeId) {
        const who = data.assigneeId
          ? (await tx.query.users.findFirst({ where: eq(schema.users.id, data.assigneeId), columns: { name: true } }))?.name
          : null;
        await tx.insert(activities).values({
          taskId: sub.taskId,
          actorId: actor.id,
          type: "SUBTASK",
          message: who ? `asignó «${sub.title}» a ${who}` : `dejó «${sub.title}» sin dueño`,
        });
      }
      if (data.done !== undefined && data.done !== sub.done) {
        patch.doneAt = data.done ? new Date() : null;
        patch.doneById = data.done ? actor.id : null;
        await tx.insert(activities).values({
          taskId: sub.taskId,
          actorId: actor.id,
          type: "SUBTASK",
          message: data.done ? `completó «${sub.title}»` : `desmarcó «${sub.title}»`,
        });
        if (data.done) await stopTimers(tx, { subtaskId: sub.id });
      }
      if (Object.keys(patch).length) await tx.update(subtasks).set(patch).where(eq(subtasks.id, id));
      await recomputeStatus(tx, sub.taskId, actor.id);
      return loadTask(sub.taskId, tx);
    });
    tasksChanged([task?.id], actor.id);
    return NextResponse.json(task);
  } catch (err) {
    return handleError(err);
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const task = await db.transaction(async (tx) => {
      const sub = await tx.query.subtasks.findFirst({ where: eq(subtasks.id, id) });
      if (!sub) throw notFound("Subtarea no encontrada");
      await assertManageTask(tx, actor, sub.taskId);
      await stopTimers(tx, { subtaskId: id });
      await tx.update(schema.timeEntries).set({ subtaskId: null }).where(eq(schema.timeEntries.subtaskId, id));
      // sus adjuntos pasan a la tarea (no se pierde la evidencia)
      await tx.update(schema.attachments).set({ subtaskId: null }).where(eq(schema.attachments.subtaskId, id));
      await tx.delete(subtasks).where(eq(subtasks.id, id));
      await tx
        .insert(activities)
        .values({ taskId: sub.taskId, actorId: actor.id, type: "SUBTASK", message: `eliminó la subtarea «${sub.title}»` });
      await recomputeStatus(tx, sub.taskId, actor.id);
      return loadTask(sub.taskId, tx);
    });
    tasksChanged([task?.id], actor.id);
    return NextResponse.json(task);
  } catch (err) {
    return handleError(err);
  }
}
