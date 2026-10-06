import "server-only";
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, mkdir, readdir, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * Copias de seguridad (servidor propio / VPS con SQLite en archivo):
 *  - la base se copia con «VACUUM INTO» (copia consistente aunque la app esté en uso) y se comprime (.db.gz)
 *  - los adjuntos y fotos se copian a backups/uploads/ (solo los nuevos: nunca cambian)
 *  - se guardan las últimas BACKUP_KEEP (14 por defecto)
 * Con Turso (base remota) no aplica: Turso guarda sus propias copias.
 */
export const BACKUP_DIR = path.resolve(process.env.BACKUP_DIR ?? "backups");
const UPLOADS_DIR = path.resolve(process.env.UPLOADS_DIR ?? "uploads");
const KEEP = Math.max(1, Number(process.env.BACKUP_KEEP ?? 14));
export const BACKUP_NAME_RE = /^(?:hilara|teamtasks)-\d{4}-\d{2}-\d{2}_\d{4}(-\d+)?\.db\.gz$/;

export function backupSupported() {
  const url = process.env.DATABASE_URL ?? "file:./dev.db";
  return url.startsWith("file:");
}

const pad = (n: number) => String(n).padStart(2, "0");
const stamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;

let running = false;

export async function createBackup() {
  if (!backupSupported()) throw new Error("Las copias automáticas son para la base en archivo (SQLite). Con Turso, usa las copias de Turso.");
  if (running) throw new Error("Ya se está haciendo una copia");
  running = true;
  try {
    await mkdir(BACKUP_DIR, { recursive: true });
    let base = `hilara-${stamp()}`;
    const existing = new Set(await readdir(BACKUP_DIR));
    for (let i = 2; existing.has(`${base}.db.gz`); i++) base = `hilara-${stamp()}-${i}`;
    const raw = path.join(BACKUP_DIR, `${base}.db`);
    const gz = `${raw}.gz`;
    // copia consistente de la base
    await db.run(sql.raw(`VACUUM INTO '${raw.replace(/'/g, "''")}'`));
    await pipeline(createReadStream(raw), createGzip({ level: 9 }), createWriteStream(gz));
    await unlink(raw);
    const files = await mirrorUploads();
    await prune();
    const { size } = await stat(gz);
    return { name: path.basename(gz), size, files };
  } finally {
    running = false;
  }
}

/** Copia a backups/uploads los archivos que aún no estén (los adjuntos no cambian nunca). */
async function mirrorUploads() {
  const target = path.join(BACKUP_DIR, "uploads");
  await mkdir(target, { recursive: true });
  let names: string[] = [];
  try {
    names = await readdir(UPLOADS_DIR);
  } catch {
    return 0;
  }
  const have = new Set(await readdir(target));
  let copied = 0;
  for (const n of names) {
    if (have.has(n) || !/^[0-9a-f-]{36}$/.test(n)) continue;
    await copyFile(path.join(UPLOADS_DIR, n), path.join(target, n));
    copied++;
  }
  return copied;
}

async function prune() {
  const list = await listBackups();
  for (const b of list.slice(KEEP)) await unlink(path.join(BACKUP_DIR, b.name)).catch(() => {});
}

export async function listBackups() {
  let names: string[] = [];
  try {
    names = await readdir(BACKUP_DIR);
  } catch {
    return [];
  }
  const out = [];
  for (const name of names.filter((n) => BACKUP_NAME_RE.test(n))) {
    const s = await stat(path.join(BACKUP_DIR, name));
    out.push({ name, size: s.size, createdAt: s.mtime.toISOString() });
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function uploadsMirrorCount() {
  try {
    return (await readdir(path.join(BACKUP_DIR, "uploads"))).length;
  } catch {
    return 0;
  }
}

export const backupKeep = KEEP;
