import { NextResponse } from "next/server";
import { handleError, requireActor, requireLeader } from "@/lib/api";
import { computeCapacity } from "@/lib/planning";

export async function GET(req: Request) {
  try {
    requireLeader(await requireActor(req));
    return NextResponse.json(await computeCapacity());
  } catch (err) {
    return handleError(err);
  }
}
