import { NextResponse } from "next/server";
import { db } from "@/db";
import { handleError, requireActor } from "@/lib/api";
import { projectsChanged } from "@/lib/live";
import { audit } from "@/lib/audit";
import { assertManageProject } from "@/lib/projects";
import { getSprint, startSprint } from "@/lib/sprints";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const s = await db.transaction(async (tx) => {
      const s = await getSprint(tx, id);
      await assertManageProject(tx, actor, s.projectId);
      return startSprint(tx, id, actor.id);
    });
    await audit({ actor, action: "SPRINT_STARTED", target: { type: "sprint", id }, req, summary: `inició el sprint «${s.name}»` });
    projectsChanged(s.projectId, actor.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
