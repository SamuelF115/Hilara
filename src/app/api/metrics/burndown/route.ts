import { NextResponse } from "next/server";
import { z } from "zod";
import { handleError, requireActor, requireLeader } from "@/lib/api";
import { computeBurndown } from "@/lib/planning";

const q = z.object({ tagId: z.string().min(1, "Elige una etiqueta"), unit: z.enum(["points", "tasks", "hours"]).default("points") });

export async function GET(req: Request) {
  try {
    requireLeader(await requireActor(req));
    const sp = new URL(req.url).searchParams;
    const { tagId, unit } = q.parse({ tagId: sp.get("tagId") ?? "", unit: sp.get("unit") ?? undefined });
    return NextResponse.json(await computeBurndown(tagId, unit));
  } catch (err) {
    return handleError(err);
  }
}
