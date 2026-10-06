import "server-only";
import { lt } from "drizzle-orm";
import { db, schema } from "@/db";

const RETENTION_DAYS = 30;
let lastCleanup = 0;

/** Guarda un error en la tabla de monitoreo (nunca lanza). */
export async function logError(
  source: "server" | "client",
  err: unknown,
  extra: { path?: string | null; userId?: string | null; detail?: string } = {},
) {
  try {
    const e = err as { message?: string; stack?: string; cause?: unknown };
    const message = String(e?.message ?? err ?? "Error desconocido").slice(0, 500);
    const detail = String(extra.detail ?? [e?.stack, e?.cause ? `Causa: ${String(e.cause)}` : ""].filter(Boolean).join("\n")).slice(
      0,
      4000,
    );
    await db.insert(schema.errorLogs).values({
      source,
      message,
      detail,
      path: extra.path?.slice(0, 300) ?? null,
      userId: extra.userId ?? null,
    });
    if (Date.now() - lastCleanup > 60 * 60 * 1000) {
      lastCleanup = Date.now();
      await db.delete(schema.errorLogs).where(lt(schema.errorLogs.createdAt, new Date(Date.now() - RETENTION_DAYS * 86_400_000)));
    }
  } catch (e) {
    console.error("No se pudo registrar el error:", e);
  }
}
