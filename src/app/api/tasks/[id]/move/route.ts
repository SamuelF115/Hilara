import { NextResponse } from "next/server";
import { and, asc, eq, isNull, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, HttpError, loadTask, moveSchema, notFound, requireActor, requireLeader } from "@/lib/api";

const { tasks } = schema;
type Ctx = { params: Promise<{ id: string }> };

/**
 * Reordena una tarea DENTRO de su columna (solo líder).
 * El estado no se cambia arrastrando: lo calculan las subtareas y la revisión del líder.
 */
export async function POST(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    requireLeader(actor);
    const { id } = await params;
    const { status, index } = moveSchema.parse(await req.json());

    const task = await db.transaction(async (tx) => {
      const current = await tx.query.tasks.findFirst({ where: and(eq(tasks.id, id), isNull(tasks.deletedAt)) });
      if (!current) throw notFound("Tarea no encontrada");
      if (current.status !== status) {
        throw new HttpError(
          400,
          "El estado es automático: avanza al marcar subtareas y pasa a «Hecho» cuando apruebas la revisión.",
        );
      }
      const siblings = await tx
        .select({ id: tasks.id })
        .from(tasks)
        .where(and(eq(tasks.status, status), ne(tasks.id, id)))
        .orderBy(asc(tasks.position), asc(tasks.createdAt));
      const ordered = siblings.map((s) => s.id);
      ordered.splice(Math.min(index, ordered.length), 0, id);
      for (const [position, taskId] of ordered.entries()) {
        await tx.update(tasks).set({ position }).where(eq(tasks.id, taskId));
      }
      return loadTask(id, tx);
    });
    return NextResponse.json(task);
  } catch (err) {
    return handleError(err);
  }
}
