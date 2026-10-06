import { NextResponse } from "next/server";
import { assertSameOrigin, handleError } from "@/lib/api";
import { destroySession } from "@/lib/auth";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    await destroySession();
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
