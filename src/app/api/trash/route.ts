import { NextResponse } from "next/server";
import { desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, publicUser, requireActor, requireAdmin, requireLeader } from "@/lib/api";
import { audit } from "@/lib/audit";
import { TRASH_DAYS } from "@/lib/constants";
import { purgeExpired, purgeTask } from "@/lib/trash";

const T = schema.tasks;

/** Tareas en la papelera (líder). */
export async function GET(req: Request) {
  try {
    requireLeader(await requireActor(req));
    await purgeExpired();
    const rows = await db.query.tasks.findMany({
      where: isNotNull(T.deletedAt),
      columns: { id: true, title: true, status: true, deletedAt: true, priority: true },
      with: { createdBy: publicUser },
      orderBy: [desc(T.deletedAt)],
      limit: 300,
    });
    const ids = rows.map((r) => r.id);
    const [who, subs] = ids.length
      ? await Promise.all([
          db
            .select({ id: T.id, name: schema.users.name })
            .from(T)
            .innerJoin(schema.users, eq(schema.users.id, T.deletedById))
            .where(inArray(T.id, ids)),
          db
            .select({ taskId: schema.subtasks.taskId, n: sql<number>`count(*)` })
            .from(schema.subtasks)
            .where(inArray(schema.subtasks.taskId, ids))
            .groupBy(schema.subtasks.taskId),
        ])
      : [[], []];
    const byWho = new Map(who.map((w) => [w.id, w.name]));
    const nSubs = new Map(subs.map((s) => [s.taskId, Number(s.n)]));
    return NextResponse.json({
      days: TRASH_DAYS,
      items: rows.map((r) => ({
        ...r,
        deletedBy: byWho.get(r.id) ?? null,
        subtasks: nSubs.get(r.id) ?? 0,
        purgeAt: new Date(r.deletedAt!.getTime() + TRASH_DAYS * 86_400_000),
      })),
    });
  } catch (err) {
    return handleError(err);
  }
}

/** Vaciar la papelera (solo administrador). */
export async function DELETE(req: Request) {
  try {
    const actor = await requireActor(req);
    requireAdmin(actor);
    const rows = await db.select({ id: T.id }).from(T).where(isNotNull(T.deletedAt));
    for (const r of rows) await purgeTask(r.id);
    await audit({ actor, action: "TASK_PURGED", req, summary: `vació la papelera (${rows.length} tareas borradas definitivamente)` });
    return NextResponse.json({ purged: rows.length });
  } catch (err) {
    return handleError(err);
  }
}
