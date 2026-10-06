import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, HttpError, isLeader, loadTask, notFound, requireActor } from "@/lib/api";
import { tasksChanged } from "@/lib/live";
import { setStatus, subtaskCounts } from "@/lib/workflow";
import { assertNotBlocked, isTaskMember } from "@/lib/tasks";
import { taskAccess } from "@/lib/projects";

const { tasks } = schema;
type Ctx = { params: Promise<{ id: string }> };

/** Para tareas SIN subtareas: el responsable la marca como terminada → «En revisión». */
export async function POST(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const task = await db.transaction(async (tx) => {
      const { task: t, manage } = await taskAccess(tx, actor, id);
      if (!manage && !(await isTaskMember(tx, id, actor.id))) throw new HttpError(403, "Esta tarea no está asignada a ti");
      if ((await subtaskCounts(tx, id)).total > 0)
        throw new HttpError(400, "Esta tarea tiene subtareas: pasa a revisión al completarlas todas");
      if (t.status === "REVIEW" || t.status === "DONE") throw new HttpError(409, "La tarea ya fue enviada");
      await assertNotBlocked(tx, id);
      await setStatus(tx, t, "REVIEW", actor.id, "marcó la tarea como terminada y la envió a revisión");
      return loadTask(id, tx);
    });
    tasksChanged([id], actor.id);
    return NextResponse.json(task);
  } catch (err) {
    return handleError(err);
  }
}
