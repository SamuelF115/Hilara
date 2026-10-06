import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, HttpError, isLeader, loadTask, notFound, requireActor } from "@/lib/api";
import { tasksChanged } from "@/lib/live";
import { taskAccess } from "@/lib/projects";
import { isInline } from "@/lib/attachments";
import { deleteFile, getFile } from "@/lib/storage";

const { attachments, activities, tasks } = schema;
type Ctx = { params: Promise<{ id: string }> };

/** Descarga / vista previa. Solo líder o responsables de la tarea. `?download=1` fuerza descarga. */
export async function GET(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const a = await db.query.attachments.findFirst({ where: eq(attachments.id, id) });
    if (!a) throw notFound("Archivo no encontrado");
    await taskAccess(db, actor, a.taskId, { deleted: true }).catch(() => {
      throw notFound("Archivo no encontrado");
    });

    const data = await getFile(a.storageKey).catch(() => {
      throw notFound("El archivo ya no está en el almacenamiento");
    });
    const inline = isInline(a.mimeType) && !new URL(req.url).searchParams.has("download");
    const encoded = encodeURIComponent(a.fileName);
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": a.mimeType.startsWith("text/") ? `${a.mimeType}; charset=utf-8` : a.mimeType,
        "Content-Length": String(data.length),
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${encoded}"; filename*=UTF-8''${encoded}`,
        "X-Content-Type-Options": "nosniff",
        // aunque alguien suba algo raro, el navegador no ejecuta scripts de este archivo
        // (el visor de PDF de Chrome no funciona en modo sandbox; el PDF ya se validó al subir)
        ...(a.mimeType === "application/pdf"
          ? {}
          : { "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" }),
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (err) {
    return handleError(err);
  }
}

/** Borra el adjunto: quien lo subió (si sigue siendo responsable y la tarea no está aprobada) o un líder. */
export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const result = await db.transaction(async (tx) => {
      const a = await tx.query.attachments.findFirst({ where: eq(attachments.id, id) });
      if (!a) throw notFound("Archivo no encontrado");
      const { manage, task: t } = await taskAccess(tx, actor, a.taskId).catch(() => {
        throw notFound("Archivo no encontrado");
      });
      if (!manage) {
        if (a.uploaderId !== actor.id) throw new HttpError(403, "Solo quien lo subió o un líder puede borrarlo");
        if (t.status === "DONE") throw new HttpError(409, "La tarea ya fue aprobada");
      }
      await tx.delete(attachments).where(eq(attachments.id, id));
      await tx
        .insert(activities)
        .values({ taskId: a.taskId, actorId: actor.id, type: "ATTACHMENT", message: `eliminó el adjunto «${a.fileName}»` });
      return { key: a.storageKey, task: await loadTask(a.taskId, tx) };
    });
    await deleteFile(result.key).catch(() => {});
    tasksChanged([result.task?.id], actor.id);
    return NextResponse.json(result.task);
  } catch (err) {
    return handleError(err);
  }
}
