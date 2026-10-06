import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, HttpError, isAdmin, notFound, requireActor } from "@/lib/api";

const F = schema.savedFilters;
type Ctx = { params: Promise<{ id: string }> };

/** Borrar: quien lo creó (o un administrador si es compartido). */
export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const f = await db.select().from(F).where(eq(F.id, id)).get();
    if (!f || (f.userId !== actor.id && !f.shared)) throw notFound("Filtro no encontrado");
    if (f.userId !== actor.id && !isAdmin(actor)) throw new HttpError(403, "Solo quien lo creó puede borrarlo");
    await db.delete(F).where(eq(F.id, id));
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return handleError(err);
  }
}
