import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, HttpError, requireActor } from "@/lib/api";
import { deleteFile, putFile } from "@/lib/storage";

const { users } = schema;
const MAX = 2 * 1024 * 1024;
const SIGS: [string, number[]][] = [
  ["image/png", [0x89, 0x50, 0x4e, 0x47]],
  ["image/jpeg", [0xff, 0xd8, 0xff]],
  ["image/webp", [0x52, 0x49, 0x46, 0x46]],
];

/** Sube la foto de perfil (el navegador ya la recorta a 256×256). */
export async function POST(req: Request) {
  let saved: string | null = null;
  try {
    const actor = await requireActor(req);
    const form = await req.formData().catch(() => {
      throw new HttpError(400, "No se recibió ninguna imagen");
    });
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) throw new HttpError(400, "No se recibió ninguna imagen");
    if (file.size > MAX) throw new HttpError(413, "La imagen debe pesar menos de 2 MB");
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!SIGS.some(([, sig]) => sig.every((b, i) => bytes[i] === b)))
      throw new HttpError(400, "Usa una imagen PNG, JPG o WebP");

    saved = await putFile(bytes);
    const before = await db.query.users.findFirst({ where: eq(users.id, actor.id), columns: { avatarKey: true } });
    const now = new Date();
    await db.update(users).set({ avatarKey: saved, avatarUpdatedAt: now }).where(eq(users.id, actor.id));
    if (before?.avatarKey) await deleteFile(before.avatarKey).catch(() => {});
    return NextResponse.json({ avatarUpdatedAt: now.toISOString() });
  } catch (err) {
    if (saved) await deleteFile(saved).catch(() => {});
    return handleError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const actor = await requireActor(req);
    const before = await db.query.users.findFirst({ where: eq(users.id, actor.id), columns: { avatarKey: true } });
    await db.update(users).set({ avatarKey: null, avatarUpdatedAt: null }).where(eq(users.id, actor.id));
    if (before?.avatarKey) await deleteFile(before.avatarKey).catch(() => {});
    return NextResponse.json({ avatarUpdatedAt: null });
  } catch (err) {
    return handleError(err);
  }
}
