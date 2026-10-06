"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";

export type FilterPayload = {
  projectId: string;
  sprint: string;
  filters: { assigneeId: string; priority: string; q: string; mine: boolean; tagId: string; due: string };
};
type Saved = { id: string; name: string; shared: boolean; mine: boolean; owner: string | null; payload: FilterPayload };

/** Menú «Filtros guardados»: aplicar, guardar la vista actual (personal o compartida) y borrar. */
export function SavedFilters({
  current,
  onApply,
  canShare,
  isAdmin,
}: {
  current: FilterPayload;
  onApply: (p: FilterPayload) => void;
  canShare: boolean;
  isAdmin: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Saved[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const load = useCallback(() => api<Saved[]>("/api/filters").then(setList).catch((e) => setError(e.message)), []);
  useEffect(() => {
    if (open && !list) load();
  }, [open, list, load]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && (setOpen(false), setSaving(false));
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api("/api/filters", { method: "POST", body: JSON.stringify({ name, shared, payload: current }) });
      setSaving(false);
      setName("");
      setShared(false);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  async function remove(f: Saved) {
    if (!window.confirm(`¿Borrar el filtro «${f.name}»?${f.shared ? " Dejará de verse para todo el equipo." : ""}`)) return;
    try {
      await api(`/api/filters/${f.id}`, { method: "DELETE" });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const mine = (list ?? []).filter((f) => f.mine);
  const team = (list ?? []).filter((f) => !f.mine);
  const row = (f: Saved) => (
    <li key={f.id} className="group flex items-center gap-1">
      <button
        onClick={() => {
          onApply(f.payload);
          setOpen(false);
        }}
        className="min-w-0 flex-1 truncate rounded px-2 py-1.5 text-left text-sm hover:bg-slate-100"
        title={f.owner && !f.mine ? `Compartido por ${f.owner}` : undefined}
      >
        {f.shared && <span className="mr-1 text-xs" aria-label="compartido">👥</span>}
        {f.name}
        {!f.mine && f.owner && <span className="ml-1 text-xs text-slate-400">· {f.owner.split(" ")[0]}</span>}
      </button>
      {(f.mine || (f.shared && isAdmin)) && (
        <button onClick={() => remove(f)} aria-label={`Borrar ${f.name}`} className="rounded px-1.5 text-slate-300 hover:text-red-600 group-hover:text-slate-400">
          ✕
        </button>
      )}
    </li>
  );

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
      >
        ★ Filtros guardados
      </button>
      {open && (
        <div className="absolute left-0 z-30 mt-1 w-72 rounded-lg border border-slate-200 bg-white p-2 shadow-lg">
          {!list && <p className="px-2 py-1 text-sm text-slate-500">Cargando…</p>}
          {list && !list.length && <p className="px-2 py-1 text-sm text-slate-500">Aún no hay filtros guardados.</p>}
          {mine.length > 0 && (
            <>
              <p className="px-2 pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Míos</p>
              <ul>{mine.map(row)}</ul>
            </>
          )}
          {team.length > 0 && (
            <>
              <p className="px-2 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Del equipo</p>
              <ul>{team.map(row)}</ul>
            </>
          )}
          <div className="mt-2 border-t border-slate-100 pt-2">
            {saving ? (
              <form onSubmit={save} className="space-y-2 px-1">
                <input
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nombre, ej: «Urgentes de Backend»"
                  maxLength={60}
                  className="w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
                />
                {canShare && (
                  <label className="flex items-center gap-1.5 text-xs text-slate-600">
                    <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
                    Compartir con el equipo
                  </label>
                )}
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setSaving(false)} className="rounded px-2 py-1 text-xs hover:bg-slate-100">
                    Cancelar
                  </button>
                  <button type="submit" disabled={!name.trim()} className="rounded bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white disabled:opacity-50">
                    Guardar
                  </button>
                </div>
              </form>
            ) : (
              <button onClick={() => setSaving(true)} className="w-full rounded px-2 py-1.5 text-left text-sm font-medium text-indigo-700 hover:bg-indigo-50">
                + Guardar la vista actual
              </button>
            )}
            {error && <p className="px-2 pt-1 text-xs text-red-600">{error}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
