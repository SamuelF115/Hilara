import { z } from "zod";
import { and, asc, inArray, isNull, or, sql } from "drizzle-orm";
import { visibleProjectIds } from "@/lib/projects";
import { db, schema } from "@/db";
import { handleError, isLeader, requireActor, taskWith, withCommentCounts } from "@/lib/api";
import { PRIORITY_LABELS, STATUS_LABELS, type Priority, type Status } from "@/lib/constants";
import { addSheet, dayToDate, newBook, stamp, xlsxResponse } from "@/lib/excel";
import { taskIdsOfUser } from "@/lib/tasks";

const T = schema.tasks;
const bodySchema = z.object({ ids: z.array(z.string()).max(5000).optional() });

/** Exporta tareas (las que se ven en el tablero con los filtros actuales) a Excel. */
export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    const { ids } = bodySchema.parse(await req.json().catch(() => ({})));
    const conds = [isNull(T.deletedAt)];
    const mine = (await taskIdsOfUser(db, actor.id)).concat("-");
    if (!isLeader(actor)) conds.push(inArray(T.id, mine));
    else {
      const visible = await visibleProjectIds(db, actor);
      if (visible) conds.push(or(inArray(T.projectId, visible.concat("-")), inArray(T.id, mine))!);
    }
    if (ids) conds.push(inArray(T.id, ids.concat("-")));

    const rows = await withCommentCounts(
      await db.query.tasks.findMany({ where: and(...conds), with: taskWith, orderBy: [asc(T.status), asc(T.position)] }),
    );
    const taskIds = rows.map((r) => r.id);
    const subs = taskIds.length
      ? await db.query.subtasks.findMany({
          where: inArray(schema.subtasks.taskId, taskIds),
          with: { assignee: { columns: { name: true } }, doneBy: { columns: { name: true } } },
          orderBy: [asc(schema.subtasks.taskId), asc(schema.subtasks.position)],
        })
      : [];
    const logged = taskIds.length
      ? await db
          .select({
            subtaskId: schema.timeEntries.subtaskId,
            ms: sql<number>`sum(coalesce(${schema.timeEntries.endedAt}, ${Date.now()}) - ${schema.timeEntries.startedAt})`,
          })
          .from(schema.timeEntries)
          .where(inArray(schema.timeEntries.taskId, taskIds))
          .groupBy(schema.timeEntries.subtaskId)
      : [];
    const lm = new Map(logged.map((l) => [l.subtaskId, Math.round((Number(l.ms) / 3_600_000) * 100) / 100]));
    const titleOf = new Map(rows.map((r) => [r.id, r.title]));

    const wb = newBook();
    addSheet(
      wb,
      "Tareas",
      [
        { header: "Título", key: "title", width: 40 },
        { header: "Proyecto", key: "project", width: 18 },
        { header: "Sprint", key: "sprint", width: 14 },
        { header: "Estado", key: "status", width: 13 },
        { header: "Prioridad", key: "priority", width: 11 },
        { header: "Tamaño", key: "size", width: 8 },
        { header: "Responsables", key: "people", width: 28 },
        { header: "Etiquetas", key: "tags", width: 20 },
        { header: "Inicio", key: "start", width: 13, fmt: "dd/mm/yyyy" },
        { header: "Vencimiento", key: "due", width: 13, fmt: "dd/mm/yyyy" },
        { header: "Subtareas hechas", key: "subsDone", width: 10 },
        { header: "Subtareas total", key: "subs", width: 10 },
        { header: "Horas estimadas", key: "est", width: 10, fmt: "0.0" },
        { header: "Horas reales", key: "real", width: 10, fmt: "0.0" },
        { header: "Depende de", key: "deps", width: 26 },
        { header: "Creada por", key: "by", width: 16 },
        { header: "Creada", key: "created", width: 17, fmt: "dd/mm/yyyy hh:mm" },
        { header: "Iniciada", key: "started", width: 17, fmt: "dd/mm/yyyy hh:mm" },
        { header: "Completada", key: "completed", width: 17, fmt: "dd/mm/yyyy hh:mm" },
        { header: "Comentarios", key: "comments", width: 11 },
        { header: "Adjuntos", key: "files", width: 9 },
        { header: "Descripción", key: "desc", width: 60 },
      ],
      rows.map((t) => ({
        title: t.title,
        project: t.project?.name ?? "",
        sprint: t.sprint?.name ?? "",
        status: STATUS_LABELS[t.status as Status] ?? t.status,
        priority: PRIORITY_LABELS[t.priority as Priority] ?? t.priority,
        size: t.size ?? "",
        people: t.assignees.map((u) => u.name).join(", "),
        tags: t.tags.map((x) => x.name).join(", "),
        start: dayToDate(t.startDate),
        due: dayToDate(t.dueDate),
        subsDone: t._count.subtasksDone,
        subs: t._count.subtasks,
        est: t.hours.estimate || null,
        real: t.hours.logged || null,
        deps: t.dependsOn.map((d) => d.title).join(", "),
        by: t.createdBy?.name ?? "",
        created: t.createdAt,
        started: t.startedAt,
        completed: t.completedAt,
        comments: t._count.comments,
        files: t._count.attachments,
        desc: t.description.slice(0, 32000),
      })),
    );
    addSheet(
      wb,
      "Subtareas",
      [
        { header: "Tarea", key: "task", width: 36 },
        { header: "#", key: "n", width: 5 },
        { header: "Subtarea", key: "title", width: 40 },
        { header: "Hecha", key: "done", width: 8 },
        { header: "Responsable", key: "who", width: 18 },
        { header: "Hecha por", key: "doneBy", width: 18 },
        { header: "Fecha límite", key: "due", width: 13, fmt: "dd/mm/yyyy" },
        { header: "Horas estimadas", key: "est", width: 10, fmt: "0.0" },
        { header: "Horas reales", key: "real", width: 10, fmt: "0.0" },
        { header: "Hecha el", key: "doneAt", width: 17, fmt: "dd/mm/yyyy hh:mm" },
      ],
      subs.map((s, i, arr) => ({
        task: titleOf.get(s.taskId),
        n: arr.slice(0, i + 1).filter((x) => x.taskId === s.taskId).length,
        title: s.title,
        done: s.done ? "Sí" : "No",
        who: s.assignee?.name ?? "Cualquiera",
        doneBy: s.doneBy?.name ?? "",
        due: dayToDate(s.dueDate),
        est: s.estimateHours,
        real: lm.get(s.id) ?? null,
        doneAt: s.doneAt,
      })),
    );
    return xlsxResponse(wb, `tareas-${stamp()}.xlsx`);
  } catch (err) {
    return handleError(err);
  }
}

