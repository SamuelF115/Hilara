import { NextResponse } from "next/server";
import { and, desc, eq, inArray, isNull, like, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, isLeader, requireActor } from "@/lib/api";
import { plainMentions } from "@/lib/notify";
import { visibleProjectIds, visibleTasksWhere } from "@/lib/projects";

const T = schema.tasks;
const LIMIT = 8;

/** «%texto%» escapando los comodines de LIKE */
const pat = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const likeEsc = (col: Parameters<typeof like>[0], p: string) => sql`${col} like ${p} escape '\\'`;

function snippet(text: string, q: string, len = 110) {
  const plain = plainMentions(text).replace(/\s+/g, " ").trim();
  const i = plain.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0 || plain.length <= len) return plain.slice(0, len);
  const start = Math.max(0, i - 40);
  return (start ? "…" : "") + plain.slice(start, start + len) + (start + len < plain.length ? "…" : "");
}

/** Búsqueda global (Ctrl+K): tareas, subtareas, comentarios, archivos, proyectos y personas. Respeta lo que cada quien puede ver. */
export async function GET(req: Request) {
  try {
    const actor = await requireActor(req);
    const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 100);
    if (q.length < 2) return NextResponse.json({ q, tasks: [], subtasks: [], comments: [], files: [], projects: [], people: [] });
    const p = pat(q);
    const canSee = and(isNull(T.deletedAt), visibleTasksWhere(actor));
    const taskCols = { id: T.id, title: T.title, status: T.status, projectId: T.projectId };

    const [tasks, subtasks, comments, files, projectRows, people] = await Promise.all([
      db
        .select({ ...taskCols, description: T.description })
        .from(T)
        .where(and(canSee, or(likeEsc(T.title, p), likeEsc(T.description, p))))
        // primero las que coinciden en el título y las abiertas
        .orderBy(sql`case when ${T.title} like ${p} escape '\\' then 0 else 1 end`, sql`case when ${T.status} = 'DONE' then 1 else 0 end`, desc(T.createdAt))
        .limit(LIMIT),
      db
        .select({ id: schema.subtasks.id, title: schema.subtasks.title, done: schema.subtasks.done, taskId: T.id, taskTitle: T.title })
        .from(schema.subtasks)
        .innerJoin(T, eq(T.id, schema.subtasks.taskId))
        .where(and(canSee, likeEsc(schema.subtasks.title, p)))
        .limit(LIMIT),
      db
        .select({
          id: schema.comments.id,
          body: schema.comments.body,
          createdAt: schema.comments.createdAt,
          author: schema.users.name,
          taskId: T.id,
          taskTitle: T.title,
        })
        .from(schema.comments)
        .innerJoin(T, eq(T.id, schema.comments.taskId))
        .leftJoin(schema.users, eq(schema.users.id, schema.comments.authorId))
        .where(and(canSee, likeEsc(schema.comments.body, p)))
        .orderBy(desc(schema.comments.createdAt))
        .limit(LIMIT),
      db
        .select({ id: schema.attachments.id, fileName: schema.attachments.fileName, mimeType: schema.attachments.mimeType, taskId: T.id, taskTitle: T.title })
        .from(schema.attachments)
        .innerJoin(T, eq(T.id, schema.attachments.taskId))
        .where(and(canSee, likeEsc(schema.attachments.fileName, p)))
        .orderBy(desc(schema.attachments.createdAt))
        .limit(LIMIT),
      (async () => {
        const visible = isLeader(actor)
          ? await visibleProjectIds(db, actor)
          : (await db.select({ id: schema.projectMembers.projectId }).from(schema.projectMembers).where(eq(schema.projectMembers.userId, actor.id))).map((r) => r.id);
        return db
          .select({ id: schema.projects.id, name: schema.projects.name, color: schema.projects.color, archivedAt: schema.projects.archivedAt })
          .from(schema.projects)
          .where(and(likeEsc(schema.projects.name, p), visible ? inArray(schema.projects.id, visible.concat("-")) : undefined))
          .limit(LIMIT);
      })(),
      isLeader(actor)
        ? db
            .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, color: schema.users.color, role: schema.users.role, avatarUpdatedAt: schema.users.avatarUpdatedAt })
            .from(schema.users)
            .where(and(isNull(schema.users.disabledAt), or(likeEsc(schema.users.name, p), likeEsc(schema.users.email, p))))
            .limit(LIMIT)
        : Promise.resolve([]),
    ]);

    // proyecto de cada tarea (nombre y color) para mostrarlo en la lista
    const pids = [...new Set(tasks.map((t) => t.projectId).filter(Boolean))] as string[];
    const projs = pids.length
      ? await db.select({ id: schema.projects.id, name: schema.projects.name, color: schema.projects.color }).from(schema.projects).where(inArray(schema.projects.id, pids))
      : [];
    const pm = new Map(projs.map((x) => [x.id, x]));

    return NextResponse.json({
      q,
      tasks: tasks.map(({ description, projectId, ...t }) => ({
        ...t,
        project: projectId ? pm.get(projectId) ?? null : null,
        snippet: t.title.toLowerCase().includes(q.toLowerCase()) ? null : snippet(description, q),
      })),
      subtasks,
      comments: comments.map(({ body, ...c }) => ({ ...c, snippet: snippet(body, q) })),
      files,
      projects: projectRows,
      people: people.map((u) => ({ ...u, avatarUpdatedAt: u.avatarUpdatedAt?.toISOString() ?? null })),
    });
  } catch (err) {
    return handleError(err);
  }
}
