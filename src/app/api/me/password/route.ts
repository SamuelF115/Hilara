import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { audit } from "@/lib/audit";
import { assertPasswordPolicy, changePasswordSchema, handleError, HttpError, requireActor } from "@/lib/api";
import { destroyUserSessions, hashPassword, verifyPassword } from "@/lib/auth";

const { users } = schema;

export async function POST(req: Request) {
  try {
    const actor = await requireActor(req, { allowPendingPassword: true });
    const { currentPassword, newPassword } = changePasswordSchema.parse(await req.json());

    const row = await db.query.users.findFirst({ where: eq(users.id, actor.id), columns: { passwordHash: true } });
    if (!(await verifyPassword(currentPassword, row?.passwordHash ?? null))) {
      throw new HttpError(400, "La contraseña actual no es correcta");
    }
    if (currentPassword === newPassword) throw new HttpError(400, "La nueva contraseña debe ser distinta de la actual");
    assertPasswordPolicy(newPassword, { name: actor.name, email: actor.email });

    await db
      .update(users)
      .set({ passwordHash: await hashPassword(newPassword), mustChangePassword: false })
      .where(eq(users.id, actor.id));
    // cierra otras sesiones abiertas (otros dispositivos)
    await destroyUserSessions(actor.id, true);
    await audit({ actor, action: "PASSWORD_CHANGED", summary: `${actor.name} cambió su contraseña`, req });

    return NextResponse.json({ ok: true, redirect: actor.role === "LEADER" || actor.role === "ADMIN" ? "/" : "/mis-tareas" });
  } catch (err) {
    return handleError(err);
  }
}
