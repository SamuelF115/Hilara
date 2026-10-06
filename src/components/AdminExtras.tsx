"use client";

import { useCallback, useEffect, useState } from "react";
import { TAG_COLORS } from "@/lib/constants";
import { api, timeAgo } from "@/lib/client";
import type { RecurringRule, Tag, Template } from "@/lib/types";
import { inputCls } from "./Modal";

// ─── Etiquetas ───────────────────────────────────────────────────────────────

export function TagManager() {
  const [tags, setTags] = useState<Tag[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => api<Tag[]>("/api/tags").then(setTags).catch((e) => setError(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <header className="border-b border-slate-100 px-4 py-3">
        <h2 className="font-semibold">Etiquetas</h2>
        <p className="text-xs text-slate-500">
          Para clasificar tareas y filtrarlas. Con fecha meta, sirven de «proyecto» para el burndown en Métricas.
        </p>
      </header>
      <ul className="divide-y divide-slate-100">
        {tags.length === 0 && <li className="px-4 py-3 text-sm text-slate-500">Aún no hay etiquetas.</li>}
        {tags.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2">
            <div className="flex gap-1" role="radiogroup" aria-label={`Color de ${t.name}`}>
              {TAG_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={t.color === c}
                  onClick={() => run(() => api(`/api/tags/${t.id}`, { method: "PATCH", body: JSON.stringify({ color: c }) }))}
                  className={`h-3.5 w-3.5 rounded-full ${t.color === c ? "ring-2 ring-slate-400 ring-offset-1" : ""}`}
                  style={{ background: c }}
                />
              ))}
            </div>

            <input
              defaultValue={t.name}
              className="min-w-0 flex-1 rounded border border-transparent px-1.5 py-0.5 text-sm hover:border-slate-300 focus:border-indigo-500 focus:outline-none"
              onBlur={(e) =>
                e.target.value.trim() &&
                e.target.value.trim() !== t.name &&
                run(() => api(`/api/tags/${t.id}`, { method: "PATCH", body: JSON.stringify({ name: e.target.value.trim() }) }))
              }
              aria-label="Nombre de la etiqueta"
            />
            <button
              type="button"
              onClick={() =>
                window.confirm(`¿Eliminar la etiqueta «${t.name}»? Se quitará de todas las tareas.`) &&
                run(() => api(`/api/tags/${t.id}`, { method: "DELETE" }))
              }
              className="text-xs text-red-600 hover:underline"
            >
              Eliminar
            </button>
            <label className="flex w-full items-center gap-1 pl-[2px] text-[11px] text-slate-500">
              Fecha meta:
              <input
                type="date"
                defaultValue={t.targetDate ?? ""}
                title="Fecha meta (para el burndown en Métricas)"
                aria-label={`Fecha meta de ${t.name}`}
                className="rounded border border-transparent bg-transparent px-1 py-0.5 text-[11px] text-slate-600 hover:border-slate-300 focus:border-indigo-500 focus:outline-none"
                onChange={(e) =>
                  run(() => api(`/api/tags/${t.id}`, { method: "PATCH", body: JSON.stringify({ targetDate: e.target.value || null }) }))
                }
              />
            </label>
          </li>
        ))}
      </ul>
      <form
        className="flex gap-2 border-t border-slate-100 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          run(() => api("/api/tags", { method: "POST", body: JSON.stringify({ name: name.trim() }) })).then(() => setName(""));
        }}
      >
        <input className={inputCls} placeholder="Nueva etiqueta (ej. Backend)" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="shrink-0 rounded-md bg-slate-800 px-3 text-sm text-white hover:bg-slate-900">Crear</button>
      </form>
      {error && <p className="px-4 pb-3 text-xs text-red-600">{error}</p>}
    </section>
  );
}

// ─── Monitoreo de errores ───────────────────────────────────────────────────

type ErrorLog = {
  id: string;
  source: "server" | "client";
  message: string;
  detail: string;
  path: string | null;
  userName: string | null;
  createdAt: string;
};

export function ErrorMonitor() {
  const [rows, setRows] = useState<ErrorLog[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => api<ErrorLog[]>("/api/errors").then(setRows).catch((e) => setError(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);

  const last24 = rows?.filter((r) => Date.now() - new Date(r.createdAt).getTime() < 86_400_000).length ?? 0;

  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white">
      <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div>
          <h2 className="font-semibold">Errores recientes</h2>
          <p className="text-xs text-slate-500">
            Fallos del servidor y de la interfaz (se guardan 30 días).{" "}
            {rows && (last24 ? <strong className="text-[var(--bad-text)]">{last24} en las últimas 24 h.</strong> : "Ninguno en las últimas 24 h.")}
          </p>
        </div>
        <div className="flex shrink-0 gap-2 text-xs">
          <button onClick={load} className="rounded px-2 py-1 text-slate-600 hover:bg-slate-100">
            Actualizar
          </button>
          {rows && rows.length > 0 && (
            <button
              onClick={() =>
                window.confirm("¿Borrar todo el registro de errores?") &&
                api("/api/errors", { method: "DELETE" })
                  .then(load)
                  .catch((e) => setError(e.message))
              }
              className="rounded px-2 py-1 text-red-600 hover:bg-red-50"
            >
              Limpiar
            </button>
          )}
        </div>
      </header>
      {error && <p className="px-4 py-2 text-xs text-red-600">{error}</p>}
      {!rows ? (
        <p className="px-4 py-6 text-sm text-slate-500">Cargando…</p>
      ) : rows.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-emerald-700">✓ Sin errores registrados.</p>
      ) : (
        <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
          {rows.map((r) => (
            <li key={r.id} className="px-4 py-2">
              <button onClick={() => setOpen(open === r.id ? null : r.id)} className="w-full text-left">
                <span className="flex items-center gap-2 text-xs text-slate-500">
                  <span
                    className={`rounded px-1.5 py-0.5 font-medium ${
                      r.source === "server" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"
                    }`}
                  >
                    {r.source === "server" ? "Servidor" : "Navegador"}
                  </span>
                  {timeAgo(r.createdAt)}
                  {r.userName && <span>· {r.userName}</span>}
                  {r.path && <span className="truncate">· {r.path}</span>}
                </span>
                <span className="mt-0.5 block truncate text-sm">{r.message}</span>
              </button>
              {open === r.id && r.detail && (
                <pre className="mt-2 max-h-48 overflow-auto rounded bg-slate-50 p-2 text-[11px] leading-snug text-slate-700">
                  {r.detail}
                </pre>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ─── Tareas recurrentes ─────────────────────────────────────────────────────

export function RecurringManager() {
  const [rows, setRows] = useState<RecurringRule[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => api<RecurringRule[]>("/api/recurring").then(setRows).catch((e) => setError(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);

  async function run(fn: () => Promise<unknown>, msg?: string) {
    setError(null);
    setNotice(null);
    try {
      await fn();
      await load();
      if (msg) setNotice(msg);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const fmt = (d: string) =>
    new Date(d).toLocaleDateString("es-CO", { weekday: "short", day: "numeric", month: "short" });

  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white">
      <header className="border-b border-slate-100 px-4 py-3">
        <h2 className="font-semibold">Tareas recurrentes</h2>
        <p className="text-xs text-slate-500">
          Se crean solas en cada fecha. Para crear una: «Nueva tarea» → Repetir.
        </p>
      </header>
      {error && <p className="px-4 py-2 text-xs text-red-600">{error}</p>}
      {notice && <p className="px-4 py-2 text-xs text-emerald-700">{notice}</p>}
      {!rows ? (
        <p className="px-4 py-6 text-sm text-slate-500">Cargando…</p>
      ) : rows.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-slate-500">No hay tareas recurrentes.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map((r) => (
            <li key={r.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 ${r.active ? "" : "opacity-60"}`}>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{r.name}</p>
                <p className="text-xs text-slate-500">
                  {r.summary}
                  {r.assignees.length > 0 && ` · ${r.assignees.join(", ")}`}
                  {r.subtasks > 0 && ` · ${r.subtasks} subtareas`}
                </p>
                <p className="text-xs text-slate-500">
                  {r.active ? <>Próxima: <strong className="font-medium text-slate-700">{fmt(r.nextRunAt)}</strong></> : "En pausa"}
                </p>
              </div>
              <div className="flex shrink-0 gap-1 text-xs">
                <button
                  onClick={() => run(() => api(`/api/recurring/${r.id}`, { method: "PATCH", body: JSON.stringify({ runNow: true }) }), `Se creó «${r.name}» para hoy.`)}
                  className="rounded px-2 py-1 text-slate-600 hover:bg-slate-100"
                >
                  Crear ahora
                </button>
                <button
                  onClick={() => run(() => api(`/api/recurring/${r.id}`, { method: "PATCH", body: JSON.stringify({ active: !r.active }) }))}
                  className="rounded px-2 py-1 text-slate-600 hover:bg-slate-100"
                >
                  {r.active ? "Pausar" : "Reanudar"}
                </button>
                <button
                  onClick={() =>
                    window.confirm(`¿Eliminar la repetición «${r.name}»? Las tareas ya creadas se conservan.`) &&
                    run(() => api(`/api/recurring/${r.id}`, { method: "DELETE" }))
                  }
                  className="rounded px-2 py-1 text-red-600 hover:bg-red-50"
                >
                  Eliminar
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ─── Plantillas ──────────────────────────────────────────────────────────────

export function TemplateManager() {
  const [rows, setRows] = useState<Template[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api<Template[]>("/api/templates").then(setRows).catch((e) => setError(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white">
      <header className="border-b border-slate-100 px-4 py-3">
        <h2 className="font-semibold">Plantillas de tareas</h2>
        <p className="text-xs text-slate-500">
          Se guardan desde una tarea («Guardar como plantilla») y se usan al crear una nueva.
        </p>
      </header>
      {error && <p className="px-4 py-2 text-xs text-red-600">{error}</p>}
      {!rows ? (
        <p className="px-4 py-6 text-sm text-slate-500">Cargando…</p>
      ) : rows.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-slate-500">Aún no hay plantillas.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map((t) => (
            <li key={t.id} className="flex items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{t.name}</p>
                <p className="truncate text-xs text-slate-500">
                  {t.task.subtasks.length} subtareas
                  {t.task.subtasks.some((s) => s.estimateHours) &&
                    ` · ${t.task.subtasks.reduce((a, s) => a + (s.estimateHours ?? 0), 0)} h estimadas`}
                  {t.task.title && t.task.title !== t.name && ` · «${t.task.title}»`}
                </p>
              </div>
              <button
                onClick={() =>
                  window.confirm(`¿Eliminar la plantilla «${t.name}»?`) &&
                  api(`/api/templates/${t.id}`, { method: "DELETE" })
                    .then(load)
                    .catch((e) => setError(e.message))
                }
                className="shrink-0 text-xs text-red-600 hover:underline"
              >
                Eliminar
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ─── Papelera ────────────────────────────────────────────────────────────────

type TrashItem = {
  id: string;
  title: string;
  status: string;
  deletedAt: string;
  deletedBy: string | null;
  subtasks: number;
  purgeAt: string;
};

export function TrashManager({ admin }: { admin: boolean }) {
  const [data, setData] = useState<{ days: number; items: TrashItem[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => api<{ days: number; items: TrashItem[] }>("/api/trash").then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);

  async function run(id: string, fn: () => Promise<unknown>) {
    setBusy(id);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  const daysLeft = (iso: string) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));

  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white">
      <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div>
          <h2 className="font-semibold">Papelera</h2>
          <p className="text-xs text-slate-500">
            Las tareas eliminadas se pueden restaurar durante {data?.days ?? 30} días; después se borran solas.
          </p>
        </div>
        {admin && !!data?.items.length && (
          <button
            onClick={() =>
              window.confirm(`¿Vaciar la papelera? Se borrarán definitivamente ${data.items.length} tareas con sus archivos. No se puede deshacer.`) &&
              run("all", () => api("/api/trash", { method: "DELETE" }))
            }
            className="shrink-0 rounded px-2 py-1 text-xs text-red-600 hover:bg-red-50"
          >
            Vaciar
          </button>
        )}
      </header>
      {error && <p className="px-4 py-2 text-xs text-red-600">{error}</p>}
      {!data ? (
        <p className="px-4 py-6 text-sm text-slate-500">Cargando…</p>
      ) : data.items.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-slate-500">La papelera está vacía.</p>
      ) : (
        <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
          {data.items.map((t) => (
            <li key={t.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 ${busy === t.id ? "opacity-50" : ""}`}>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{t.title}</p>
                <p className="text-xs text-slate-500">
                  Eliminada {timeAgo(t.deletedAt)}
                  {t.deletedBy && ` por ${t.deletedBy.split(" ")[0]}`}
                  {t.subtasks > 0 && ` · ${t.subtasks} subtareas`} · se borra en {daysLeft(t.purgeAt)} d
                </p>
              </div>
              <div className="flex shrink-0 gap-1 text-xs">
                <button
                  onClick={() => run(t.id, () => api(`/api/trash/${t.id}`, { method: "POST" }))}
                  className="rounded px-2 py-1 font-medium text-indigo-600 hover:bg-indigo-50"
                >
                  Restaurar
                </button>
                <button
                  onClick={() =>
                    window.confirm(`¿Borrar definitivamente «${t.title}»? Se perderán sus comentarios, historial y archivos.`) &&
                    run(t.id, () => api(`/api/trash/${t.id}`, { method: "DELETE" }))
                  }
                  className="rounded px-2 py-1 text-red-600 hover:bg-red-50"
                >
                  Borrar
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ─── Auditoría ───────────────────────────────────────────────────────────────

type AuditRow = {
  id: string;
  actorName: string | null;
  action: string;
  summary: string;
  details: Record<string, unknown> | null;
  ip: string | null;
  createdAt: string;
};

const AUDIT_GROUPS: [string, string, string[]][] = [
  ["", "Todo", []],
  ["security", "Accesos", ["LOGIN", "LOGIN_FAILED", "LOGOUT_ALL", "SESSION_REVOKED", "PASSWORD_CHANGED", "PASSWORD_RESET", "PASSWORD_RESET_REQUESTED", "USER_SESSIONS_CLOSED"]],
  ["team", "Equipo", ["USER_CREATED", "USER_UPDATED", "USER_ROLE", "USER_DISABLED", "USER_ENABLED", "USER_DELETED", "CAPACITY"]],
  ["data", "Datos", ["TASK_DELETED", "TASK_RESTORED", "TASK_PURGED", "TASKS_IMPORTED", "TAG_DELETED", "TEMPLATE_DELETED", "RECURRING_DELETED"]],
  ["system", "Sistema", ["BACKUP_CREATED", "BACKUP_DOWNLOADED"]],
  ["projects", "Proyectos", ["PROJECT_CREATED", "PROJECT_UPDATED", "PROJECT_ARCHIVED", "PROJECT_DELETED", "SPRINT_STARTED", "SPRINT_CLOSED"]],
];
const AUDIT_TONE: Record<string, string> = {
  LOGIN_FAILED: "bg-red-50 text-red-700",
  USER_DELETED: "bg-red-50 text-red-700",
  TASK_PURGED: "bg-red-50 text-red-700",
  PROJECT_DELETED: "bg-red-50 text-red-700",
  USER_ROLE: "bg-amber-50 text-amber-800",
  PASSWORD_RESET: "bg-amber-50 text-amber-800",
  USER_DISABLED: "bg-amber-50 text-amber-800",
};
const AUDIT_LABEL: Record<string, string> = {
  LOGIN: "Ingreso",
  LOGIN_FAILED: "Ingreso fallido",
  LOGOUT_ALL: "Cerró sesiones",
  SESSION_REVOKED: "Cerró sesión",
  PASSWORD_CHANGED: "Cambio de clave",
  PASSWORD_RESET: "Clave restablecida",
  PASSWORD_RESET_REQUESTED: "Pidió enlace",
  USER_SESSIONS_CLOSED: "Sesiones cerradas",
  USER_CREATED: "Alta",
  USER_UPDATED: "Edición",
  USER_ROLE: "Rol",
  USER_DISABLED: "Desactivado",
  USER_ENABLED: "Reactivado",
  USER_DELETED: "Baja",
  CAPACITY: "Capacidad",
  TASK_DELETED: "A papelera",
  TASK_RESTORED: "Restaurada",
  TASK_PURGED: "Borrado definitivo",
  TASKS_IMPORTED: "Importación",
  TAG_DELETED: "Etiqueta",
  TEMPLATE_DELETED: "Plantilla",
  RECURRING_DELETED: "Recurrente",
  BACKUP_CREATED: "Copia creada",
  BACKUP_DOWNLOADED: "Copia descargada",
  PROJECT_CREATED: "Proyecto nuevo",
  PROJECT_UPDATED: "Proyecto",
  PROJECT_ARCHIVED: "Archivado",
  PROJECT_DELETED: "Proyecto borrado",
  SPRINT_STARTED: "Sprint iniciado",
  SPRINT_CLOSED: "Sprint cerrado",
};

export function AuditLog() {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [group, setGroup] = useState("");
  const [q, setQ] = useState("");
  const [more, setMore] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchPage = useCallback(
    async (before?: string) => {
      const p = new URLSearchParams();
      if (q.trim()) p.set("q", q.trim());
      if (before) p.set("before", before);
      const list = await api<AuditRow[]>(`/api/audit?${p}`);
      const allowed = AUDIT_GROUPS.find(([k]) => k === group)?.[2] ?? [];
      return { list: allowed.length ? list.filter((r) => allowed.includes(r.action)) : list, raw: list };
    },
    [q, group],
  );

  useEffect(() => {
    const t = setTimeout(() => {
      fetchPage()
        .then(({ list, raw }) => {
          setRows(list);
          setMore(raw.length === 100);
        })
        .catch((e) => setError(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [fetchPage]);

  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white">
      <header className="border-b border-slate-100 px-4 py-3">
        <h2 className="font-semibold">Auditoría</h2>
        <p className="text-xs text-slate-500">Quién hizo qué: accesos, cambios en el equipo y borrados (se guarda 1 año).</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <div className="flex rounded-md bg-slate-100 p-0.5 text-xs" role="radiogroup" aria-label="Tipo">
            {AUDIT_GROUPS.map(([k, label]) => (
              <button
                key={k}
                role="radio"
                aria-checked={group === k}
                onClick={() => setGroup(k)}
                className={`rounded px-2 py-0.5 ${group === k ? "bg-white font-medium shadow-sm" : "text-slate-500"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar persona o acción…"
            className="min-w-0 flex-1 rounded-md border border-slate-300 bg-transparent px-2 py-1 text-xs"
            aria-label="Buscar en auditoría"
          />
        </div>
      </header>
      {error && <p className="px-4 py-2 text-xs text-red-600">{error}</p>}
      {!rows ? (
        <p className="px-4 py-6 text-sm text-slate-500">Cargando…</p>
      ) : rows.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-slate-500">Sin registros.</p>
      ) : (
        <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
          {rows.map((r) => (
            <li key={r.id} className="px-4 py-2">
              <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                <span className={`rounded px-1.5 py-0.5 font-medium ${AUDIT_TONE[r.action] ?? "bg-slate-100 text-slate-700"}`}>
                  {AUDIT_LABEL[r.action] ?? r.action}
                </span>
                <span title={new Date(r.createdAt).toLocaleString("es-CO")}>{timeAgo(r.createdAt)}</span>
                {r.ip && <span className="font-mono text-[10px]">· {r.ip}</span>}
              </p>
              <p className="mt-0.5 text-sm">
                {r.actorName && !["LOGIN", "LOGIN_FAILED", "PASSWORD_CHANGED", "PASSWORD_RESET_REQUESTED", "LOGOUT_ALL", "SESSION_REVOKED"].includes(r.action) && (
                  <strong className="font-medium">{r.actorName} </strong>
                )}
                {r.summary}
              </p>
            </li>
          ))}
          {more && (
            <li className="px-4 py-2 text-center">
              <button
                onClick={async () => {
                  const { list, raw } = await fetchPage(rows[rows.length - 1]?.createdAt);
                  setRows([...rows, ...list.filter((x) => !rows.some((y) => y.id === x.id))]);
                  setMore(raw.length === 100);
                }}
                className="text-xs text-indigo-600 hover:underline"
              >
                Cargar más
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
