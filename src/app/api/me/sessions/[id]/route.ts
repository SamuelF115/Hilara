import { NextResponse } from "next/server";
import { and, eq, like } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, HttpError, notFound, requireActor } from "@/lib/api";
import { currentSessionId } from "@/lib/auth";
import { audit } from "@/lib/audit";

const { sessions } = schema;
type Ctx = { params: Promise<{ id: string }> };

/** Cerrar una sesión concreta (otro dispositivo). */
export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req, { allowPendingPassword: true });
    const { id } = await params;
    if (!/^[0-9a-f]{16}$/.test(id)) throw notFound("Sesión no encontrada");
    const current = await currentSessionId();
    if (current?.startsWith(id)) throw new HttpError(400, "Para cerrar esta sesión usa «Cerrar sesión» en el menú");
    const r = await db
      .delete(sessions)
      .where(and(eq(sessions.userId, actor.id), like(sessions.id, `${id}%`)))
      .returning({ ua: sessions.userAgent });
    if (!r.length) throw notFound("Sesión no encontrada");
    await audit({ actor, action: "SESSION_REVOKED", summary: `${actor.name} cerró una sesión en otro dispositivo`, req });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
