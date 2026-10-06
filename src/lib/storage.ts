import "server-only";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

/**
 * Almacenamiento de archivos adjuntos.
 * Local: carpeta `uploads/` del proyecto (o UPLOADS_DIR). Al pasar a un hosting
 * serverless se cambia solo este archivo por S3 / Cloudflare R2 / Vercel Blob.
 */
const DIR = path.resolve(process.env.UPLOADS_DIR ?? "uploads");

/** Las claves son siempre UUID generados por nosotros: nunca rutas del usuario. */
const safePath = (key: string) => {
  if (!/^[0-9a-f-]{36}$/.test(key)) throw new Error("Clave de archivo inválida");
  return path.join(DIR, key);
};

export async function putFile(data: Uint8Array) {
  await mkdir(DIR, { recursive: true });
  const key = randomUUID();
  await writeFile(safePath(key), data, { flag: "wx" });
  return key;
}

export const getFile = (key: string) => readFile(safePath(key));

export async function deleteFile(key: string) {
  await unlink(safePath(key)).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "ENOENT") throw e;
  });
}
