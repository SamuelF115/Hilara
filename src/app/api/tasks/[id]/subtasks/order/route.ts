import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, HttpError, loadTask, requireActor } from "@/lib/api";
import { tasksChanged } from "@/lib/live";
import { assertManageTask } from "@/lib/projects";

const { subtasks, activities } = schema;
type Ctx = { params: Promise<{ id: string }> };
const bodySchema = z.object({ ids: z.array(z.string()).min(1).max(100) });

/** Líder: nuevo orden de las subtareas (lista completa de ids en el orden deseado). */
export async function PUT(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const { ids } = bodySchema.parse(await req.json());
    const task = await db.transaction(async (tx) => {
      await assertManageTask(tx, actor, id);
      const current = await tx.select({ id: subtasks.id }).from(subtasks).where(eq(subtasks.taskId, id));
      const set = new Set(current.map((s) => s.id));
      if (ids.length !== set.size || new Set(ids).size !== ids.length || ids.some((x) => !set.has(x)))
        throw new HttpError(400, "La lista de subtareas cambió; recarga e intenta de nuevo");
      for (const [i, sid] of ids.entries()) await tx.update(subtasks).set({ position: i }).where(eq(subtasks.id, sid));
      await tx.insert(activities).values({ taskId: id, actorId: actor.id, type: "SUBTASK", message: "reordenó las subtareas" });
      return loadTask(id, tx);
    });
    tasksChanged([id], actor.id);
    return NextResponse.json(task);
  } catch (err) {
    return handleError(err);
  }
}
