import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { audit } from "@/lib/audit";
import { handleError, notFound, requireActor, requireLeader } from "@/lib/api";

type Ctx = { params: Promise<{ id: string }> };

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    requireLeader(actor);
    const { id } = await params;
    const d = await db.delete(schema.taskTemplates).where(eq(schema.taskTemplates.id, id)).returning({ name: schema.taskTemplates.name });
    if (!d.length) throw notFound("Plantilla no encontrada");
    await audit({ actor, action: "TEMPLATE_DELETED", target: { type: "template", id }, req, summary: `eliminó la plantilla «${d[0].name}»` });
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return handleError(err);
  }
}
