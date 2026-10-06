"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ROLE_LABELS } from "@/lib/constants";
import { api } from "@/lib/client";
import type { User } from "@/lib/types";
import { Avatar } from "./Avatar";
import { ChangePasswordForm } from "./AuthForms";
import { SessionsPanel } from "./Sessions";
import { EmailPrefsPanel } from "./EmailPrefs";
import { inputCls, labelCls } from "./Modal";

export function ProfilePanel({ user }: { user: User }) {
  const router = useRouter();
  const [name, setName] = useState(user.name);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [avatarAt, setAvatarAt] = useState(user.avatarUpdatedAt ?? null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoErr, setPhotoErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  /** Recorta al centro y reduce a 256×256 en el navegador antes de subir. */
  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    setPhotoErr(null);
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return setPhotoErr("Usa una imagen PNG, JPG o WebP.");
    if (file.size > 15 * 1024 * 1024) return setPhotoErr("La imagen es demasiado grande.");
    setPhotoBusy(true);
    try {
      const bmp = await createImageBitmap(file);
      const side = Math.min(bmp.width, bmp.height);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 256;
      canvas.getContext("2d")!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 256, 256);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.88));
      if (!blob) throw new Error("No se pudo procesar la imagen");
      const fd = new FormData();
      fd.append("file", blob, "avatar.jpg");
      const res = await fetch("/api/me/avatar", { method: "POST", body: fd, credentials: "same-origin" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      setAvatarAt(data.avatarUpdatedAt);
      router.refresh();
    } catch (e) {
      setPhotoErr((e as Error).message);
    } finally {
      setPhotoBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function removePhoto() {
    setPhotoBusy(true);
    try {
      await api("/api/me/avatar", { method: "DELETE" });
      setAvatarAt(null);
      router.refresh();
    } catch (e) {
      setPhotoErr((e as Error).message);
    } finally {
      setPhotoBusy(false);
    }
  }

  async function saveName(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api("/api/me", { method: "PATCH", body: JSON.stringify({ name }) });
      setMsg({ ok: true, text: "Nombre actualizado." });
      router.refresh();
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8">
      <div className="mb-6 flex items-center gap-4">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={photoBusy}
          className={`group relative shrink-0 rounded-full ${photoBusy ? "opacity-60" : ""}`}
          title="Cambiar foto"
          aria-label="Cambiar foto de perfil"
        >
          <Avatar user={{ ...user, name, avatarUpdatedAt: avatarAt }} size={72} />
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/45 text-[11px] font-medium text-white opacity-0 transition group-hover:opacity-100">
            Cambiar
          </span>
        </button>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => pickPhoto(e.target.files?.[0])} />
        <div className="min-w-0">
          <h1 className="text-xl font-semibold">{name}</h1>
          <p className="text-sm text-slate-500">
            {user.email} ·{" "}
            <span className={user.role !== "MEMBER" ? "font-medium text-indigo-700" : ""}>{ROLE_LABELS[user.role]}</span>
          </p>
          <p className="mt-1 flex gap-3 text-xs">
            <button type="button" onClick={() => fileRef.current?.click()} disabled={photoBusy} className="text-indigo-600 hover:underline">
              {photoBusy ? "Subiendo…" : avatarAt ? "Cambiar foto" : "Subir foto"}
            </button>
            {avatarAt && (
              <button type="button" onClick={removePhoto} disabled={photoBusy} className="text-slate-500 hover:underline">
                Quitar foto
              </button>
            )}
          </p>
          {photoErr && <p className="mt-1 text-xs text-red-600">{photoErr}</p>}
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-4 font-semibold">Datos personales</h2>
          <form onSubmit={saveName} className="space-y-4">
            <div>
              <label className={labelCls}>Nombre</label>
              <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
            </div>
            <div>
              <label className={labelCls}>Email</label>
              <input className={`${inputCls} bg-slate-50 text-slate-500`} value={user.email} disabled />
              <p className="mt-1 text-xs text-slate-500">El email y el rol solo los cambia un líder.</p>
            </div>
            {msg && (
              <p className={`rounded-md px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>
                {msg.text}
              </p>
            )}
            <button
              disabled={busy || name.trim() === user.name}
              className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              Guardar
            </button>
          </form>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-4 font-semibold">Contraseña</h2>
          <ChangePasswordForm user={{ name: user.name, email: user.email }} />
          <p className="mt-3 text-xs text-slate-500">Al cambiarla se cierran tus sesiones en otros dispositivos.</p>
        </section>

        <EmailPrefsPanel />

        <SessionsPanel />
      </div>
    </main>
  );
}
