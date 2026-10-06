import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, notFound, requireActor, requireAdmin } from "@/lib/api";
import { audit } from "@/lib/audit";
import { destroyUserSessions, generateTempPassword, hashPassword } from "@/lib/auth";

const { users } = schema;
type Ctx = { params: Promise<{ id: string }> };

/** Líder genera una nueva contraseña temporal; se cierran las sesiones abiertas del usuario. */
export async function POST(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    requireAdmin(actor);
    const { id } = await params;
    const tempPassword = generateTempPassword();
    const [u] = await db
      .update(users)
      .set({ passwordHash: await hashPassword(tempPassword), mustChangePassword: true })
      .where(eq(users.id, id))
      .returning({ id: users.id, name: users.name });
    if (!u) throw notFound("Usuario no encontrado");
    await destroyUserSessions(id);
    await audit({ actor, action: "PASSWORD_RESET", target: { type: "user", id }, req, summary: `restableció la contraseña de ${u.name}` });
    return NextResponse.json({ tempPassword });
  } catch (err) {
    return handleError(err);
  }
}
