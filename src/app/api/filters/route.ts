import { NextResponse } from "next/server";
import { z } from "zod";
import { and, asc, eq, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, HttpError, isLeader, requireActor } from "@/lib/api";

const F = schema.savedFilters;
const payloadSchema = z.object({
  projectId: z.string().max(64).default(""),
  sprint: z.string().max(64).default("all"),
  filters: z
    .object({
      assigneeId: z.string().max(64).default(""),
      priority: z.string().max(20).default(""),
      q: z.string().max(200).default(""),
      mine: z.boolean().default(false),
      tagId: z.string().max(64).default(""),
      due: z.string().max(20).default(""),
    })
    .default({}),
});
const createSchema = z.object({
  name: z.string().trim().min(1, "Ponle un nombre al filtro").max(60),
  shared: z.boolean().default(false),
  payload: payloadSchema,
});

/** Mis filtros + los compartidos por el equipo. */
export async function GET(req: Request) {
  try {
    const actor = await requireActor(req);
    const rows = await db.query.savedFilters.findMany({
      where: or(eq(F.userId, actor.id), eq(F.shared, true)),
      with: { user: { columns: { id: true, name: true } } },
      orderBy: [asc(F.name)],
    });
    return NextResponse.json(
      rows.map((r) => ({
        id: r.id,
        name: r.name,
        shared: r.shared,
        mine: r.userId === actor.id,
        owner: r.user?.name ?? null,
        payload: JSON.parse(r.payload),
      })),
    );
  } catch (err) {
    return handleError(err);
  }
}

/** Guardar (si ya tengo uno con ese nombre, se reemplaza). Compartir: solo líderes. */
export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    const data = createSchema.parse(await req.json());
    if (data.shared && !isLeader(actor)) throw new HttpError(403, "Solo un líder puede compartir filtros con el equipo");
    const payload = JSON.stringify(data.payload);
    const existing = await db.select({ id: F.id }).from(F).where(and(eq(F.userId, actor.id), eq(F.name, data.name))).get();
    if (existing) {
      await db.update(F).set({ payload, shared: data.shared }).where(eq(F.id, existing.id));
      return NextResponse.json({ id: existing.id, replaced: true });
    }
    const mineCount = (await db.select({ id: F.id }).from(F).where(eq(F.userId, actor.id))).length;
    if (mineCount >= 30) throw new HttpError(400, "Máximo 30 filtros guardados por persona");
    const [row] = await db.insert(F).values({ userId: actor.id, name: data.name, shared: data.shared, payload }).returning({ id: F.id });
    return NextResponse.json({ id: row.id }, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}
