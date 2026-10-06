import { NextResponse } from "next/server";
import { db } from "@/db";
import { handleError, requireActor, sprintCloseSchema } from "@/lib/api";
import { projectsChanged } from "@/lib/live";
import { audit } from "@/lib/audit";
import { assertManageProject } from "@/lib/projects";
import { closeSprint, getSprint } from "@/lib/sprints";

type Ctx = { params: Promise<{ id: string }> };

/** Cierra el sprint. body.moveTo: "backlog" | "new" | id de otro sprint del proyecto. */
export async function POST(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const { moveTo } = sprintCloseSchema.parse(await req.json().catch(() => ({})));
    const r = await db.transaction(async (tx) => {
      const s = await getSprint(tx, id);
      await assertManageProject(tx, actor, s.projectId);
      return closeSprint(tx, id, actor.id, moveTo);
    });
    const dest = r.report.movedTo.kind === "sprint" ? `«${r.report.movedTo.name}»` : "el backlog";
    await audit({
      actor,
      action: "SPRINT_CLOSED",
      target: { type: "sprint", id },
      req,
      summary: `cerró el sprint «${r.sprint.name}»: ${r.report.done} de ${r.report.total} tareas hechas${r.report.movedTasks.length ? `; ${r.report.movedTasks.length} pasaron a ${dest}` : ""}`,
    });
    projectsChanged(r.sprint.projectId, actor.id);
    return NextResponse.json(r.report);
  } catch (err) {
    return handleError(err);
  }
}
