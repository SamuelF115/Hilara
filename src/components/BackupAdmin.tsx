"use client";

import { useCallback, useEffect, useState } from "react";
import { api, timeAgo } from "@/lib/client";

type Data = { supported: boolean; dir: string; keep: number; hour: number; uploads: number; items: { name: string; size: number; createdAt: string }[] };
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Administración → Copias de seguridad */
export function BackupAdmin() {
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => api<Data>("/api/admin/backups").then(setData).catch((e) => setMsg({ ok: false, text: e.message })), []);
  useEffect(() => {
    load();
  }, [load]);

  async function backupNow() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ name: string; size: number; files: number }>("/api/admin/backups", { method: "POST" });
      setMsg({ ok: true, text: `Copia creada: ${r.name} (${kb(r.size)})${r.files ? ` · ${r.files} archivos adjuntos nuevos copiados` : ""}.` });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
      load();
    }
  }

  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white">
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">Copias de seguridad</h2>
          <p className="text-xs text-slate-500">
            {data?.supported
              ? `Automática cada día a las ${data.hour}:00 · se guardan las últimas ${data.keep} · adjuntos copiados: ${data.uploads}`
              : "Copia de la base de datos y de los archivos adjuntos."}
          </p>
        </div>
        {data?.supported && (
          <button
            onClick={backupNow}
            disabled={busy}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-sm hover:bg-slate-50 disabled:opacity-50"
          >
            {busy ? "Copiando…" : "Hacer copia ahora"}
          </button>
        )}
      </header>
      <div className="px-4 py-3 text-sm">
        {data && !data.supported && (
          <p className="rounded-md bg-slate-50 px-3 py-2 text-slate-600">
            La base de datos está en Turso: Turso guarda sus propias copias (ver su panel). Aquí no se hacen copias.
          </p>
        )}
        {data?.supported && (
          <p className="mb-2 text-xs text-slate-500">
            Se guardan en <code className="break-all">{data.dir}</code> en el servidor. Descarga una de vez en cuando y guárdala en otro lugar (tu PC o la nube): si el
            servidor se daña, las copias que están en él también.
          </p>
        )}
        {msg && <p className={`mb-2 rounded-md px-3 py-2 ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}
      </div>
      {data?.supported && (
        <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto border-t border-slate-100 text-sm">
          {data.items.map((b) => (
            <li key={b.name} className="flex items-center gap-3 px-4 py-2">
              <span className="min-w-0 flex-1 truncate" title={b.name}>
                {new Date(b.createdAt).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })}
              </span>
              <span className="text-xs text-slate-500">
                {kb(b.size)} · {timeAgo(b.createdAt)}
              </span>
              <a href={`/api/admin/backups/${b.name}`} className="text-xs font-medium text-indigo-700 hover:underline">
                Descargar
              </a>
            </li>
          ))}
          {!data.items.length && <li className="px-4 py-4 text-center text-xs text-slate-500">Aún no hay copias.</li>}
        </ul>
      )}
    </section>
  );
}
