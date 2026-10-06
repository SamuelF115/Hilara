import { NextResponse } from "next/server";
import { handleError, isLeader, requireActor } from "@/lib/api";
import { computeMetrics } from "@/lib/metrics";

const ALLOWED_DAYS = new Set([7, 30, 90, 365]);

/**
 * Métricas. ?days=7|30|90|365|all &userId=<id>
 * Líder: equipo completo o cualquier persona. Miembro: solo las suyas (vista personal).
 */
export async function GET(req: Request) {
  try {
    const actor = await requireActor(req);
    const { searchParams } = new URL(req.url);
    const d = searchParams.get("days") ?? "30";
    const days = d === "all" ? null : ALLOWED_DAYS.has(Number(d)) ? Number(d) : 30;
    const leader = isLeader(actor);
    const userId = leader ? searchParams.get("userId") || null : actor.id;
    const personal = !leader || searchParams.get("personal") === "1";
    return NextResponse.json(await computeMetrics({ days, userId: personal ? actor.id : userId, personal }));
  } catch (err) {
    return handleError(err);
  }
}
