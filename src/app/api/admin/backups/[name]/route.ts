import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { handleError, notFound, requireActor, requireAdmin } from "@/lib/api";
import { audit } from "@/lib/audit";
import { BACKUP_DIR, BACKUP_NAME_RE } from "@/lib/backup";

type Ctx = { params: Promise<{ name: string }> };

/** Descargar una copia (.db.gz). */
export async function GET(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    requireAdmin(actor);
    const { name } = await params;
    if (!BACKUP_NAME_RE.test(name)) throw notFound("Copia no encontrada");
    const data = await readFile(path.join(BACKUP_DIR, name)).catch(() => {
      throw notFound("Copia no encontrada");
    });
    await audit({ actor, action: "BACKUP_DOWNLOADED", req, summary: `descargó la copia de seguridad ${name}` });
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": "application/gzip",
        "Content-Length": String(data.length),
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return handleError(err);
  }
}
