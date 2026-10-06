import { assigneeIdsOf, isTaskMember } from "@/lib/tasks";
import { leaderIds, mentionedIds, notify, plainMentions } from "@/lib/notify";
import { NextResponse } from "next/server";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { commentSchema, requireActor, handleError, HttpError, isLeader, notFound, publicUser } from "@/lib/api";
import { MEMBERS_CAN_COMMENT } from "@/lib/constants";

const { tasks, comments, activities } = schema;
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const task = await db.query.tasks.findFirst({ where: and(eq(tasks.id, id), isNull(tasks.deletedAt)), columns: { id: true } });
    if (!task || (!isLeader(actor) && !(await isTaskMember(db, id, actor.id)))) throw notFound("Tarea no encontrada");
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
      const task = await tx.query.tasks.findFirst({ where: and(eq(tasks.id, id), isNull(tasks.deletedAt)), columns: { id: true, title: true } });
      if (!task) throw notFound("Tarea no encontrada");
      const canComment = isLeader(actor) || (MEMBERS_CAN_COMMENT && (await isTaskMember(tx, id, actor.id)));
      if (!canComment) throw new HttpError(403, "Solo un líder puede comentar");
      const [c] = await tx.insert(comments).values({ taskId: id, body, authorId: actor.id }).returning({ id: comments.id });
      await tx.insert(activities).values({ taskId: id, actorId: actor.id, type: "COMMENTED", message: "comentó" });
      // menciones: solo cuentan personas que pueden ver la tarea (líderes y responsables)
      const mentioned = mentionedIds(body);
      if (mentioned.length) {
        const allowed = new Set([...(await leaderIds(tx)), ...(await assigneeIdsOf(tx, id))]);
        const snippet = plainMentions(body).replace(/\s+/g, " ").slice(0, 120);
        await notify(
          tx,
          mentioned.filter((m) => allowed.has(m)),
          { type: "MENTION", taskId: id, actorId: actor.id, message: `te mencionó en «${task.title}»: ${snippet}` },
        );
      }
      return tx.query.comments.findFirst({ where: eq(comments.id, c.id), with: { author: publicUser } });
    });
    return NextResponse.json(comment, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}
