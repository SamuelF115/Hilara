import { NextResponse } from "next/server";
import { and, desc, eq, like, lt, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, requireActor, requireAdmin } from "@/lib/api";
import { pruneAudit } from "@/lib/audit";

const A = schema.auditLogs;

/** Registro de auditoría (solo administrador). ?q=texto &action=TIPO &before=ISO (paginación) */
export async function GET(req: Request) {
  try {
    requireAdmin(await requireActor(req));
    await pruneAudit();
    const sp = new URL(req.url).searchParams;
    const conds: SQL[] = [];
    const q = sp.get("q")?.trim();
    if (q) conds.push(or(like(A.summary, `%${q}%`), like(A.actorName, `%${q}%`))!);
    const action = sp.get("action");
    if (action) conds.push(eq(A.action, action));
    const before = sp.get("before");
    if (before && !isNaN(Date.parse(before))) conds.push(lt(A.createdAt, new Date(before)));
    const rows = await db
      .select()
      .from(A)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(A.createdAt), desc(sql`rowid`))
      .limit(100);
    return NextResponse.json(rows.map((r) => ({ ...r, details: r.details ? JSON.parse(r.details) : null })));
  } catch (err) {
    return handleError(err);
  }
}
