import { NextResponse } from "next/server";
import { and, asc, eq, inArray, isNull, like, or, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import {
  handleError,
  isLeader,
  loadTask,
  requireActor,
  requireLeader,
  taskCreateSchema,
  taskWith,
  withCommentCounts,
  HttpError,
} from "@/lib/api";
import { tasksChanged } from "@/lib/live";
import { PRIORITIES } from "@/lib/constants";
import { createRule, runDueRecurrences } from "@/lib/recurring";
import { createTask, taskIdsOfUser } from "@/lib/tasks";
import { assertManageProject, defaultProjectId, visibleProjectIds } from "@/lib/projects";

const { tasks } = schema;

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const conds: SQL[] = [isNull(tasks.deletedAt)];
    const actor = await requireActor(req);

    // genera las tareas recurrentes pendientes (barato: como mucho una vez por minuto)
    await runDueRecurrences();

    // Los miembros solo ven las tareas donde son responsables;
    // los líderes, las de sus proyectos (y las que tengan asignadas); el administrador, todas
    if (!isLeader(actor)) {
      const mine = await taskIdsOfUser(db, actor.id);
      if (!mine.length) return NextResponse.json([]);
      conds.push(inArray(tasks.id, mine));
    } else {
      const visible = await visibleProjectIds(db, actor);
      if (visible) {
        const mine = await taskIdsOfUser(db, actor.id);
        conds.push(or(inArray(tasks.projectId, visible.concat("-")), inArray(tasks.id, mine.concat("-")))!);
      }
    }

    const projectId = searchParams.get("projectId");
    if (projectId) conds.push(eq(tasks.projectId, projectId));
    const sprint = searchParams.get("sprintId");
    if (sprint === "backlog") conds.push(isNull(tasks.sprintId));
    else if (sprint) conds.push(eq(tasks.sprintId, sprint));

    const assignee = searchParams.get("assigneeId");
    if (assignee === "unassigned") conds.push(isNull(tasks.assigneeId));
    else if (assignee) conds.push(inArray(tasks.id, await taskIdsOfUser(db, assignee)));

    const priority = searchParams.get("priority");
    if (priority && (PRIORITIES as readonly string[]).includes(priority)) conds.push(eq(tasks.priority, priority));

    const q = searchParams.get("q")?.trim();
    if (q) conds.push(or(like(tasks.title, `%${q}%`), like(tasks.description, `%${q}%`))!);

    const rows = await db.query.tasks.findMany({
      where: conds.length ? and(...conds) : undefined,
      with: taskWith,
      orderBy: [asc(tasks.position), asc(tasks.createdAt)],
    });
    return NextResponse.json(await withCommentCounts(rows));
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    requireLeader(actor);
    const { repeat, assigneeId, assigneeIds, ...data } = taskCreateSchema.parse(await req.json());
    const projectId = data.projectId || (await defaultProjectId());
    await assertManageProject(db, actor, projectId);
    const input = { ...data, projectId, assigneeIds: assigneeIds ?? (assigneeId ? [assigneeId] : []) };
    if (input.startDate && input.dueDate && input.startDate > input.dueDate)
      throw new HttpError(400, "La fecha de inicio no puede ser posterior al vencimiento");

    const task = await db.transaction(async (tx) => {
      const id = await createTask(tx, actor.id, input);
      if (repeat) await createRule(tx, actor.id, input, repeat);
      return loadTask(id, tx);
    });

    tasksChanged([task?.id], actor.id);
    return NextResponse.json(task, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}
