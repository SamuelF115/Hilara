import { NextResponse } from "next/server";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, HttpError, projectUpdateSchema, requireActor, requireAdmin } from "@/lib/api";
import { projectsChanged } from "@/lib/live";
import { audit } from "@/lib/audit";
import { isAdminRole } from "@/lib/constants";
import { assertManageProject, defaultProjectId, ensureProjectMembers, validUserIds } from "@/lib/projects";

const P = schema.projects;
const PM = schema.projectMembers;
type Ctx = { params: Promise<{ id: string }> };

/** Editar proyecto: datos, miembros (lista completa), archivar/desarchivar. */
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const data = projectUpdateSchema.parse(await req.json());
    const changes: string[] = [];
    const project = await db.transaction(async (tx) => {
      await assertManageProject(tx, actor, id);
      const before = (await tx.select().from(P).where(eq(P.id, id)).get())!;
      const isDefault = id === (await defaultProjectId(tx));
      const patch: Partial<typeof P.$inferInsert> = {};
      if (data.name !== undefined && data.name !== before.name) {
        const dup = await tx.select({ id: P.id }).from(P).where(and(eq(P.name, data.name), ne(P.id, id), isNull(P.archivedAt))).get();
        if (dup) throw new HttpError(409, `Ya existe un proyecto llamado «${data.name}»`);
        patch.name = data.name;
        changes.push(`nombre: «${before.name}» → «${data.name}»`);
      }
      if (data.color !== undefined) patch.color = data.color;
      if (data.description !== undefined) patch.description = data.description;
      if (data.targetDate !== undefined && data.targetDate !== before.targetDate) {
        patch.targetDate = data.targetDate;
        changes.push(data.targetDate ? `fecha meta ${data.targetDate}` : "sin fecha meta");
      }
      if (data.archived !== undefined && data.archived !== !!before.archivedAt) {
        if (isDefault) throw new HttpError(400, "«General» no se puede archivar");
        patch.archivedAt = data.archived ? new Date() : null;
        changes.push(data.archived ? "archivado" : "desarchivado");
      }
      if (Object.keys(patch).length) await tx.update(P).set(patch).where(eq(P.id, id));

      if (data.memberIds) {
        const wanted = new Set(await validUserIds(tx, data.memberIds));
        // los inactivos que ya estaban se conservan (no se ven en el editor)
        const current = await tx
          .select({ u: PM.userId, off: schema.users.disabledAt })
          .from(PM)
          .innerJoin(schema.users, eq(schema.users.id, PM.userId))
          .where(eq(PM.projectId, id));
        for (const c of current) if (c.off) wanted.add(c.u);
        if (!isAdminRole(actor.role) && !wanted.has(actor.id))
          throw new HttpError(400, "No puedes quitarte a ti mismo del proyecto (pídeselo a un administrador)");
        const remove = current.map((c) => c.u).filter((u) => !wanted.has(u));
        if (remove.length) await tx.delete(PM).where(and(eq(PM.projectId, id), inArray(PM.userId, remove)));
        const added = await ensureProjectMembers(tx, id, [...wanted]);
        if (added.length) changes.push(`agregó a ${added.join(", ")}`);
        if (remove.length) {
          const names = (await tx.select({ n: schema.users.name }).from(schema.users).where(inArray(schema.users.id, remove))).map((r) => r.n);
          changes.push(`quitó a ${names.join(", ")}`);
        }
      }
      return (await tx.select().from(P).where(eq(P.id, id)).get())!;
    });
    if (changes.length)
      await audit({
        actor,
        action: data.archived !== undefined && changes.some((c) => c.endsWith("archivado")) ? "PROJECT_ARCHIVED" : "PROJECT_UPDATED",
        target: { type: "project", id },
        req,
        summary: `editó el proyecto «${project.name}»: ${changes.join("; ")}`,
      });
    projectsChanged(id, actor.id);
    return NextResponse.json(project);
  } catch (err) {
    return handleError(err);
  }
}

/** Borrar proyecto (solo administrador). Sus tareas pasan a «General». */
export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    requireAdmin(actor);
    const { id } = await params;
    const result = await db.transaction(async (tx) => {
      const p = await tx.select().from(P).where(eq(P.id, id)).get();
      if (!p) throw new HttpError(404, "Proyecto no encontrado");
      const def = await defaultProjectId(tx);
      if (id === def) throw new HttpError(400, "«General» no se puede borrar");
      const moved = await tx
        .update(schema.tasks)
        .set({ projectId: def, sprintId: null })
        .where(eq(schema.tasks.projectId, id))
        .returning({ id: schema.tasks.id, deletedAt: schema.tasks.deletedAt });
      const live = moved.filter((m) => !m.deletedAt);
      if (live.length)
        await tx.insert(schema.activities).values(
          live.map((t) => ({ taskId: t.id, actorId: actor.id, type: "UPDATED", message: `pasó a «General» (se borró el proyecto «${p.name}»)` })),
        );
      if (moved.length) {
        const people = await tx
          .select({ u: schema.taskAssignees.userId })
          .from(schema.taskAssignees)
          .where(inArray(schema.taskAssignees.taskId, moved.map((m) => m.id)));
        await ensureProjectMembers(tx, def, people.map((x) => x.u));
      }
      await tx.delete(P).where(eq(P.id, id));
      return { name: p.name, moved: moved.length };
    });
    await audit({
      actor,
      action: "PROJECT_DELETED",
      target: { type: "project", id },
      req,
      summary: `borró el proyecto «${result.name}» (${result.moved} tareas pasaron a «General»)`,
    });
    projectsChanged(id, actor.id);
    return NextResponse.json(result);
  } catch (err) {
    return handleError(err);
  }
}
