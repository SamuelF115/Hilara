import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { audit } from "@/lib/audit";
import { handleError, notFound, requireActor, requireLeader } from "@/lib/api";
import { nextOccurrence, runRule, type Repeat } from "@/lib/recurring";

const { recurringRules } = schema;
type Ctx = { params: Promise<{ id: string }> };

const patchSchema = z.union([
  z.object({ active: z.boolean() }),
  /** crea ya la tarea de esta regla (sin esperar a la fecha) */
  z.object({ runNow: z.literal(true) }),
]);

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    requireLeader(actor);
    const { id } = await params;
    const body = patchSchema.parse(await req.json());
    const rule = await db.query.recurringRules.findFirst({ where: eq(recurringRules.id, id) });
    if (!rule) throw notFound("Regla no encontrada");
    if ("runNow" in body) {
      await db.transaction((tx) => runRule(tx, rule));
      await db.update(recurringRules).set({ lastRunAt: new Date() }).where(eq(recurringRules.id, id));
    } else {
      // al reactivarla, no "recupera" lo perdido: empieza desde la próxima fecha
      await db
        .update(recurringRules)
        .set({ active: body.active, ...(body.active ? { nextRunAt: nextOccurrence(rule as Repeat, new Date()) } : {}) })
        .where(eq(recurringRules.id, id));
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}

/** Borra la regla. Las tareas que ya generó se conservan. */
export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    requireLeader(actor);
    const { id } = await params;
    const d = await db.delete(recurringRules).where(eq(recurringRules.id, id)).returning({ name: recurringRules.name });
    if (!d.length) throw notFound("Regla no encontrada");
    await audit({ actor, action: "RECURRING_DELETED", target: { type: "recurring", id }, req, summary: `eliminó la tarea recurrente «${d[0].name}»` });
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return handleError(err);
  }
}
