import { NextResponse } from "next/server";
import { z } from "zod";
import { and, count, desc, eq, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, publicUser, requireActor } from "@/lib/api";
import { publish } from "@/lib/live";

const { notifications: N } = schema;

/** Últimos 30 avisos + cuántos sin leer. */
export async function GET(req: Request) {
  try {
    const actor = await requireActor(req);
    // limpieza: avisos leídos de hace más de 60 días
    await db.delete(N).where(and(eq(N.userId, actor.id), isNotNull(N.readAt), lt(N.createdAt, new Date(Date.now() - 60 * 86_400_000))));
    const [items, [{ n }]] = await Promise.all([
      db.query.notifications.findMany({
        where: eq(N.userId, actor.id),
        with: { actor: publicUser },
        orderBy: [desc(N.createdAt), desc(sql`rowid`)],
        limit: 30,
      }),
      db.select({ n: count() }).from(N).where(and(eq(N.userId, actor.id), isNull(N.readAt))),
    ]);
    return NextResponse.json({ unread: n, items });
  } catch (err) {
    return handleError(err);
  }
}

const readSchema = z.union([z.object({ all: z.literal(true) }), z.object({ ids: z.array(z.string()).min(1).max(100) })]);

/** Marcar como leídos (todos o algunos). */
export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    const body = readSchema.parse(await req.json());
    await db
      .update(N)
      .set({ readAt: new Date() })
      .where(and(eq(N.userId, actor.id), isNull(N.readAt), "ids" in body ? inArray(N.id, body.ids) : undefined));
    publish({ kind: "notifications", userIds: [actor.id] });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
