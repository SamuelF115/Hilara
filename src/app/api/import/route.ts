import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { handleError, HttpError, requireActor, requireLeader } from "@/lib/api";
import { tasksChanged } from "@/lib/live";
import { audit } from "@/lib/audit";
import { normalizeName, readFile, toTaskInput, validate } from "@/lib/importer";
import { createTask } from "@/lib/tasks";
import { assertManageProject, defaultProjectId } from "@/lib/projects";
import { TAG_COLORS } from "@/lib/constants";

const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Importar tareas desde Excel (.xlsx) o CSV.
 * multipart: file, mode = "preview" (solo valida) | "commit" (crea las filas sin errores)
 */
export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    requireLeader(actor);
    const form = await req.formData().catch(() => {
      throw new HttpError(400, "No se recibió ningún archivo");
    });
    const file = form.get("file");
    const mode = form.get("mode") === "commit" ? "commit" : "preview";
    const projectId = (form.get("projectId") as string | null) || (await defaultProjectId());
    await assertManageProject(db, actor, projectId);
    if (!(file instanceof File) || !file.size) throw new HttpError(400, "No se recibió ningún archivo");
    if (!/\.(xlsx|csv)$/i.test(file.name)) throw new HttpError(400, "Usa un archivo .xlsx (Excel) o .csv");
    if (file.size > MAX_BYTES) throw new HttpError(413, "El archivo pesa más de 5 MB");

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (/\.xlsx$/i.test(file.name) && !(bytes[0] === 0x50 && bytes[1] === 0x4b))
      throw new HttpError(400, "El archivo no es un Excel válido (.xlsx). Si es .xls antiguo, guárdalo como .xlsx");
    const parsed = await readFile(file.name, bytes).catch(() => {
      throw new HttpError(400, "No pude leer el archivo. Revisa que no esté dañado ni protegido con contraseña.");
    });
    const result = await validate(parsed);
    const valid = result.rows.filter((r) => !r.errors.length);

    if (mode === "preview" || result.errors.length) {
      return NextResponse.json({ ...result, valid: valid.length, invalid: result.rows.length - valid.length, created: 0 });
    }
    if (!valid.length) throw new HttpError(400, "No hay filas válidas para importar");

    const created = await db.transaction(async (tx) => {
      // etiquetas nuevas
      const existing = await tx.select({ id: schema.tags.id, name: schema.tags.name }).from(schema.tags);
      const tagIds = new Map(existing.map((t) => [normalizeName(t.name), t.id]));
      let k = existing.length;
      for (const name of result.newTags) {
        if (tagIds.has(normalizeName(name))) continue;
        const [t] = await tx
          .insert(schema.tags)
          .values({ name: name.slice(0, 30), color: TAG_COLORS[k++ % TAG_COLORS.length] })
          .returning({ id: schema.tags.id });
        tagIds.set(normalizeName(name), t.id);
      }
      for (const r of valid) await createTask(tx, actor.id, { ...toTaskInput(r, tagIds), projectId }, "creó la tarea (importada)");
      return valid.length;
    });
    await audit({
      actor,
      action: "TASKS_IMPORTED",
      req,
      target: { type: "project", id: projectId },
      summary: `importó ${created} tareas desde «${file.name}»${result.newTags.length ? ` (etiquetas nuevas: ${result.newTags.join(", ")})` : ""}`,
    });
    tasksChanged([], actor.id);
    return NextResponse.json({ ...result, valid: valid.length, invalid: result.rows.length - valid.length, created });
  } catch (err) {
    return handleError(err);
  }
}
