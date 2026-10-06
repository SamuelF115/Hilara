import { NextResponse } from "next/server";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, loadTask, notFound, requireActor, requireLeader } from "@/lib/api";
import { tasksChanged } from "@/lib/live";
import { assigneeIdsOf, createTask } from "@/lib/tasks";
import { assertManageTask } from "@/lib/projects";

type Ctx = { params: Promise<{ id: string }> };

/** Copia la tarea (datos, responsables, etiquetas y subtareas sin marcar). No copia comentarios ni historial. */
export async function POST(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const task = await db.transaction(async (tx) => {
      const t = await assertManageTask(tx, actor, id);
      const sprint = t.sprintId ? await tx.query.sprints.findFirst({ where: eq(schema.sprints.id, t.sprintId), columns: { status: true } }) : null;
      const [subs, tagRows, deps, people] = await Promise.all([
        tx.select().from(schema.subtasks).where(eq(schema.subtasks.taskId, id)).orderBy(asc(schema.subtasks.position)),
        tx.select({ id: schema.taskTags.tagId }).from(schema.taskTags).where(eq(schema.taskTags.taskId, id)),
        tx.select({ id: schema.taskDependencies.dependsOnId }).from(schema.taskDependencies).where(eq(schema.taskDependencies.taskId, id)),
        assigneeIdsOf(tx, id),
      ]);
      const active = new Set(
        (await tx.select({ id: schema.users.id, off: schema.users.disabledAt }).from(schema.users)).filter((u) => !u.off).map((u) => u.id),
      );
      const newId = await createTask(
        tx,
        actor.id,
        {
          title: `${t.title} (copia)`.slice(0, 200),
          description: t.description,
          priority: t.priority,
          dueDate: t.dueDate,
          startDate: t.startDate,
          size: t.size,
          projectId: t.projectId,
          sprintId: sprint && sprint.status !== "CLOSED" ? t.sprintId : null,
          assigneeIds: people.filter((p) => active.has(p)),
          tagIds: tagRows.map((r) => r.id),
          dependsOn: deps.map((d) => d.id),
          subtasks: subs.map((s) => ({
            title: s.title,
            description: s.description,
            dueDate: s.dueDate,
            assigneeId: s.assigneeId,
            estimateHours: s.estimateHours,
          })),
        },
        `duplicó «${t.title}»`,
      );
      return loadTask(newId, tx);
    });
    tasksChanged([task?.id], actor.id);
    return NextResponse.json(task, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}
