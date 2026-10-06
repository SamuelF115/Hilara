import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { handleError, requireActor, sprintSchema } from "@/lib/api";
import { projectsChanged } from "@/lib/live";
import { assertManageProject } from "@/lib/projects";
import { checkDates, nextSprintName } from "@/lib/sprints";

type Ctx = { params: Promise<{ id: string }> };

/** Planear un sprint nuevo en el proyecto. */
export async function POST(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const data = sprintSchema.parse(await req.json());
    checkDates(data.startDate, data.endDate);
    const sprint = await db.transaction(async (tx) => {
      await assertManageProject(tx, actor, id);
      const [s] = await tx
        .insert(schema.sprints)
        .values({
          projectId: id,
          name: data.name?.trim() || (await nextSprintName(tx, id)),
          goal: data.goal ?? "",
          startDate: data.startDate,
          endDate: data.endDate,
        })
        .returning();
      return s;
    });
    projectsChanged(id, actor.id);
    return NextResponse.json(sprint, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}
