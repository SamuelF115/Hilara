import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, HttpError, notFound, requireActor, requireAdmin } from "@/lib/api";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

/** Administrador: cierra todas las sesiones de una persona (p. ej. perdió el celular). */
export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    requireAdmin(actor);
    const { id } = await params;
    if (id === actor.id) throw new HttpError(400, "Para tus propias sesiones usa Mi perfil → Sesiones activas");
    const u = await db.query.users.findFirst({ where: eq(schema.users.id, id), columns: { name: true } });
    if (!u) throw notFound("Usuario no encontrado");
    const r = await db.delete(schema.sessions).where(eq(schema.sessions.userId, id)).returning({ id: schema.sessions.id });
    await audit({
      actor,
      action: "USER_SESSIONS_CLOSED",
      summary: `cerró todas las sesiones de ${u.name} (${r.length})`,
      target: { type: "user", id },
      req,
    });
    return NextResponse.json({ closed: r.length });
  } catch (err) {
    return handleError(err);
  }
}
