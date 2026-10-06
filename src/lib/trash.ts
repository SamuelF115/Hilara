import "server-only";
import { and, eq, isNotNull, lt } from "drizzle-orm";
import { db, schema } from "@/db";
import { TRASH_DAYS } from "./constants";
import { deleteKeys, storageKeysOf } from "./attachments";
import { deleteTaskDeep } from "./tasks";

/** Borra definitivamente una tarea de la papelera (con sus archivos). */
export async function purgeTask(id: string) {
  const { keys, deleted } = await db.transaction(async (tx) => {
    const keys = await storageKeysOf(tx, { taskId: id });
    // las notificaciones que apuntan a la tarea se borran con ella
    await tx.delete(schema.notifications).where(eq(schema.notifications.taskId, id));
    return { keys, deleted: await deleteTaskDeep(tx, id) };
  });
  await deleteKeys(keys);
  return deleted.length > 0;
}

let lastPurge = 0;
/** Borra lo que lleva más de TRASH_DAYS días en la papelera (como mucho una vez por hora). */
export async function purgeExpired(force = false) {
  if (!force && Date.now() - lastPurge < 3_600_000) return 0;
  lastPurge = Date.now();
  const T = schema.tasks;
  const old = await db
    .select({ id: T.id })
    .from(T)
    .where(and(isNotNull(T.deletedAt), lt(T.deletedAt, new Date(Date.now() - TRASH_DAYS * 86_400_000))));
  for (const t of old) await purgeTask(t.id);
  return old.length;
}
