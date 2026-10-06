import { NextResponse } from "next/server";
import { handleError, requireActor, requireLeader } from "@/lib/api";
import { computeCapacity } from "@/lib/planning";
import { db } from "@/db";
import { scopeProjects } from "@/lib/projects";

export async function GET(req: Request) {
  try {
    const actor = await requireActor(req);
    requireLeader(actor);
    const projectId = new URL(req.url).searchParams.get("projectId");
    return NextResponse.json(await computeCapacity(await scopeProjects(db, actor, projectId)));
  } catch (err) {
    return handleError(err);
  }
}
