import { assigneeIdsOf, isTaskMember } from "@/lib/tasks";
import { mentionedIds, notify, plainMentions } from "@/lib/notify";
import { projectLeaderIds, taskAccess } from "@/lib/projects";
import { NextResponse } from "next/server";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { commentSchema, requireActor, handleError, HttpError, isLeader, notFound, publicUser } from "@/lib/api";
import { tasksChanged } from "@/lib/live";
import { MEMBERS_CAN_COMMENT } from "@/lib/constants";

const { tasks, comments, activities } = schema;
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    await taskAccess(db, actor, id);
    const rows = await db.query.comments.findMany({
      where: eq(comments.taskId, id),
      with: { author: publicUser },
      orderBy: asc(comments.createdAt),
    });
    return NextResponse.json(rows);
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request, { params }: Ctx) {
  try {
    const { id } = await params;
    const { body } = commentSchema.parse(await req.json());
    const actor = await requireActor(req);

    const comment = await db.transaction(async (tx) => {
      const { task, manage } = await taskAccess(tx, actor, id);
      const canComment = manage || (MEMBERS_CAN_COMMENT && (await isTaskMember(tx, id, actor.id)));
      if (!canComment) throw new HttpError(403, "Solo un líder puede comentar");
      const [c] = await tx.insert(comments).values({ taskId: id, body, authorId: actor.id }).returning({ id: comments.id });
      await tx.insert(activities).values({ taskId: id, actorId: actor.id, type: "COMMENTED", message: "comentó" });
      // menciones: solo cuentan personas que pueden ver la tarea (líderes y responsables)
      const mentioned = mentionedIds(body);
      if (mentioned.length) {
        const allowed = new Set([...(await projectLeaderIds(tx, task.projectId)), ...(await assigneeIdsOf(tx, id))]);
        const snippet = plainMentions(body).replace(/\s+/g, " ").slice(0, 120);
        await notify(
          tx,
          mentioned.filter((m) => allowed.has(m)),
          { type: "MENTION", taskId: id, actorId: actor.id, message: `te mencionó en «${task.title}»: ${snippet}` },
          { detail: plainMentions(body).slice(0, 1500) },
        );
      }
      return tx.query.comments.findFirst({ where: eq(comments.id, c.id), with: { author: publicUser } });
    });
    tasksChanged([id], actor.id);
    return NextResponse.json(comment, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}
