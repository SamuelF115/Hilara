"use client";

import { useRef, useState } from "react";
import { PRIORITY_LABELS } from "@/lib/constants";
import { formatDate } from "@/lib/client";
import { Modal } from "./Modal";

/** Descarga un archivo devuelto por la API (POST o GET). */
export async function download(url: string, init: RequestInit = {}, fallbackName = "archivo.xlsx") {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("Content-Type", "application/json");
  const res = await fetch(url, { ...init, headers, credentials: "same-origin" });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Error ${res.status}`);
  const blob = await res.blob();
  const name = decodeURIComponent(res.headers.get("content-disposition")?.match(/filename\*=UTF-8''([^;]+)/)?.[1] ?? fallbackName);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function ExportButton({ label, run, className = "" }: { label: string; run: () => Promise<void>; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr(null);
          try {
            await run();
          } catch (e) {
            setErr((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
        className={`rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50 ${className}`}
      >
        {busy ? "Generando…" : label}
      </button>
      {err && <span className="absolute right-0 top-full z-10 mt-1 w-56 rounded bg-red-50 px-2 py-1 text-xs text-red-700 shadow">{err}</span>}
    </span>
  );
}

// ─── Importar ────────────────────────────────────────────────────────────────

type Row = {
  row: number;
  title: string;
  assigneeNames: string[];
  priority: keyof typeof PRIORITY_LABELS;
  dueDate: string | null;
  size: string | null;
  tags: string[];
  subtasks: { title: string }[];
  errors: string[];
  warnings: string[];
};
type Result = { errors: string[]; rows: Row[]; newTags: string[]; valid: number; invalid: number; created: number };

export function ImportModal({
  onClose,
  onImported,
  projects = [],
  defaultProjectId = "",
}: {
  onClose: () => void;
  onImported: () => void;
  /** proyectos donde puede crear tareas */
  projects?: { id: string; name: string }[];
  defaultProjectId?: string;
}) {
  const [projectId, setProjectId] = useState(defaultProjectId || projects[0]?.id || "");
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [onlyProblems, setOnlyProblems] = useState(false);

  async function send(f: File, mode: "preview" | "commit") {
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", f);
      fd.append("mode", mode);
      if (projectId) fd.append("projectId", projectId);
      const r = await fetch("/api/import", { method: "POST", body: fd, credentials: "same-origin" });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error ?? `Error ${r.status}`);
      setRes(data);
      if (mode === "commit" && data.created) onImported();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const done = !!res?.created;
  const shown = res ? (onlyProblems ? res.rows.filter((r) => r.errors.length || r.warnings.length) : res.rows) : [];

  return (
    <Modal title="Importar tareas desde Excel o CSV" onClose={onClose} size="xl">
      {!done && (
        <div className="space-y-3">
          <ol className="list-inside list-decimal space-y-1 text-sm text-slate-600">
            <li>
              Descarga la{" "}
              <button
                type="button"
                className="font-medium text-indigo-600 hover:underline"
                onClick={() => download("/api/import/template", {}, "plantilla.xlsx").catch((e) => setError(e.message))}
              >
                plantilla de Excel
              </button>{" "}
              (trae ejemplos e instrucciones).
            </li>
            <li>Llénala: una fila por tarea; responsables por email; subtareas en la columna o en la hoja «Subtareas».</li>
            <li>Súbela aquí, revisa la vista previa y confirma.</li>
          </ol>
          {projects.length > 1 && (
            <label className="flex items-center gap-2 text-sm">
              <span className="text-slate-600">Crear las tareas en el proyecto</span>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files[0];
              if (f) (setFile(f), setRes(null), send(f, "preview"));
            }}
            className="flex flex-col items-center gap-2 rounded-lg border-2 border-dashed border-slate-300 px-4 py-6 text-center"
          >
            <input
              ref={input}
              type="file"
              accept=".xlsx,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) (setFile(f), setRes(null), send(f, "preview"));
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => input.current?.click()}
              disabled={busy}
              className="rounded-md bg-slate-800 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-900 disabled:opacity-50"
            >
              {file ? "Elegir otro archivo" : "Elegir archivo"}
            </button>
            <p className="text-xs text-slate-500">{file ? file.name : "o arrástralo aquí · .xlsx o .csv · máx. 5 MB y 500 tareas"}</p>
          </div>
        </div>
      )}

      {busy && <p className="mt-3 text-sm text-slate-500">Procesando…</p>}
      {error && <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {res && (
        <div className="mt-4 space-y-3">
          {done ? (
            <div className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              <p className="font-semibold">✓ Se importaron {res.created} tareas.</p>
              {res.invalid > 0 && <p>{res.invalid} filas con errores no se importaron (corrígelas y súbelas de nuevo).</p>}
              {res.newTags.length > 0 && <p>Etiquetas nuevas: {res.newTags.join(", ")}.</p>}
            </div>
          ) : (
            <>
              {res.errors.map((e) => (
                <p key={e} className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                  {e}
                </p>
              ))}
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-700">{res.valid} listas</span>
                {res.invalid > 0 && <span className="rounded-full bg-red-50 px-2.5 py-0.5 font-medium text-red-700">{res.invalid} con errores</span>}
                {res.newTags.length > 0 && <span className="text-xs text-slate-500">Se crearán etiquetas: {res.newTags.join(", ")}</span>}
                <label className="ml-auto flex items-center gap-1.5 text-xs text-slate-600">
                  <input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} /> Solo filas con avisos
                </label>
              </div>
            </>
          )}
          {!done && (
            <div className="max-h-[45vh] overflow-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[720px] text-xs">
                <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
                  <tr>
                    <th className="px-2 py-1.5 font-medium">Fila</th>
                    <th className="px-2 py-1.5 font-medium">Tarea</th>
                    <th className="px-2 py-1.5 font-medium">Responsables</th>
                    <th className="px-2 py-1.5 font-medium">Prioridad</th>
                    <th className="px-2 py-1.5 font-medium">Vence</th>
                    <th className="px-2 py-1.5 font-medium">Subt.</th>
                    <th className="px-2 py-1.5 font-medium">Avisos</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shown.map((r) => (
                    <tr key={r.row} className={r.errors.length ? "bg-red-50/50" : ""}>
                      <td className="px-2 py-1.5 tabular-nums text-slate-400">{r.row}</td>
                      <td className="px-2 py-1.5 font-medium">
                        {r.title || <em className="text-slate-400">(sin título)</em>}
                        {r.tags.length > 0 && <span className="block font-normal text-slate-500">{r.tags.join(", ")}</span>}
                      </td>
                      <td className="px-2 py-1.5">{r.assigneeNames.join(", ") || "—"}</td>
                      <td className="px-2 py-1.5">{PRIORITY_LABELS[r.priority]}</td>
                      <td className="px-2 py-1.5">{r.dueDate ? formatDate(r.dueDate) : "—"}</td>
                      <td className="px-2 py-1.5 tabular-nums">{r.subtasks.length || "—"}</td>
                      <td className="px-2 py-1.5">
                        {r.errors.map((e) => (
                          <span key={e} className="block text-red-700">✕ {e}</span>
                        ))}
                        {r.warnings.map((w) => (
                          <span key={w} className="block text-amber-700">⚠ {w}</span>
                        ))}
                        {!r.errors.length && !r.warnings.length && <span className="text-emerald-700">✓</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm hover:bg-slate-100">
          {done ? "Cerrar" : "Cancelar"}
        </button>
        {!done && res && !res.errors.length && res.valid > 0 && file && (
          <button
            type="button"
            disabled={busy}
            onClick={() => send(file, "commit")}
            className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            Importar {res.valid} {res.valid === 1 ? "tarea" : "tareas"}
            {res.invalid > 0 && " (omitir las que tienen errores)"}
          </button>
        )}
      </div>
    </Modal>
  );
}
