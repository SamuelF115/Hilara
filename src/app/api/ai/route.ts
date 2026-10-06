import { NextResponse } from "next/server";
import { handleError, requireActor } from "@/lib/api";
import { aiEnabled } from "@/lib/ai";

/** ¿Está configurada la IA? (para mostrar u ocultar los botones) */
export async function GET(req: Request) {
  try {
    await requireActor(req);
    return NextResponse.json({ enabled: aiEnabled() });
  } catch (err) {
    return handleError(err);
  }
}
