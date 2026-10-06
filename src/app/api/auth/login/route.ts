import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { audit, clientIp } from "@/lib/audit";
import { assertSameOrigin, handleError, HttpError, loginSchema } from "@/lib/api";
import {
  clearFailedLogins,
  createSession,
  loginRateLimited,
  registerFailedLogin,
  verifyPassword,
} from "@/lib/auth";

const { users } = schema;


export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const { email, password } = loginSchema.parse(await req.json());
    const ip = clientIp(req) ?? "local";
    if (loginRateLimited(ip, email)) {
      throw new HttpError(429, "Demasiados intentos. Espera 15 minutos e inténtalo de nuevo.");
    }

    const user = await db.query.users.findFirst({ where: eq(users.email, email) });
    const ok = await verifyPassword(password, user?.passwordHash ?? null);
    if (!user || !ok) {
      registerFailedLogin(ip, email);
      await audit({
        actor: user ? { id: user.id, name: user.name } : null,
        action: "LOGIN_FAILED",
        summary: `Intento de ingreso fallido con ${email}`,
        target: user ? { type: "user", id: user.id } : null,
        req,
      });
      // mensaje genérico: no revelar si el email existe
      throw new HttpError(401, "Email o contraseña incorrectos");
    }

    clearFailedLogins(ip, email);
    if (user.disabledAt) throw new HttpError(403, "Tu cuenta está desactivada. Habla con tu líder.");
    await createSession(user.id, { userAgent: req.headers.get("user-agent"), ip });
    await audit({ actor: { id: user.id, name: user.name }, action: "LOGIN", summary: `${user.name} inició sesión`, req });
    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));

    return NextResponse.json({
      role: user.role,
      mustChangePassword: user.mustChangePassword,
      redirect: user.mustChangePassword ? "/cambiar-clave" : user.role === "LEADER" || user.role === "ADMIN" ? "/" : "/mis-tareas",
    });
  } catch (err) {
    return handleError(err);
  }
}
