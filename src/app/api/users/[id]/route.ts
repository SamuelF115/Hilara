import { deleteFile } from "@/lib/storage";
import { setAssignees } from "@/lib/tasks";
import { NextResponse } from "next/server";
import { z } from "zod";
import { and, count, eq, isNull, ne } from "drizzle-orm";
import { db, schema, type DB, type Tx } from "@/db";
import { handleError, HttpError, notFound, requireActor, requireAdmin, requireLeader, userSchema } from "@/lib/api";
import { audit } from "@/lib/audit";
import { ROLE_LABELS, type Role } from "@/lib/constants";

const { users, tasks, comments, activities, sessions } = schema;
type Ctx = { params: Promise<{ id: string }> };

/** Evita quedarse sin administradores (nadie podría gestionar el equipo). */
async function assertOtherAdmin(conn: DB | Tx, id: string) {
  const target = await conn.query.users.findFirst({ where: eq(users.id, id), columns: { role: true } });
  if (target?.role !== "ADMIN") return;
  const [{ n }] = await conn
    .select({ n: count() })
    .from(users)
    .where(and(eq(users.role, "ADMIN"), ne(users.id, id), isNull(users.disabledAt)));
  if (n === 0) throw new HttpError(400, "Debe quedar al menos un administrador activo en el equipo");
}

const capacitySchema = z.number().min(0).max(80).nullable().optional();

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const body = await req.json();
    const data = userSchema.partial().parse(body);
    const active = z.boolean().optional().parse(body?.active);
    const weeklyHours = capacitySchema.parse(body?.weeklyHours);
    const before = await db.query.users.findFirst({ where: eq(users.id, id) });
    if (!before) throw notFound("Usuario no encontrado");

    // Capacidad (horas/semana): la puede ajustar un líder; todo lo demás, solo un administrador
    const onlyCapacity = weeklyHours !== undefined && Object.keys(data).length === 0 && active === undefined;
    if (onlyCapacity) requireLeader(actor);
    else requireAdmin(actor);
    if (data.role && data.role !== "ADMIN") await assertOtherAdmin(db, id);
    if (data.role && id === actor.id && data.role !== before.role)
      throw new HttpError(400, "No puedes cambiar tu propio rol (pídeselo a otro administrador)");

    // Desactivar / reactivar: conserva historial y métricas; corta el acceso
    const patch: Partial<typeof users.$inferInsert> = { ...data };
    if (weeklyHours !== undefined) patch.weeklyHours = weeklyHours;
    if (active !== undefined) {
      if (id === actor.id) throw new HttpError(400, "No puedes desactivar tu propia cuenta");
      if (!active) await assertOtherAdmin(db, id);
      patch.disabledAt = active ? null : new Date();
    }
    const [user] = await db.update(users).set(patch).where(eq(users.id, id)).returning({
      id: users.id,
      name: users.name,
      email: users.email,
      color: users.color,
      role: users.role,
    });
    if (!user) throw notFound("Usuario no encontrado");
    if (active === false) await db.delete(sessions).where(eq(sessions.userId, id));

    // auditoría
    const t = { type: "user", id };
    if (data.role && data.role !== before.role)
      await audit({ actor, action: "USER_ROLE", target: t, req, summary: `cambió el rol de ${before.name}: ${ROLE_LABELS[before.role as Role] ?? before.role} → ${ROLE_LABELS[data.role]}` });
    if (active === false) await audit({ actor, action: "USER_DISABLED", target: t, req, summary: `desactivó a ${before.name}` });
    if (active === true) await audit({ actor, action: "USER_ENABLED", target: t, req, summary: `reactivó a ${before.name}` });
    const changed = (["name", "email", "color"] as const).filter((k) => data[k] !== undefined && data[k] !== before[k]);
    if (changed.length)
      await audit({
        actor, action: "USER_UPDATED", target: t, req,
        summary: `editó a ${before.name} (${changed.map((k) => ({ name: "nombre", email: "email", color: "color" })[k]).join(", ")})`,
        details: Object.fromEntries(changed.map((k) => [k, { antes: before[k], ahora: data[k] }])),
      });
    if (weeklyHours !== undefined && weeklyHours !== before.weeklyHours)
      await audit({ actor, action: "CAPACITY", target: t, req, summary: `ajustó la capacidad de ${before.name} a ${weeklyHours ?? 40} h/semana` });
    return NextResponse.json(user);
  } catch (err) {
    return handleError(err);
  }
}

/** Borra el usuario; sus tareas quedan sin asignar y su historial queda anónimo. */
export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    requireAdmin(actor);
    const { id } = await params;
    if (id === actor.id) throw new HttpError(400, "No puedes eliminar tu propia cuenta");
    const victim = await db.query.users.findFirst({ where: eq(users.id, id), columns: { name: true, email: true } });
    const deleted = await db.transaction(async (tx) => {
      await assertOtherAdmin(tx, id);
      await tx.delete(sessions).where(eq(sessions.userId, id));
      // sale de todas sus tareas (sus subtareas quedan sin dueño)
      const S = schema;
      const mine = await tx.select({ t: S.taskAssignees.taskId }).from(S.taskAssignees).where(eq(S.taskAssignees.userId, id));
      for (const { t } of mine) {
        const rest = (await tx.select({ u: S.taskAssignees.userId }).from(S.taskAssignees).where(eq(S.taskAssignees.taskId, t)))
          .map((r) => r.u)
          .filter((u) => u !== id);
        await setAssignees(tx, t, rest);
      }
      await tx.update(tasks).set({ assigneeId: null }).where(eq(tasks.assigneeId, id));
      await tx.update(S.subtasks).set({ assigneeId: null }).where(eq(S.subtasks.assigneeId, id));
      await tx.update(S.subtasks).set({ doneById: null }).where(eq(S.subtasks.doneById, id));
      await tx.delete(S.timeEntries).where(eq(S.timeEntries.userId, id));
      await tx.update(S.attachments).set({ uploaderId: null }).where(eq(S.attachments.uploaderId, id));
      await tx.update(S.taskTemplates).set({ createdById: null }).where(eq(S.taskTemplates.createdById, id));
      await tx.update(S.recurringRules).set({ createdById: null }).where(eq(S.recurringRules.createdById, id));
      await tx.update(tasks).set({ createdById: null }).where(eq(tasks.createdById, id));
      await tx.update(comments).set({ authorId: null }).where(eq(comments.authorId, id));
      await tx.update(activities).set({ actorId: null }).where(eq(activities.actorId, id));
      await tx.delete(S.notifications).where(eq(S.notifications.userId, id));
      await tx.update(S.notifications).set({ actorId: null }).where(eq(S.notifications.actorId, id));
      return tx.delete(users).where(eq(users.id, id)).returning({ id: users.id, avatarKey: users.avatarKey });
    });
    if (deleted.length === 0) throw notFound("Usuario no encontrado");
    if (deleted[0].avatarKey) await deleteFile(deleted[0].avatarKey).catch(() => {});
    await audit({ actor, action: "USER_DELETED", target: { type: "user", id }, req, summary: `eliminó a ${victim?.name} (${victim?.email})` });
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return handleError(err);
  }
}
