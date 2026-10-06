import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { assertPasswordPolicy, assertSameOrigin, handleError, HttpError, setupSchema } from "@/lib/api";
import { createSession, hasAnyAccount, hashPassword } from "@/lib/auth";

const { users } = schema;

/**
 * Configuración inicial: solo funciona mientras NINGUNA cuenta tenga contraseña.
 * Crea el primer líder (o activa un usuario existente con ese email como líder).
 */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    if (await hasAnyAccount()) throw new HttpError(403, "La configuración inicial ya se hizo. Inicia sesión.");
    const { name, email, password } = setupSchema.parse(await req.json());
    assertPasswordPolicy(password, { name, email });
    const passwordHash = await hashPassword(password);

    const existing = await db.query.users.findFirst({ where: eq(users.email, email) });
    let id: string;
    if (existing) {
      await db
        .update(users)
        .set({ name, passwordHash, role: "ADMIN", mustChangePassword: false, lastLoginAt: new Date() })
        .where(eq(users.id, existing.id));
      id = existing.id;
    } else {
      const [u] = await db
        .insert(users)
        .values({ name, email, passwordHash, role: "ADMIN", lastLoginAt: new Date() })
        .returning({ id: users.id });
      id = u.id;
    }
    await createSession(id);
    return NextResponse.json({ ok: true, redirect: "/" }, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}
