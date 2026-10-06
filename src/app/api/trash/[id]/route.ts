import { NextResponse } from "next/server";
import { and, eq, isNotNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, loadTask, notFound, requireActor, requireLeader } from "@/lib/api";
import { tasksChanged } from "@/lib/live";
import { audit } from "@/lib/audit";
import { purgeTask } from "@/lib/trash";
import { assertManageTask } from "@/lib/projects";

const T = schema.tasks;
type Ctx = { params: Promise<{ id: string }> };

async function findDeleted(id: string) {
  const t = await db.query.tasks.findFirst({ where: and(eq(T.id, id), isNotNull(T.deletedAt)), columns: { id: true, title: true } });
  if (!t) throw notFound("No está en la papelera");
  return t;
}

/** Restaurar. */
export async function POST(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const t = await findDeleted(id);
    await assertManageTask(db, actor, id, { deleted: true });
    const task = await db.transaction(async (tx) => {
      await tx.update(T).set({ deletedAt: null, deletedById: null }).where(eq(T.id, id));
      await tx.insert(schema.activities).values({ taskId: id, actorId: actor.id, type: "RESTORED", message: "restauró la tarea desde la papelera" });
      return loadTask(id, tx);
    });
    await audit({ actor, action: "TASK_RESTORED", target: { type: "task", id }, req, summary: `restauró la tarea «${t.title}»` });
    tasksChanged([id], actor.id);
    return NextResponse.json(task);
  } catch (err) {
    return handleError(err);
  }
}

/** Borrar definitivamente. */
export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const t = await findDeleted(id);
    await assertManageTask(db, actor, id, { deleted: true });
    await purgeTask(id);
    await audit({ actor, action: "TASK_PURGED", target: { type: "task", id }, req, summary: `borró definitivamente la tarea «${t.title}»` });
    tasksChanged([id], actor.id);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return handleError(err);
  }
}
