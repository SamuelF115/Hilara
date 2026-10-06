import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { handleError, requireActor } from "@/lib/api";

export async function GET(req: Request) {
  try {
    return NextResponse.json(await requireActor(req, { allowPendingPassword: true }));
  } catch (err) {
    return handleError(err);
  }
}

const profileSchema = z.object({
  name: z.string().trim().min(1, "El nombre es obligatorio").max(80).optional(),
  /** true = ya vio la guía de bienvenida · false = volver a mostrarla */
  onboarded: z.boolean().optional(),
});

/** Cada usuario puede cambiar su nombre (email y rol los gestiona un líder). */
export async function PATCH(req: Request) {
  try {
    const actor = await requireActor(req);
    const { name, onboarded } = profileSchema.parse(await req.json());
    const patch: Partial<typeof schema.users.$inferInsert> = {};
    if (name !== undefined) patch.name = name;
    if (onboarded !== undefined) patch.onboardedAt = onboarded ? new Date() : null;
    if (Object.keys(patch).length) await db.update(schema.users).set(patch).where(eq(schema.users.id, actor.id));
    return NextResponse.json({
      ...actor,
      ...(name !== undefined ? { name } : {}),
      ...(onboarded !== undefined ? { onboardedAt: onboarded ? new Date().toISOString() : null } : {}),
    });
  } catch (err) {
    return handleError(err);
  }
}
