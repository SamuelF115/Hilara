import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, HttpError, requireActor, sprintUpdateSchema } from "@/lib/api";
import { projectsChanged } from "@/lib/live";
import { assertManageProject } from "@/lib/projects";
import { checkDates, getSprint } from "@/lib/sprints";

const S = schema.sprints;
type Ctx = { params: Promise<{ id: string }> };

/** Editar nombre, objetivo o fechas (no en sprints cerrados). */
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const data = sprintUpdateSchema.parse(await req.json());
    const sprint = await db.transaction(async (tx) => {
      const s = await getSprint(tx, id);
      await assertManageProject(tx, actor, s.projectId);
      if (s.status === "CLOSED") throw new HttpError(409, "El sprint ya está cerrado");
      const start = data.startDate ?? s.startDate;
      const end = data.endDate ?? s.endDate;
      checkDates(start, end);
      const patch: Partial<typeof S.$inferInsert> = { startDate: start, endDate: end };
      if (data.name !== undefined && data.name.trim()) patch.name = data.name.trim();
      if (data.goal !== undefined) patch.goal = data.goal;
      await tx.update(S).set(patch).where(eq(S.id, id));
      return (await tx.select().from(S).where(eq(S.id, id)).get())!;
    });
    projectsChanged(sprint.projectId, actor.id);
    return NextResponse.json(sprint);
  } catch (err) {
    return handleError(err);
  }
}

/** Borrar un sprint planeado (sus tareas vuelven al backlog). */
export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    await db.transaction(async (tx) => {
      const s = await getSprint(tx, id);
      await assertManageProject(tx, actor, s.projectId);
      if (s.status !== "PLANNED") throw new HttpError(409, "Solo se pueden borrar sprints que no han empezado");
      await tx.update(schema.tasks).set({ sprintId: null }).where(and(eq(schema.tasks.sprintId, id)));
      await tx.delete(S).where(eq(S.id, id));
    });
    projectsChanged(null, actor.id);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return handleError(err);
  }
}
