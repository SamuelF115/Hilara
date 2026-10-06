"use client";

import { useCallback, useEffect, useState } from "react";
import { api, timeAgo } from "@/lib/client";

type Session = { id: string; userAgent: string | null; ip: string | null; createdAt: string; lastSeenAt: string | null; current: boolean };

/** "Chrome en Windows" a partir del user-agent. */
export function describeDevice(ua: string | null) {
  if (!ua) return { name: "Dispositivo desconocido", mobile: false };
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "Navegador";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad/.test(ua)
        ? "iPhone/iPad"
        : /Mac OS X/.test(ua)
          ? "Mac"
          : /Linux/.test(ua)
            ? "Linux"
            : "otro sistema";
  return { name: `${browser} en ${os}`, mobile: /Android|iPhone|iPad|Mobile/.test(ua) };
}

export function SessionsPanel() {
  const [list, setList] = useState<Session[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => api<Session[]>("/api/me/sessions").then(setList).catch((e) => setError(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setError(null);
    setMsg(null);
    try {
      await fn();
      setMsg(ok);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const others = list?.filter((s) => !s.current).length ?? 0;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 md:col-span-2">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Sesiones activas</h2>
          <p className="text-xs text-slate-500">Dispositivos donde tu cuenta está abierta. Si no reconoces alguno, ciérralo y cambia tu contraseña.</p>
        </div>
        {others > 0 && (
          <button
            onClick={() =>
              window.confirm(`¿Cerrar sesión en los otros ${others} dispositivos?`) &&
              run(() => api("/api/me/sessions", { method: "DELETE" }), "Se cerraron las demás sesiones.")
            }
            className="rounded-md border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50"
          >
            Cerrar sesión en todos los demás
          </button>
        )}
      </div>
      {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
      {msg && <p className="mb-2 text-sm text-emerald-700">{msg}</p>}
      {!list ? (
        <p className="text-sm text-slate-500">Cargando…</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {list.map((s) => {
            const d = describeDevice(s.userAgent);
            return (
              <li key={s.id} className="flex items-center gap-3 px-3 py-2.5">
                <span className="text-xl" aria-hidden>
                  {d.mobile ? "📱" : "💻"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {d.name}
                    {s.current && <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">Este dispositivo</span>}
                  </p>
                  <p className="text-xs text-slate-500">
                    {s.lastSeenAt ? `Activa ${timeAgo(s.lastSeenAt)}` : `Iniciada ${timeAgo(s.createdAt)}`}
                    {s.ip && <> · <span className="font-mono">{s.ip}</span></>}
                  </p>
                </div>
                {!s.current && (
                  <button
                    onClick={() => run(() => api(`/api/me/sessions/${s.id}`, { method: "DELETE" }), "Sesión cerrada.")}
                    className="shrink-0 rounded px-2 py-1 text-xs text-red-600 hover:bg-red-50"
                  >
                    Cerrar
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
