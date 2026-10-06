import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, notFound, requireActor } from "@/lib/api";
import { getFile } from "@/lib/storage";

type Ctx = { params: Promise<{ id: string }> };

/** Foto de perfil de un compañero (solo con sesión iniciada). */
export async function GET(req: Request, { params }: Ctx) {
  try {
    await requireActor(req, { allowPendingPassword: true });
    const { id } = await params;
    const u = await db.query.users.findFirst({ where: eq(schema.users.id, id), columns: { avatarKey: true } });
    if (!u?.avatarKey) throw notFound("Sin foto");
    const data = await getFile(u.avatarKey).catch(() => {
      throw notFound("Sin foto");
    });
    const type = data[0] === 0x89 ? "image/png" : data[0] === 0xff ? "image/jpeg" : "image/webp";
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": type,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        // la URL lleva ?v=fecha: cuando cambia la foto, cambia la URL
        "Cache-Control": "private, max-age=604800, immutable",
      },
    });
  } catch (err) {
    return handleError(err);
  }
}
