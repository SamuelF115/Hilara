import { NextResponse } from "next/server";
import { and, desc, eq, gt, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, requireActor } from "@/lib/api";
import { currentSessionId } from "@/lib/auth";
import { audit } from "@/lib/audit";

const { sessions } = schema;

/** Mis sesiones abiertas (dispositivos). */
export async function GET(req: Request) {
  try {
    const actor = await requireActor(req, { allowPendingPassword: true });
    const current = await currentSessionId();
    const rows = await db
      .select({
        id: sessions.id,
        userAgent: sessions.userAgent,
        ip: sessions.ip,
        createdAt: sessions.createdAt,
        lastSeenAt: sessions.lastSeenAt,
      })
      .from(sessions)
      .where(and(eq(sessions.userId, actor.id), gt(sessions.expiresAt, new Date())))
      .orderBy(desc(sessions.lastSeenAt));
    // el id real (hash del token) no sale del servidor: se usa un prefijo como referencia
    return NextResponse.json(
      rows.map((r) => ({ ...r, id: r.id.slice(0, 16), current: r.id === current })).sort((a, b) => Number(b.current) - Number(a.current)),
    );
  } catch (err) {
    return handleError(err);
  }
}

/** Cerrar sesión en todos los demás dispositivos. */
export async function DELETE(req: Request) {
  try {
    const actor = await requireActor(req, { allowPendingPassword: true });
    const current = await currentSessionId();
    const r = await db
      .delete(sessions)
      .where(and(eq(sessions.userId, actor.id), ne(sessions.id, current ?? "")))
      .returning({ id: sessions.id });
    await audit({
      actor,
      action: "LOGOUT_ALL",
      summary: `${actor.name} cerró sesión en los demás dispositivos (${r.length})`,
      req,
    });
    return NextResponse.json({ closed: r.length });
  } catch (err) {
    return handleError(err);
  }
}
