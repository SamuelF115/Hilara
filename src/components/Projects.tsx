"use client";

import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client";
import { isAdminRole, STATUS_LABELS, type Status } from "@/lib/constants";
import { activeSprint, daysLeftLabel, fmtRange, saveView, useProjects } from "@/lib/projectsClient";
import type { Project, Sprint, SprintReport, User } from "@/lib/types";
import { Modal, inputCls, labelCls } from "./Modal";
import { AssigneePicker, AvatarStack } from "./TaskExtras";
import { BurndownCard } from "./Planning";
import { debounce, useLive } from "@/lib/liveClient";

const PROJECT_COLORS = ["#b45309", "#1f2937", "#0ea5e9", "#14b8a6", "#22c55e", "#f59e0b", "#ef4444", "#ec4899", "#8b5cf6", "#64748b"];
const SPRINT_STATUS: Record<Sprint["status"], [string, string]> = {
  PLANNED: ["Planeado", "bg-slate-100 text-slate-600"],
  ACTIVE: ["En curso", "bg-indigo-100 text-indigo-800"],
  CLOSED: ["Cerrado", "bg-emerald-50 text-emerald-700"],
};
const fmtDay = (s: string) => s.split("-").reverse().join("/");
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (s: string, n: number) => {
  const [y, m, d] = s.split("-").map(Number);
  return ymd(new Date(y, m - 1, d + n));
};

function Progress({ done, total, color = "var(--series-1)" }: { done: number; total: number; color?: string }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
      </div>
      <span className="w-9 text-right text-xs tabular-nums text-slate-500">{pct}%</span>
    </div>
  );
}

/** Abre el tablero filtrado en este proyecto (y sprint). */
function openBoard(projectId: string, sprint = "all") {
  saveView({ projectId, sprint });
  window.location.href = "/";
}

export function ProjectsPage({ me }: { me: { id: string; role: string } }) {
  const admin = isAdminRole(me.role);
  const [showArchived, setShowArchived] = useState(false);
  const { projects, error, reload } = useProjects({ archived: showArchived });
  const [users, setUsers] = useState<User[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Project | "new" | null>(null);
  useEffect(() => {
    api<User[]>("/api/users").then(setUsers).catch(() => {});
  }, []);
  const selected = projects?.find((p) => p.id === selectedId) ?? null;
  const reloadSoon = useMemo(() => debounce(reload, 500), [reload]);
  useLive("projects", reloadSoon);
  useLive("tasks", reloadSoon);

  return (
    <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-5">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-semibold">Proyectos</h1>
        <p className="hidden text-sm text-slate-500 md:block">Agrupa las tareas por proyecto y planéalas en sprints.</p>
        <label className="ml-auto flex items-center gap-1.5 text-sm text-slate-600">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
          Ver archivados
        </label>
        <button
          onClick={() => setEditing("new")}
          className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700"
        >
          + Nuevo proyecto
        </button>
      </div>
      {error && <p className="mb-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {!projects ? (
        <p className="text-sm text-slate-500">Cargando…</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => {
            const sp = activeSprint(p);
            const on = p.id === selectedId;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedId(on ? null : p.id)}
                aria-expanded={on}
                className={`flex flex-col gap-2 rounded-xl border bg-white p-4 text-left shadow-sm transition hover:border-indigo-300 ${
                  on ? "border-indigo-400 ring-2 ring-indigo-100" : "border-slate-200"
                } ${p.archivedAt ? "opacity-60" : ""}`}
              >
                <div className="flex items-start gap-2">
                  <span className="mt-1 h-3 w-3 shrink-0 rounded" style={{ background: p.color }} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">
                      {p.name}
                      {p.isDefault && <span className="ml-1.5 text-xs font-normal text-slate-400">por defecto</span>}
                      {p.archivedAt && <span className="ml-1.5 text-xs font-normal text-slate-400">archivado</span>}
                    </p>
                    {p.description && <p className="line-clamp-2 text-xs text-slate-500">{p.description}</p>}
                  </div>
                  <AvatarStack users={p.members} size={22} max={4} />
                </div>
                <Progress done={p.counts.done} total={p.counts.total} color={p.color} />
                <p className="text-xs text-slate-500">
                  {p.counts.open} abiertas · {p.counts.done} hechas
                  {p.targetDate && <> · meta {fmtDay(p.targetDate)}</>}
                </p>
                <p className="text-xs">
                  {sp ? (
                    <span className="font-medium text-indigo-700">
                      ▶ {sp.name} · {daysLeftLabel(sp.endDate)}
                    </span>
                  ) : (
                    <span className="text-slate-400">Sin sprint en curso</span>
                  )}
                </p>
              </button>
            );
          })}
          {projects.length === 0 && <p className="text-sm text-slate-500">Aún no eres miembro de ningún proyecto.</p>}
        </div>
      )}

      {selected && (
        <ProjectDetail
          key={selected.id}
          project={selected}
          onEdit={() => setEditing(selected)}
          onChanged={reload}
        />
      )}

      {editing && (
        <ProjectForm
          project={editing === "new" ? null : editing}
          users={users}
          me={me}
          admin={admin}
          onClose={() => setEditing(null)}
          onSaved={(id) => {
            setEditing(null);
            if (id) setSelectedId(id);
            reload();
          }}
          onDeleted={() => {
            setEditing(null);
            setSelectedId(null);
            reload();
          }}
        />
      )}
    </main>
  );
}

// ─── Detalle: sprints ────────────────────────────────────────────────────────

function ProjectDetail({ project: p, onEdit, onChanged }: { project: Project; onEdit: () => void; onChanged: () => void }) {
  const [sprintForm, setSprintForm] = useState<Sprint | "new" | null>(null);
  const [closing, setClosing] = useState<Sprint | null>(null);
  const [report, setReport] = useState<{ sprint: Sprint; report: SprintReport } | null>(null);
  const [burn, setBurn] = useState<string | null>(activeSprint(p)?.id ?? null);
  const [error, setError] = useState<string | null>(null);
  const sprints = [...p.sprints].sort((a, b) => {
    const order = { ACTIVE: 0, PLANNED: 1, CLOSED: 2 } as const;
    return order[a.status] - order[b.status] || (a.status === "CLOSED" ? b.startDate.localeCompare(a.startDate) : a.startDate.localeCompare(b.startDate));
  });

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section className="mt-5 rounded-xl border border-slate-200 bg-white">
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
        <span className="h-3 w-3 rounded" style={{ background: p.color }} aria-hidden />
        <h2 className="font-semibold">{p.name}</h2>
        <span className="text-xs text-slate-500">
          {p.members.length} {p.members.length === 1 ? "miembro" : "miembros"}: {p.members.map((m) => m.name.split(" ")[0]).join(", ")}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          <button onClick={() => openBoard(p.id)} className="rounded-md border border-slate-300 px-2.5 py-1 text-sm hover:bg-slate-50">
            Ver en el tablero
          </button>
          {p.canManage && (
            <button onClick={onEdit} className="rounded-md border border-slate-300 px-2.5 py-1 text-sm hover:bg-slate-50">
              Editar proyecto
            </button>
          )}
          {p.canManage && !p.archivedAt && (
            <button
              onClick={() => setSprintForm("new")}
              className="rounded-md bg-indigo-600 px-2.5 py-1 text-sm font-medium text-white hover:bg-indigo-700"
            >
              + Planear sprint
            </button>
          )}
        </div>
      </header>
      {error && <p className="mx-4 mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {sprints.length === 0 ? (
        <p className="px-4 py-6 text-sm text-slate-500">
          Este proyecto aún no tiene sprints. Un sprint es un periodo corto (normalmente 1 o 2 semanas) con un grupo de tareas
          comprometidas; al cerrarlo ves qué se logró y lo pendiente pasa al siguiente.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {sprints.map((s) => {
            const [label, tone] = SPRINT_STATUS[s.status];
            const st = s.report ? { total: s.report.total, done: s.report.done } : s.stats ?? { total: 0, done: 0 };
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <div className="min-w-48 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{s.name}</span>
                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${tone}`}>{label}</span>
                    <span className="text-xs text-slate-500">
                      {fmtRange(s.startDate, s.endDate)}
                      {s.status === "ACTIVE" && ` · ${daysLeftLabel(s.endDate)}`}
                    </span>
                  </p>
                  {s.goal && <p className="mt-0.5 text-xs text-slate-500">🎯 {s.goal}</p>}
                </div>
                <div className="w-44 shrink-0">
                  <Progress done={st.done} total={st.total} color={p.color} />
                  <p className="text-[11px] text-slate-500">
                    {st.done} de {st.total} tareas
                    {s.stats && s.stats.points > 0 && ` · ${s.stats.pointsDone}/${s.stats.points} pts`}
                  </p>
                </div>
                <div className="flex flex-wrap justify-end gap-x-3 gap-y-1 text-sm sm:w-72">
                  {s.status !== "PLANNED" && (
                    <button onClick={() => setBurn(burn === s.id ? null : s.id)} className="text-slate-600 hover:underline">
                      {burn === s.id ? "Ocultar burndown" : "Burndown"}
                    </button>
                  )}
                  {s.status !== "CLOSED" && (
                    <button onClick={() => openBoard(p.id, s.status === "ACTIVE" ? "active" : s.id)} className="text-slate-600 hover:underline">
                      Tareas
                    </button>
                  )}
                  {s.status === "CLOSED" && s.report && (
                    <button onClick={() => setReport({ sprint: s, report: s.report! })} className="font-medium text-indigo-700 hover:underline">
                      Ver resumen
                    </button>
                  )}
                  {p.canManage && s.status !== "CLOSED" && (
                    <button onClick={() => setSprintForm(s)} className="text-slate-600 hover:underline">
                      Editar
                    </button>
                  )}
                  {p.canManage && s.status === "PLANNED" && (
                    <>
                      <button
                        onClick={() => act(() => api(`/api/sprints/${s.id}/start`, { method: "POST" }))}
                        className="font-medium text-indigo-700 hover:underline"
                      >
                        Iniciar
                      </button>
                      <button
                        onClick={() =>
                          window.confirm(`¿Borrar «${s.name}»? Sus tareas vuelven al backlog.`) &&
                          act(() => api(`/api/sprints/${s.id}`, { method: "DELETE" }))
                        }
                        className="text-red-600 hover:underline"
                      >
                        Borrar
                      </button>
                    </>
                  )}
                  {p.canManage && s.status === "ACTIVE" && (
                    <button onClick={() => setClosing(s)} className="font-medium text-indigo-700 hover:underline">
                      Cerrar sprint
                    </button>
                  )}
                </div>
                {burn === s.id && (
                  <div className="w-full">
                    <BurndownCard fixed={{ kind: "sprint", id: s.id }} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {sprintForm && (
        <SprintForm
          project={p}
          sprint={sprintForm === "new" ? null : sprintForm}
          onClose={() => setSprintForm(null)}
          onSaved={() => {
            setSprintForm(null);
            onChanged();
          }}
        />
      )}
      {closing && (
        <CloseSprint
          project={p}
          sprint={closing}
          onClose={() => setClosing(null)}
          onClosed={(r) => {
            setReport({ sprint: closing, report: r });
            setClosing(null);
            onChanged();
          }}
        />
      )}
      {report && <SprintReportModal sprint={report.sprint} report={report.report} onClose={() => setReport(null)} />}
    </section>
  );
}

// ─── Formularios ─────────────────────────────────────────────────────────────

function ProjectForm({
  project,
  users,
  me,
  admin,
  onClose,
  onSaved,
  onDeleted,
}: {
  project: Project | null;
  users: User[];
  me: { id: string };
  admin: boolean;
  onClose: () => void;
  onSaved: (id?: string) => void;
  onDeleted: () => void;
}) {
  const [name, setName] = useState(project?.name ?? "");
  const [color, setColor] = useState(project?.color ?? PROJECT_COLORS[0]);
  const [description, setDescription] = useState(project?.description ?? "");
  const [targetDate, setTargetDate] = useState(project?.targetDate ?? "");
  const [memberIds, setMemberIds] = useState<string[]>(project ? project.members.map((m) => m.id) : [me.id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>, after: () => void) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      after();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    const body = JSON.stringify({ name, color, description, targetDate: targetDate || null, memberIds });
    if (project) run(() => api(`/api/projects/${project.id}`, { method: "PATCH", body }), () => onSaved(project.id));
    else
      run(
        async () => {
          const p = await api<{ id: string }>("/api/projects", { method: "POST", body });
          onSaved(p.id);
        },
        () => {},
      );
  }

  return (
    <Modal title={project ? `Editar «${project.name}»` : "Nuevo proyecto"} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <div>
          <label className={labelCls}>Nombre</label>
          <input autoFocus className={inputCls} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </div>
        <div>
          <label className={labelCls}>Color</label>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Color">
            {PROJECT_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                aria-label={c}
                onClick={() => setColor(c)}
                className={`h-7 w-7 rounded-full ${color === c ? "ring-2 ring-slate-800 ring-offset-2" : ""}`}
                style={{ background: c }}
              />
            ))}
          </div>
        </div>
        <div>
          <label className={labelCls}>Descripción (opcional)</label>
          <textarea className={inputCls} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} />
        </div>
        <div>
          <label className={labelCls}>Fecha meta (opcional, para el burndown del proyecto)</label>
          <input type="date" className={inputCls} value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
        </div>
        <div>
          <label className={labelCls}>Miembros</label>
          <p className="mb-1.5 text-xs text-slate-500">
            Los líderes miembros gestionan sus tareas; los miembros ven las tareas que tienen asignadas. Quien recibe una tarea del
            proyecto entra automáticamente.
          </p>
          <AssigneePicker users={users} value={memberIds} onChange={setMemberIds} />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-3 text-sm">
            {project && !project.isDefault && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  run(
                    () => api(`/api/projects/${project.id}`, { method: "PATCH", body: JSON.stringify({ archived: !project.archivedAt }) }),
                    () => onSaved(project.id),
                  )
                }
                className="text-slate-600 hover:underline"
              >
                {project.archivedAt ? "Desarchivar" : "Archivar"}
              </button>
            )}
            {project && !project.isDefault && admin && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  window.confirm(
                    `¿Borrar el proyecto «${project.name}»? Sus ${project.counts.total} tareas pasarán a «General» y sus sprints se eliminan. No se puede deshacer.`,
                  ) && run(() => api(`/api/projects/${project.id}`, { method: "DELETE" }), onDeleted)
                }
                className="text-red-600 hover:underline"
              >
                Borrar
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm hover:bg-slate-100">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy || !name.trim()}
              className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {busy ? "Guardando…" : project ? "Guardar" : "Crear proyecto"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function SprintForm({ project, sprint, onClose, onSaved }: { project: Project; sprint: Sprint | null; onClose: () => void; onSaved: () => void }) {
  // por defecto: empieza el día siguiente al último sprint (o hoy) y dura 2 semanas
  const lastEnd = project.sprints.reduce<string | null>((m, s) => (!m || s.endDate > m ? s.endDate : m), null);
  const today = ymd(new Date());
  const defStart = lastEnd && addDays(lastEnd, 1) > today ? addDays(lastEnd, 1) : today;
  const [name, setName] = useState(sprint?.name ?? "");
  const [goal, setGoal] = useState(sprint?.goal ?? "");
  const [startDate, setStart] = useState(sprint?.startDate ?? defStart);
  const [endDate, setEnd] = useState(sprint?.endDate ?? addDays(defStart, 13));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = JSON.stringify({ name, goal, startDate, endDate });
      if (sprint) await api(`/api/sprints/${sprint.id}`, { method: "PATCH", body });
      else await api(`/api/projects/${project.id}/sprints`, { method: "POST", body });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={sprint ? `Editar «${sprint.name}»` : `Planear sprint · ${project.name}`} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <div>
          <label className={labelCls}>Nombre</label>
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder={`Sprint ${project.sprints.length + 1}`} maxLength={60} />
        </div>
        <div>
          <label className={labelCls}>Objetivo (opcional)</label>
          <input className={inputCls} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="¿Qué queremos lograr en este sprint?" maxLength={1000} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Inicio</label>
            <input type="date" className={inputCls} value={startDate} onChange={(e) => setStart(e.target.value)} required />
          </div>
          <div>
            <label className={labelCls}>Fin</label>
            <input type="date" className={inputCls} value={endDate} min={startDate} onChange={(e) => setEnd(e.target.value)} required />
          </div>
        </div>
        {!sprint && (
          <p className="text-xs text-slate-500">
            Después, asigna tareas al sprint desde cada tarea (campo «Sprint») y pulsa «Iniciar» cuando empiece el trabajo.
          </p>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm hover:bg-slate-100">
            Cancelar
          </button>
          <button type="submit" disabled={busy} className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
            {busy ? "Guardando…" : sprint ? "Guardar" : "Crear sprint"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CloseSprint({
  project,
  sprint,
  onClose,
  onClosed,
}: {
  project: Project;
  sprint: Sprint;
  onClose: () => void;
  onClosed: (r: SprintReport) => void;
}) {
  const planned = project.sprints.filter((s) => s.status === "PLANNED").sort((a, b) => a.startDate.localeCompare(b.startDate));
  const [moveTo, setMoveTo] = useState(planned[0]?.id ?? "new");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const st = sprint.stats ?? { total: 0, done: 0, points: 0, pointsDone: 0 };
  const pending = st.total - st.done;

  async function close() {
    setBusy(true);
    setError(null);
    try {
      onClosed(await api<SprintReport>(`/api/sprints/${sprint.id}/close`, { method: "POST", body: JSON.stringify({ moveTo }) }));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal title={`Cerrar «${sprint.name}»`} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-lg bg-emerald-50 p-3">
            <p className="text-2xl font-semibold text-emerald-700">{st.done}</p>
            <p className="text-xs text-emerald-800">tareas hechas{st.points ? ` · ${st.pointsDone} pts` : ""}</p>
          </div>
          <div className={`rounded-lg p-3 ${pending ? "bg-amber-50" : "bg-slate-50"}`}>
            <p className={`text-2xl font-semibold ${pending ? "text-amber-700" : "text-slate-500"}`}>{pending}</p>
            <p className="text-xs text-slate-700">sin terminar{st.points ? ` · ${st.points - st.pointsDone} pts` : ""}</p>
          </div>
        </div>
        {pending > 0 ? (
          <fieldset className="space-y-1.5">
            <legend className="mb-1 font-medium">¿A dónde pasan las {pending} tareas sin terminar?</legend>
            {planned.map((s) => (
              <label key={s.id} className="flex items-center gap-2">
                <input type="radio" name="moveTo" checked={moveTo === s.id} onChange={() => setMoveTo(s.id)} />
                {s.name} <span className="text-xs text-slate-500">({fmtRange(s.startDate, s.endDate)})</span>
              </label>
            ))}
            <label className="flex items-center gap-2">
              <input type="radio" name="moveTo" checked={moveTo === "new"} onChange={() => setMoveTo("new")} />
              A un sprint nuevo <span className="text-xs text-slate-500">(se crea con la misma duración)</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="moveTo" checked={moveTo === "backlog"} onChange={() => setMoveTo("backlog")} />
              Al backlog del proyecto
            </label>
          </fieldset>
        ) : (
          <p className="text-emerald-700">✓ Todas las tareas del sprint están hechas.</p>
        )}
        <p className="text-xs text-slate-500">Las tareas hechas quedan registradas en este sprint. Al cerrar se guarda un resumen que puedes consultar después.</p>
        {error && <p className="text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 hover:bg-slate-100">
            Cancelar
          </button>
          <button onClick={close} disabled={busy} className="rounded-md bg-indigo-600 px-3 py-1.5 font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
            {busy ? "Cerrando…" : "Cerrar sprint"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function SprintReportModal({ sprint, report: r, onClose }: { sprint: Sprint; report: SprintReport; onClose: () => void }) {
  const pct = r.total ? Math.round((r.done / r.total) * 100) : 0;
  return (
    <Modal title={`Resumen · ${sprint.name}`} onClose={onClose} size="xl">
      <div className="space-y-4 text-sm">
        <p className="text-slate-600">
          {fmtRange(sprint.startDate, sprint.endDate)} · cerrado el {new Date(r.closedAt).toLocaleDateString("es-CO", { day: "numeric", month: "long" })}
          {r.closedLate && <span className="text-amber-700"> (después de la fecha prevista)</span>}
          {sprint.goal && (
            <>
              <br />🎯 {sprint.goal}
            </>
          )}
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Kpi value={`${pct}%`} label="completado" />
          <Kpi value={`${r.done}/${r.total}`} label="tareas hechas" />
          <Kpi value={r.pointsTotal ? `${r.pointsDone}/${r.pointsTotal}` : "—"} label="puntos" />
          <Kpi value={String(r.movedTasks.length)} label={r.movedTo.kind === "sprint" ? `pasaron a «${r.movedTo.name}»` : "volvieron al backlog"} />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <h3 className="mb-1.5 font-semibold text-emerald-700">✓ Hecho ({r.doneTasks.length})</h3>
            <ul className="space-y-1">
              {r.doneTasks.map((t) => (
                <li key={t.id} className="flex justify-between gap-2 border-b border-slate-100 pb-1">
                  <span>{t.title}</span>
                  {t.points > 0 && <span className="shrink-0 text-xs text-slate-400">{t.points} pt</span>}
                </li>
              ))}
              {!r.doneTasks.length && <li className="text-slate-400">Ninguna</li>}
            </ul>
          </div>
          <div>
            <h3 className="mb-1.5 font-semibold text-amber-700">
              Sin terminar ({r.movedTasks.length}) → {r.movedTo.kind === "sprint" ? r.movedTo.name : "backlog"}
            </h3>
            <ul className="space-y-1">
              {r.movedTasks.map((t) => (
                <li key={t.id} className="flex justify-between gap-2 border-b border-slate-100 pb-1">
                  <span>{t.title}</span>
                  <span className="shrink-0 text-xs text-slate-400">{STATUS_LABELS[t.status as Status] ?? t.status}</span>
                </li>
              ))}
              {!r.movedTasks.length && <li className="text-slate-400">Ninguna</li>}
            </ul>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function Kpi({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-lg bg-slate-50 p-3">
      <p className="text-xl font-semibold">{value}</p>
      <p className="text-xs text-slate-500">{label}</p>
    </div>
  );
}
