import { NextResponse } from "next/server";
import { z } from "zod";
import { handleError, requireActor, requireLeader } from "@/lib/api";
import { computeBurndown } from "@/lib/planning";
import { db } from "@/db";
import { visibleProjectIds } from "@/lib/projects";

const q = z.object({
  kind: z.enum(["tag", "sprint", "project"]).default("tag"),
  id: z.string().min(1, "Elige qué seguir"),
  unit: z.enum(["points", "tasks", "hours"]).default("points"),
});

export async function GET(req: Request) {
  try {
    const actor = await requireActor(req);
    requireLeader(actor);
    const sp = new URL(req.url).searchParams;
    const { kind, id, unit } = q.parse({
      kind: sp.get("kind") ?? undefined,
      id: sp.get("id") ?? sp.get("tagId") ?? "",
      unit: sp.get("unit") ?? undefined,
    });
    return NextResponse.json(await computeBurndown({ kind, id }, unit, await visibleProjectIds(db, actor)));
  } catch (err) {
    return handleError(err);
  }
}
