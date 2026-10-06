/**
 * Restaurar una copia de seguridad (con la app APAGADA):
 *   npm run backup:restore -- backups/teamtasks-2026-10-06_0300.db.gz
 * Antes de reemplazar, guarda la base actual como <base>.antes-de-restaurar-<fecha>.db
 * Los adjuntos: copia el contenido de backups/uploads/ a la carpeta uploads/ si se perdió.
 */
import "dotenv/config";
import { copyFile, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";

async function main() {
  const file = process.argv[2];
  if (!file) {
    console.error("Uso: npm run backup:restore -- <archivo .db.gz>");
    process.exit(1);
  }
  const url = process.env.DATABASE_URL ?? "file:./dev.db";
  if (!url.startsWith("file:")) {
    console.error("La base no es un archivo local (¿Turso?). Restaura desde el panel de Turso.");
    process.exit(1);
  }
  const target = path.resolve(url.slice("file:".length));
  const data = gunzipSync(await readFile(file));
  if (data.subarray(0, 15).toString() !== "SQLite format 3") {
    console.error("El archivo no parece una copia válida de la base de datos.");
    process.exit(1);
  }
  try {
    await stat(target);
    const safety = target.replace(/\.db$/, "") + `.antes-de-restaurar-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.db`;
    await copyFile(target, safety);
    console.log(`Base actual guardada en ${safety}`);
  } catch {
    /* no había base */
  }
  // archivos temporales de SQLite de la base anterior: se apartan para que no se mezclen
  for (const ext of ["-wal", "-shm"]) await rename(target + ext, `${target}${ext}.viejo`).catch(() => {});
  await writeFile(target, data);
  console.log(`✓ Restaurada ${file} → ${target}. Ahora corre «npm run db:push» y enciende la app.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
