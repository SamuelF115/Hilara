import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { assertPasswordPolicy, assertSameOrigin, handleError, HttpError, passwordSchema } from "@/lib/api";
import { audit, clientIp } from "@/lib/audit";
import { createSession, destroyUserSessions, hashPassword } from "@/lib/auth";
import { findReset, markResetUsed } from "@/lib/resets";

const bodySchema = z.object({ token: z.string().min(10).max(100), password: passwordSchema });

/** Guarda la contraseña nueva con un enlace válido, cierra las demás sesiones y entra. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const { token, password } = bodySchema.parse(await req.json());
    const r = await findReset(token);
    if (!r) throw new HttpError(400, "El enlace no es válido o ya venció. Pide uno nuevo.");
    assertPasswordPolicy(password, { name: r.name, email: r.email });
    const ok = await db.transaction(async (tx) => {
      if (!(await markResetUsed(tx, r.id))) return false;
      await tx
        .update(schema.users)
        .set({ passwordHash: await hashPassword(password), mustChangePassword: false, lastLoginAt: new Date() })
        .where(eq(schema.users.id, r.userId));
      return true;
    });
    if (!ok) throw new HttpError(400, "El enlace ya se usó. Pide uno nuevo.");
    await destroyUserSessions(r.userId);
    await createSession(r.userId, { userAgent: req.headers.get("user-agent"), ip: clientIp(req) });
    await audit({
      actor: { id: r.userId, name: r.name },
      action: "PASSWORD_CHANGED",
      target: { type: "user", id: r.userId },
      req,
      summary: `${r.name} creó una contraseña nueva con el enlace del correo`,
    });
    return NextResponse.json({ ok: true, redirect: r.role === "ADMIN" || r.role === "LEADER" ? "/" : "/mis-tareas" });
  } catch (err) {
    return handleError(err);
  }
}
