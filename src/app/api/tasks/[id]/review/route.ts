import { NextResponse } from "next/server";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, HttpError, loadTask, notFound, requireActor, requireLeader, reviewSchema } from "@/lib/api";
import { tasksChanged } from "@/lib/live";
import { recomputeStatus, setStatus, subtaskCounts } from "@/lib/workflow";
import { stopTimers } from "@/lib/timer";
import { notify } from "@/lib/notify";
import { assigneeIdsOf } from "@/lib/tasks";
import { assertManageTask } from "@/lib/projects";

const { tasks, subtasks, activities } = schema;
type Ctx = { params: Promise<{ id: string }> };

/**
 * Revisión del líder sobre una tarea «En revisión».
 *  - approve → «Hecho»
 *  - reject  → guarda el motivo, desmarca las subtareas elegidas y la tarea vuelve a En curso / Por hacer
 */
export async function POST(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const body = reviewSchema.parse(await req.json());

    const task = await db.transaction(async (tx) => {
      const t = await assertManageTask(tx, actor, id);
      if (t.status !== "REVIEW") throw new HttpError(409, "Solo se pueden revisar tareas que están «En revisión»");

      if (body.decision === "approve") {
        await setStatus(tx, t, "DONE", actor.id, "aprobó la tarea ✓", { reviewNote: null });
        await notify(tx, await assigneeIdsOf(tx, id), { type: "APPROVED", taskId: id, actorId: actor.id, message: `aprobó «${t.title}» ✓` });
        await stopTimers(tx, { taskId: id });
        return loadTask(id, tx);
      }

      const { total } = await subtaskCounts(tx, id);
      if (total > 0 && body.reopen.length === 0) {
        throw new HttpError(400, "Elige al menos una subtarea para reabrir");
      }
      if (body.reopen.length) {
        const own = await tx
          .select({ id: subtasks.id, title: subtasks.title })
          .from(subtasks)
          .where(and(eq(subtasks.taskId, id), inArray(subtasks.id, body.reopen)));
        if (own.length !== body.reopen.length) throw new HttpError(400, "Subtarea inválida");
        await tx
          .update(subtasks)
          .set({ done: false, doneAt: null, doneById: null })
          .where(inArray(subtasks.id, body.reopen));
      }
      await tx.update(tasks).set({ reviewNote: body.reason }).where(eq(tasks.id, id));
      await notify(tx, await assigneeIdsOf(tx, id), {
        type: "REJECTED",
        taskId: id,
        actorId: actor.id,
        message: `pidió cambios en «${t.title}»: ${body.reason.slice(0, 140)}`,
      }, { detail: body.reason });
      await tx.insert(activities).values({
        taskId: id,
        actorId: actor.id,
        type: "REJECTED",
        message: `pidió cambios: ${body.reason}`,
      });
      if (total > 0) {
        await recomputeStatus(tx, id, actor.id);
      } else {
        // sin subtareas: vuelve a «En curso»
        await setStatus(tx, t, "IN_PROGRESS", actor.id, "devolvió la tarea a «En curso»");
      }
      return loadTask(id, tx);
    });
    tasksChanged([id], actor.id);
    return NextResponse.json(task);
  } catch (err) {
    return handleError(err);
  }
}
