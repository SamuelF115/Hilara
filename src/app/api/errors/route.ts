import { NextResponse } from "next/server";
import { desc } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { assertSameOrigin, handleError, requireActor, requireAdmin } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { logError } from "@/lib/errors";

const { errorLogs, users } = schema;

/** Últimos errores (solo líderes). */
export async function GET(req: Request) {
  try {
    requireAdmin(await requireActor(req));
    const rows = await db.query.errorLogs.findMany({ orderBy: desc(errorLogs.createdAt), limit: 100 });
    const names = new Map(
      (await db.select({ id: users.id, name: users.name }).from(users)).map((u) => [u.id, u.name]),
    );
    return NextResponse.json(rows.map((r) => ({ ...r, userName: r.userId ? (names.get(r.userId) ?? null) : null })));
  } catch (err) {
    return handleError(err);
  }
}

const reportSchema = z.object({
  message: z.string().max(500),
  detail: z.string().max(4000).optional(),
  path: z.string().max(300).optional(),
});

// Límite simple para que un navegador con un bucle de errores no llene la tabla
const hits = new Map<string, { n: number; t: number }>();

/** El navegador reporta errores de la interfaz. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await getSessionUser();
    const key = user?.id ?? req.headers.get("x-forwarded-for") ?? "anon";
    const h = hits.get(key);
    if (h && Date.now() - h.t < 60_000) {
      if (h.n >= 20) return new NextResponse(null, { status: 204 });
      h.n++;
    } else hits.set(key, { n: 1, t: Date.now() });

    const body = reportSchema.parse(await req.json());
    await logError("client", { message: body.message }, { detail: body.detail ?? "", path: body.path, userId: user?.id });
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return handleError(err);
  }
}

/** Limpiar el registro (solo líderes). */
export async function DELETE(req: Request) {
  try {
    requireAdmin(await requireActor(req));
    await db.delete(errorLogs);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return handleError(err);
  }
}
