import "server-only";
import { notify } from "./notify";
import { projectLeaderIds } from "./projects";
import { and, count, eq } from "drizzle-orm";
import { schema, type DB, type Tx } from "@/db";
import { STATUS_LABELS, type Status } from "./constants";
import { nextPosition, notFound, statusTimestamps } from "./api";

const { tasks, subtasks, activities } = schema;
type Conn = DB | Tx;

/**
 * Regla de progreso de una tarea principal según sus subtareas:
 *  - ninguna marcada        → Por hacer
 *  - al menos una marcada   → En curso
 *  - todas marcadas         → En revisión (espera aprobación del líder)
 *  - "Hecho" solo lo pone el líder al aprobar.
 * Sin subtareas, el estado no se deriva (se usa «Enviar a revisión»).
 */
export function deriveStatus(total: number, done: number, current: Status): Status {
  if (total === 0) return current;
  if (done === 0) return "TODO";
  if (done < total) return "IN_PROGRESS";
  return current === "DONE" ? "DONE" : "REVIEW";
}

export async function subtaskCounts(conn: Conn, taskId: string) {
  const [all] = await conn.select({ n: count() }).from(subtasks).where(eq(subtasks.taskId, taskId));
  const [done] = await conn
    .select({ n: count() })
    .from(subtasks)
    .where(and(eq(subtasks.taskId, taskId), eq(subtasks.done, true)));
  return { total: all.n, done: done.n };
}

/** Cambia el estado (con marcas de tiempo, posición al final de la columna y registro en el historial). */
export async function setStatus(
  conn: Conn,
  task: { id: string; status: string; startedAt: Date | null; completedAt: Date | null },
  to: Status,
  actorId: string | null,
  message?: string,
  extra: { reviewNote?: string | null } = {},
) {
  if (task.status === to && extra.reviewNote === undefined) return;
  if (task.status !== to) {
    await conn
      .update(tasks)
      .set({ status: to, position: await nextPosition(to, conn), ...statusTimestamps(task, to), ...extra })
      .where(eq(tasks.id, task.id));
    await conn.insert(activities).values({
      taskId: task.id,
      actorId,
      type: "MOVED",
      message: message ?? `pasó de ${STATUS_LABELS[task.status as Status]} a ${STATUS_LABELS[to]}`,
      fromStatus: task.status,
      toStatus: to,
    });
    if (to === "REVIEW") {
      const t = await conn.query.tasks.findFirst({ where: eq(tasks.id, task.id), columns: { title: true, projectId: true } });
      await notify(conn, (await projectLeaderIds(conn, t?.projectId ?? null)).filter((u) => u !== actorId), {
        type: "REVIEW",
        taskId: task.id,
        actorId,
        message: `«${t?.title ?? "Tarea"}» está lista para revisión`,
      });
    }
  } else {
    await conn.update(tasks).set(extra).where(eq(tasks.id, task.id));
  }
}

/** Recalcula el estado de la tarea a partir de sus subtareas. Devuelve el estado resultante. */
export async function recomputeStatus(conn: Conn, taskId: string, actorId: string | null): Promise<Status> {
  const task = await conn.query.tasks.findFirst({ where: eq(tasks.id, taskId) });
  if (!task) throw notFound("Tarea no encontrada");
  const { total, done } = await subtaskCounts(conn, taskId);
  const current = task.status as Status;
  const next = deriveStatus(total, done, current);
  if (next !== current) {
    const msg =
      next === "REVIEW"
        ? "— todas las subtareas completas: pasa a revisión"
        : next === "IN_PROGRESS" && current === "TODO"
          ? "empezó la tarea (primera subtarea completada)"
          : next === "IN_PROGRESS" && current === "DONE"
            ? "reabrió la tarea (subtarea pendiente)"
            : undefined;
    await setStatus(conn, task, next, actorId, msg);
  }
  return next;
}
