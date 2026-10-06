"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { User } from "@/lib/types";
import { Avatar } from "./Avatar";
import { Modal, inputCls } from "./Modal";

let cached: boolean | null = null;
/** ¿Hay clave de IA configurada? (se consulta una vez) */
export function useAiEnabled() {
  const [on, setOn] = useState(cached ?? false);
  useEffect(() => {
    if (cached !== null) return;
    api<{ enabled: boolean }>("/api/ai")
      .then((r) => {
        cached = r.enabled;
        setOn(r.enabled);
      })
      .catch(() => {});
  }, []);
  return on;
}

export type Suggestion = { title: string; description: string; estimateHours: number | null; assigneeId: string | null };

/** Botón «Sugerir subtareas con IA» + lista para elegir cuáles agregar. */
export function AiSubtaskSuggest({
  title,
  description,
  people,
  existing,
  onAdd,
}: {
  title: string;
  description: string;
  people: User[];
  existing: string[];
  onAdd: (s: Suggestion[]) => Promise<void> | void;
}) {
  const enabled = useAiEnabled();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [list, setList] = useState<(Suggestion & { on: boolean })[] | null>(null);
  if (!enabled) return null;

  async function ask() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ subtasks: Suggestion[] }>("/api/ai/subtasks", {
        method: "POST",
        body: JSON.stringify({ title, description, existing, people: people.map((p) => ({ id: p.id, name: p.name })) }),
      });
      setList(r.subtasks.map((s) => ({ ...s, on: true })));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function add() {
    if (!list) return;
    setBusy(true);
    try {
      await onAdd(list.filter((s) => s.on).map(({ on: _on, ...s }) => s));
      setList(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const who = (id: string | null) => people.find((p) => p.id === id) ?? null;

  return (
    <div className="rounded-lg border border-violet-200 bg-violet-50/60 p-3">
      {!list ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={ask}
            disabled={busy || title.trim().length < 3}
            className="rounded-md bg-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-500 disabled:opacity-50"
          >
            {busy ? "Pensando…" : "✨ Sugerir subtareas con IA"}
          </button>
          <span className="text-xs text-violet-900/70">
            {title.trim().length < 3
              ? "Escribe primero el título (y si quieres, la descripción)."
              : people.length > 1
                ? "Propone pasos y los reparte entre los responsables."
                : "Propone pasos a partir del título y la descripción."}
          </span>
        </div>
      ) : (
        <div>
          <p className="mb-2 text-xs font-medium text-violet-900">Sugerencias de la IA — elige cuáles agregar:</p>
          <ul className="space-y-1">
            {list.map((s, i) => (
              <li key={i}>
                <label className="flex items-start gap-2 rounded px-1 py-1 text-sm hover:bg-white/60">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={s.on}
                    onChange={(e) => setList(list.map((x, k) => (k === i ? { ...x, on: e.target.checked } : x)))}
                  />
                  <span className="min-w-0 flex-1">
                    {s.title}
                    {s.description && <span className="block text-xs text-slate-500">{s.description}</span>}
                  </span>
                  {s.estimateHours && <span className="shrink-0 text-xs text-slate-500">{s.estimateHours} h</span>}
                  {who(s.assigneeId) && <Avatar user={who(s.assigneeId)} size={18} />}
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setList(null)} className="rounded-md px-2.5 py-1 text-xs hover:bg-white/60">
              Descartar
            </button>
            <button type="button" onClick={ask} disabled={busy} className="rounded-md px-2.5 py-1 text-xs text-violet-800 hover:bg-white/60">
              Otra propuesta
            </button>
            <button
              type="button"
              onClick={add}
              disabled={busy || !list.some((s) => s.on)}
              className="rounded-md bg-violet-600 px-3 py-1 text-xs font-medium text-white hover:bg-violet-500 disabled:opacity-50"
            >
              Agregar {list.filter((s) => s.on).length}
            </button>
          </div>
        </div>
      )}
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
      <p className="mt-2 text-[10px] text-violet-900/50">Revisa siempre lo que propone la IA antes de asignarlo.</p>
    </div>
  );
}

/** Botón + ventana para redactar el resumen semanal (Métricas). */
export function AiSummaryButton({ days, projectId }: { days: number | null; projectId?: string }) {
  const enabled = useAiEnabled();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  if (!enabled) return null;
  const period = days ?? 7;

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ text: string }>("/api/ai/summary", { method: "POST", body: JSON.stringify({ days: period, projectId: projectId ?? null }) });
      setText(r.text);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          if (!text) generate();
        }}
        className="rounded-md bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-500"
      >
        ✨ Redactar resumen
      </button>
      {open && (
        <Modal title={`Resumen del equipo · últimos ${period} días`} onClose={() => setOpen(false)}>
          {busy && !text ? (
            <p className="py-8 text-center text-sm text-slate-500">Redactando con IA…</p>
          ) : (
            <textarea
              className={`${inputCls} min-h-72 text-sm leading-relaxed`}
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-label="Resumen (puedes editarlo)"
            />
          )}
          {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
          <p className="mt-2 text-xs text-slate-500">Puedes editarlo antes de copiarlo. Revisa las cifras: la IA puede equivocarse.</p>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" onClick={generate} disabled={busy} className="rounded-md px-3 py-1.5 text-sm hover:bg-slate-100 disabled:opacity-50">
              {busy ? "Redactando…" : "Volver a redactar"}
            </button>
            <button
              type="button"
              disabled={!text}
              onClick={async () => {
                await navigator.clipboard.writeText(text).catch(() => {});
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
              className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {copied ? "✓ Copiado" : "Copiar texto"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
