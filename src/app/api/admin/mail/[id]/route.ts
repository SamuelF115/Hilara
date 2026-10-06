import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, notFound, requireActor, requireAdmin } from "@/lib/api";

type Ctx = { params: Promise<{ id: string }> };

/** Vista previa del correo (HTML aislado: sin scripts). */
export async function GET(req: Request, { params }: Ctx) {
  try {
    requireAdmin(await requireActor(req));
    const { id } = await params;
    const m = await db.select({ html: schema.emailOutbox.html }).from(schema.emailOutbox).where(eq(schema.emailOutbox.id, id)).get();
    if (!m) throw notFound("Correo no encontrado");
    return new NextResponse(m.html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": "default-src 'none'; img-src * data:; style-src 'unsafe-inline'; sandbox",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return handleError(err);
  }
}
