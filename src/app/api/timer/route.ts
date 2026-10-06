import { NextResponse } from "next/server";
import { z } from "zod";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, HttpError, isLeader, notFound, requireActor } from "@/lib/api";
import { tasksChanged } from "@/lib/live";
import { isTaskMember } from "@/lib/tasks";
import { taskAccess } from "@/lib/projects";
import { stopTimers } from "@/lib/timer";

const { timeEntries, tasks, subtasks } = schema;

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), taskId: z.string(), subtaskId: z.string().nullable().optional() }),
  z.object({ action: z.literal("stop") }),
]);

/** Cronómetro en marcha del usuario actual (o null). */
async function current(userId: string) {
  const row = await db
    .select({
      id: timeEntries.id,
      taskId: timeEntries.taskId,
      subtaskId: timeEntries.subtaskId,
      startedAt: timeEntries.startedAt,
      taskTitle: tasks.title,
      subtaskTitle: subtasks.title,
    })
    .from(timeEntries)
    .innerJoin(tasks, eq(tasks.id, timeEntries.taskId))
    .leftJoin(subtasks, eq(subtasks.id, timeEntries.subtaskId))
    .where(and(eq(timeEntries.userId, userId), isNull(timeEntries.endedAt)))
    .get();
  return row ?? null;
}

export async function GET(req: Request) {
  try {
    const actor = await requireActor(req);
    return NextResponse.json(await current(actor.id));
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    const body = bodySchema.parse(await req.json());
    await db.transaction(async (tx) => {
      // solo un cronómetro a la vez por persona
      await stopTimers(tx, { userId: actor.id });
      if (body.action === "stop") return;

      const { task: t, manage } = await taskAccess(tx, actor, body.taskId);
      if (!manage && !(await isTaskMember(tx, t.id, actor.id))) throw new HttpError(403, "Esta tarea no está asignada a ti");
      if (t.status === "DONE") throw new HttpError(409, "La tarea ya está terminada");
      if (body.subtaskId) {
        const s = await tx.query.subtasks.findFirst({ where: eq(subtasks.id, body.subtaskId) });
        if (!s || s.taskId !== t.id) throw notFound("Subtarea no encontrada");
        if (s.done) throw new HttpError(409, "Esa subtarea ya está hecha");
      }
      await tx.insert(timeEntries).values({
        taskId: t.id,
        subtaskId: body.subtaskId ?? null,
        userId: actor.id,
        startedAt: new Date(),
      });
    });
    tasksChanged(["taskId" in body ? body.taskId : null], actor.id);
    return NextResponse.json(await current(actor.id));
  } catch (err) {
    return handleError(err);
  }
}
