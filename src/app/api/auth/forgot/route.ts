import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { assertSameOrigin, handleError, HttpError } from "@/lib/api";
import { audit, clientIp } from "@/lib/audit";
import { mailConfig } from "@/lib/mail";
import { sendResetEmail } from "@/lib/resets";

const bodySchema = z.object({ email: z.string().trim().toLowerCase().email("Email inválido") });

// límite simple en memoria: 5 por IP y 3 por correo cada 30 minutos
const hits = new Map<string, number[]>();
function limited(key: string, max: number) {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < 30 * 60_000);
  list.push(now);
  hits.set(key, list);
  return list.length > max;
}

/** Pide el enlace para crear una contraseña nueva. Responde lo mismo exista o no la cuenta. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const { email } = bodySchema.parse(await req.json());
    if (!mailConfig().enabled) throw new HttpError(503, "El envío de correos no está configurado. Pide a un administrador que restablezca tu contraseña.");
    const ip = clientIp(req) ?? "local";
    if (limited(`ip:${ip}`, 5) || limited(`email:${email}`, 3)) throw new HttpError(429, "Demasiadas solicitudes. Espera unos minutos e inténtalo de nuevo.");
    const user = await db.query.users.findFirst({ where: eq(schema.users.email, email) });
    if (user && !user.disabledAt) {
      await db.transaction((tx) => sendResetEmail(tx, user, ip));
      await audit({
        actor: { id: user.id, name: user.name },
        action: "PASSWORD_RESET_REQUESTED",
        target: { type: "user", id: user.id },
        req,
        summary: `${user.name} pidió un enlace para restablecer su contraseña`,
      });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
