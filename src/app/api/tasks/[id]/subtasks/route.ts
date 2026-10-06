import { NextResponse } from "next/server";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, loadTask, notFound, requireActor, requireLeader, subtaskInputSchema } from "@/lib/api";
import { tasksChanged } from "@/lib/live";
import { recomputeStatus } from "@/lib/workflow";
import { HttpError } from "@/lib/api";
import { isTaskMember } from "@/lib/tasks";
import { assertManageTask } from "@/lib/projects";

const { tasks, subtasks, activities } = schema;
type Ctx = { params: Promise<{ id: string }> };

/** Líder agrega una subtarea. Si la tarea estaba en revisión/hecha, vuelve a «En curso». */
export async function POST(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const data = subtaskInputSchema.parse(await req.json());

    const task = await db.transaction(async (tx) => {
      await assertManageTask(tx, actor, id);
      if (data.assigneeId && !(await isTaskMember(tx, id, data.assigneeId)))
        throw new HttpError(400, "La subtarea solo puede asignarse a un responsable de la tarea");
      const [{ max }] = await tx
        .select({ max: sql<number | null>`max(${subtasks.position})` })
        .from(subtasks)
        .where(eq(subtasks.taskId, id));
      await tx.insert(subtasks).values({ ...data, dueDate: data.dueDate ?? null, assigneeId: data.assigneeId ?? null, estimateHours: data.estimateHours ?? null, taskId: id, position: (max ?? -1) + 1 });
      await tx
        .insert(activities)
        .values({ taskId: id, actorId: actor.id, type: "SUBTASK", message: `agregó la subtarea «${data.title}»` });
      await recomputeStatus(tx, id, actor.id);
      return loadTask(id, tx);
    });
    tasksChanged([id], actor.id);
    return NextResponse.json(task, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}
