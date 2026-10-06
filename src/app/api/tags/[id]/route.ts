import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { audit } from "@/lib/audit";
import { handleError, notFound, requireActor, requireLeader, tagSchema } from "@/lib/api";

const { tags, taskTags } = schema;
type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    requireLeader(await requireActor(req));
    const { id } = await params;
    const data = tagSchema.partial().parse(await req.json());
    const [tag] = await db.update(tags).set(data).where(eq(tags.id, id)).returning();
    if (!tag) throw notFound("Etiqueta no encontrada");
    return NextResponse.json(tag);
  } catch (err) {
    return handleError(err);
  }
}

/** Borra la etiqueta y la quita de todas las tareas. */
export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    requireLeader(actor);
    const { id } = await params;
    const tag = await db.transaction(async (tx) => {
      await tx.delete(taskTags).where(eq(taskTags.tagId, id));
      return (await tx.delete(tags).where(eq(tags.id, id)).returning())[0];
    });
    if (tag) await audit({ actor, action: "TAG_DELETED", target: { type: "tag", id }, req, summary: `eliminó la etiqueta «${tag.name}»` });
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return handleError(err);
  }
}
