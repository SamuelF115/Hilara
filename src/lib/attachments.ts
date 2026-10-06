import "server-only";
import { eq, inArray } from "drizzle-orm";
import { schema, type DB, type Tx } from "@/db";
import { deleteFile } from "./storage";

type Conn = DB | Tx;

import { ATTACHMENT_EXTENSIONS, ATTACHMENT_MAX_MB } from "./constants";

export const MAX_ATTACHMENT_BYTES = ATTACHMENT_MAX_MB * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_TASK = 100;

/** Tipos permitidos (por extensión). SVG/HTML quedan fuera: podrían ejecutar código en el navegador. */
const TYPES: Record<string, { mime: string; inline?: boolean; magic?: number[][] }> = {
  png: { mime: "image/png", inline: true, magic: [[0x89, 0x50, 0x4e, 0x47]] },
  jpg: { mime: "image/jpeg", inline: true, magic: [[0xff, 0xd8, 0xff]] },
  jpeg: { mime: "image/jpeg", inline: true, magic: [[0xff, 0xd8, 0xff]] },
  gif: { mime: "image/gif", inline: true, magic: [[0x47, 0x49, 0x46, 0x38]] },
  webp: { mime: "image/webp", inline: true, magic: [[0x52, 0x49, 0x46, 0x46]] },
  pdf: { mime: "application/pdf", inline: true, magic: [[0x25, 0x50, 0x44, 0x46]] },
  doc: { mime: "application/msword" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: [[0x50, 0x4b]] },
  xls: { mime: "application/vnd.ms-excel" },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", magic: [[0x50, 0x4b]] },
  ppt: { mime: "application/vnd.ms-powerpoint" },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", magic: [[0x50, 0x4b]] },
  txt: { mime: "text/plain" },
  csv: { mime: "text/csv" },
  md: { mime: "text/markdown" },
  zip: { mime: "application/zip", magic: [[0x50, 0x4b]] },
};

export const ALLOWED_EXTENSIONS: readonly string[] = ATTACHMENT_EXTENSIONS;
// las dos listas deben coincidir
if (ALLOWED_EXTENSIONS.length !== Object.keys(TYPES).length || ALLOWED_EXTENSIONS.some((e) => !TYPES[e]))
  throw new Error("ATTACHMENT_EXTENSIONS y TYPES no coinciden");

const extOf = (name: string) => name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";

/** Valida nombre + contenido. Devuelve el tipo MIME que usaremos (no el que dice el navegador). */
export function checkFile(name: string, bytes: Uint8Array): { ok: true; mime: string } | { ok: false; error: string } {
  const t = ALLOWED_EXTENSIONS.includes(extOf(name)) ? TYPES[extOf(name)] : undefined;
  if (!t) return { ok: false, error: `Tipo de archivo no permitido. Se aceptan: ${ALLOWED_EXTENSIONS.join(", ")}` };
  if (t.magic && !t.magic.some((m) => m.every((b, i) => bytes[i] === b)))
    return { ok: false, error: `«${name}» no parece un archivo .${extOf(name)} válido` };
  return { ok: true, mime: t.mime };
}

/** ¿Se puede mostrar en el navegador (imagen o PDF)? */
export const isInline = (mime: string) => Object.values(TYPES).some((t) => t.mime === mime && t.inline);

/** Nombre limpio para mostrar y descargar. */
export function cleanName(name: string) {
  const base = name.split(/[\\/]/).pop() ?? "archivo";
  const clean = base.replace(/[\u0000-\u001f\u007f"<>|:*?]/g, "_").trim().slice(-150);
  return clean || "archivo";
}

/** Borra los archivos físicos de los adjuntos indicados (las filas las borra quien llama). */
export async function storageKeysOf(conn: Conn, where: { taskId: string } | { ids: string[] }) {
  const A = schema.attachments;
  const rows = await conn
    .select({ key: A.storageKey })
    .from(A)
    .where("taskId" in where ? eq(A.taskId, where.taskId) : inArray(A.id, where.ids.length ? where.ids : ["-"]));
  return rows.map((r) => r.key);
}

/** Tras confirmar el borrado en la BD, elimina los archivos (si falla uno, no rompe nada). */
export async function deleteKeys(keys: string[]) {
  await Promise.all(keys.map((k) => deleteFile(k).catch(() => {})));
}
