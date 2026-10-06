import { NextResponse } from "next/server";
import { handleError, HttpError, requireActor, requireAdmin } from "@/lib/api";
import { audit } from "@/lib/audit";
import { BACKUP_DIR, backupKeep, backupSupported, createBackup, listBackups, uploadsMirrorCount } from "@/lib/backup";

/** Copias de seguridad: lista y estado (solo administrador). */
export async function GET(req: Request) {
  try {
    requireAdmin(await requireActor(req));
    return NextResponse.json({
      supported: backupSupported(),
      dir: BACKUP_DIR,
      keep: backupKeep,
      hour: Number(process.env.BACKUP_HOUR ?? 3),
      uploads: await uploadsMirrorCount(),
      items: await listBackups(),
    });
  } catch (err) {
    return handleError(err);
  }
}

/** Hacer una copia ahora. */
export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    requireAdmin(actor);
    let r;
    try {
      r = await createBackup();
    } catch (err) {
      throw new HttpError(400, (err as Error).message);
    }
    await audit({ actor, action: "BACKUP_CREATED", req, summary: `creó una copia de seguridad (${r.name})` });
    return NextResponse.json(r, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}
