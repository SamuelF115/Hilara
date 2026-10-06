"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";

type Prefs = { enabled: boolean; email: string; options: { key: string; label: string; on: boolean }[] };

/** Mi perfil → qué correos quiero recibir */
export function EmailPrefsPanel() {
  const [data, setData] = useState<Prefs | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Prefs>("/api/me/email-prefs").then(setData).catch((e) => setError(e.message));
  }, []);

  async function toggle(key: string, on: boolean) {
    if (!data) return;
    setData({ ...data, options: data.options.map((o) => (o.key === key ? { ...o, on } : o)) });
    setSaved(false);
    try {
      await api("/api/me/email-prefs", { method: "PUT", body: JSON.stringify({ [key]: on }) });
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="mb-1 font-semibold">Correos</h2>
      {data && (
        <p className="mb-3 text-xs text-slate-500">
          Se envían a <strong>{data.email}</strong>. La campana de la app siempre muestra todos los avisos.
        </p>
      )}
      {data && !data.enabled && (
        <p className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
          El envío de correos aún no está configurado en esta instalación: tus preferencias se guardan y se aplicarán cuando se active.
        </p>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <ul className="space-y-2">
        {data?.options.map((o) => (
          <li key={o.key}>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5" checked={o.on} onChange={(e) => toggle(o.key, e.target.checked)} />
              {o.label}
            </label>
          </li>
        ))}
      </ul>
      {saved && <p className="mt-2 text-xs text-emerald-700">✓ Guardado</p>}
    </section>
  );
}
