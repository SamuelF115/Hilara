import { NextResponse } from "next/server";
import { and, count, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, HttpError, isLeader, loadTask, notFound, requireActor } from "@/lib/api";
import { canToggleSubtask, isTaskMember } from "@/lib/tasks";
import { checkFile, cleanName, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_TASK } from "@/lib/attachments";
import { deleteFile, putFile } from "@/lib/storage";

const { tasks, subtasks, attachments, activities } = schema;
type Ctx = { params: Promise<{ id: string }> };

const fmtMB = (b: number) => `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;

/**
 * Sube uno o varios archivos (multipart: `files`, opcional `subtaskId`).
 * Líder: en cualquier tarea. Responsable: en sus tareas (no aprobadas) y en sus subtareas o las de «cualquiera».
 */
export async function POST(req: Request, { params }: Ctx) {
  const saved: string[] = [];
  try {
    const actor = await requireActor(req);
    const { id } = await params;
    const task = await db.query.tasks.findFirst({ where: and(eq(tasks.id, id), isNull(tasks.deletedAt)), columns: { id: true, status: true } });
    if (!task) throw notFound("Tarea no encontrada");
    if (!isLeader(actor)) {
      if (!(await isTaskMember(db, id, actor.id))) throw notFound("Tarea no encontrada");
      if (task.status === "DONE") throw new HttpError(409, "La tarea ya fue aprobada");
    }

    // tamaño total antes de leer el cuerpo
    const len = Number(req.headers.get("content-length") ?? 0);
    if (len > MAX_ATTACHMENT_BYTES * 5 + 100_000) throw new HttpError(413, "Demasiados datos en una sola subida");

    const form = await req.formData().catch(() => {
      throw new HttpError(400, "No se recibió ningún archivo");
    });
    const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) throw new HttpError(400, "No se recibió ningún archivo");
    if (files.length > 5) throw new HttpError(400, "Máximo 5 archivos por subida");

    const subtaskId = (form.get("subtaskId") as string | null) || null;
    let subTitle: string | null = null;
    if (subtaskId) {
      const sub = await db.query.subtasks.findFirst({ where: eq(subtasks.id, subtaskId) });
      if (!sub || sub.taskId !== id) throw notFound("Subtarea no encontrada");
      if (!(await canToggleSubtask(db, actor, sub)))
        throw new HttpError(403, "Solo puedes adjuntar en tus subtareas o en las de «cualquiera»");
      subTitle = sub.title;
    }

    const [{ n }] = await db.select({ n: count() }).from(attachments).where(eq(attachments.taskId, id));
    if (n + files.length > MAX_ATTACHMENTS_PER_TASK)
      throw new HttpError(400, `Una tarea admite como máximo ${MAX_ATTACHMENTS_PER_TASK} adjuntos`);

    // validar todos antes de guardar ninguno
    const prepared: { name: string; mime: string; bytes: Uint8Array }[] = [];
    for (const f of files) {
      const name = cleanName(f.name);
      if (f.size > MAX_ATTACHMENT_BYTES) throw new HttpError(413, `«${name}» pesa ${fmtMB(f.size)}; el máximo es 10 MB`);
      const bytes = new Uint8Array(await f.arrayBuffer());
      const check = checkFile(name, bytes);
      if (!check.ok) throw new HttpError(400, check.error);
      prepared.push({ name, mime: check.mime, bytes });
    }

    for (const p of prepared) saved.push(await putFile(p.bytes));

    const result = await db.transaction(async (tx) => {
      await tx.insert(attachments).values(
        prepared.map((p, i) => ({
          taskId: id,
          subtaskId,
          uploaderId: actor.id,
          fileName: p.name,
          mimeType: p.mime,
          size: p.bytes.length,
          storageKey: saved[i],
        })),
      );
      const names = prepared.map((p) => `«${p.name}»`).join(", ");
      await tx.insert(activities).values({
        taskId: id,
        actorId: actor.id,
        type: "ATTACHMENT",
        message: `adjuntó ${names}${subTitle ? ` en «${subTitle}»` : ""}`,
      });
      return loadTask(id, tx);
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    // si algo falló después de guardar, no dejar archivos huérfanos
    await Promise.all(saved.map((k) => deleteFile(k).catch(() => {})));
    return handleError(err);
  }
}
