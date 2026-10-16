"use client";

import { isLeaderRole } from "@/lib/constants";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ARCHIVE_AFTER_DAYS, PRIORITIES, PRIORITY_LABELS, STATUSES, STATUS_LABELS, type Status } from "@/lib/constants";
import { api, isOverdue } from "@/lib/client";
import type { Tag, Task, User } from "@/lib/types";
import { TaskCard } from "./TaskCard";
import { TaskModal } from "./TaskModal";
import { download, ExportButton, ImportModal } from "./ImportExport";
import { isTyping, useOpenTaskRequests } from "@/lib/openTask";
import { Avatar } from "./Avatar";
import { CalendarView } from "./CalendarView";
import { debounce, useLive, useLiveStatus } from "@/lib/liveClient";
import { TimelineView } from "./TimelineView";
import { SavedFilters, type FilterPayload } from "./SavedFilters";
import { activeSprint, daysLeftLabel, fmtRange, loadView, saveView, useProjects, type BoardView } from "@/lib/projectsClient";

type Filters = { assigneeId: string; priority: string; q: string; mine: boolean; tagId: string; due: string };
const NO_FILTERS: Filters = { assigneeId: "", priority: "", q: "", mine: false, tagId: "", due: "" };

type Layout = "board" | "calendar" | "timeline";
const LAYOUT_PARAM: Record<Layout, string> = { board: "", calendar: "calendario", timeline: "cronograma" };
const LAYOUTS: [Layout, string, string][] = [
  ["board", "Tablero", "T"],
  ["calendar", "Calendario", "C"],
  ["timeline", "Cronograma", "L"],
];
function localDay(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Tarea hecha hace más de ARCHIVE_AFTER_DAYS → archivada (se oculta del tablero). */
function isArchived(t: Task) {
  if (t.status !== "DONE" || !t.completedAt) return false;
  return Date.now() - new Date(t.completedAt).getTime() > ARCHIVE_AFTER_DAYS * 86_400_000;
}

const COLUMN_ACCENT: Record<Status, string> = {
  TODO: "bg-slate-400",
  IN_PROGRESS: "bg-blue-500",
  REVIEW: "bg-amber-500",
  DONE: "bg-emerald-500",
};

export function Board({ me: meUser }: { me: User }) {
  const me = meUser.id;
  const leader = isLeaderRole(meUser.role);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [layout, setLayoutState] = useState<Layout>("board");
  const setLayout = useCallback((l: Layout) => {
    setLayoutState(l);
    const url = new URL(window.location.href);
    if (LAYOUT_PARAM[l]) url.searchParams.set("vista", LAYOUT_PARAM[l]);
    else url.searchParams.delete("vista");
    window.history.replaceState(null, "", url.pathname + url.search);
  }, []);
  // ?vista=calendario|cronograma y ?persona=<id> (desde la búsqueda)
  useEffect(() => {
    const url = new URL(window.location.href);
    const v = url.searchParams.get("vista");
    if (v === "calendario") setLayoutState("calendar");
    else if (v === "cronograma") setLayoutState("timeline");
    const persona = url.searchParams.get("persona");
    if (persona) {
      setFilters((f) => ({ ...f, assigneeId: persona, mine: false }));
      url.searchParams.delete("persona");
      window.history.replaceState(null, "", url.pathname + url.search);
    }
  }, []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const [creatingIn, setCreatingIn] = useState<Status | null>(null);

  const { projects, reload: reloadProjects } = useProjects();
  const [view, setViewState] = useState<BoardView>({ projectId: "", sprint: "all" });
  const setView = (v: BoardView) => {
    setViewState(v);
    saveView(v);
  };
  // al cargar los proyectos: recuperar la última vista (si sigue existiendo)
  const viewReady = useRef(false);
  useEffect(() => {
    if (!projects || viewReady.current) return;
    viewReady.current = true;
    const v = loadView();
    if (v && (!v.projectId || projects.some((p) => p.id === v.projectId))) setViewState(v);
  }, [projects]);
  const project = projects?.find((p) => p.id === view.projectId) ?? null;
  const current = activeSprint(project);
  const manageable = useMemo(() => (projects ?? []).filter((p) => p.canManage && !p.archivedAt), [projects]);
  const canManage = useCallback((t: Task) => manageable.some((p) => p.id === t.projectId), [manageable]);
  const sprintOf = (v: string) => {
    if (v === "active") return project ? current?.id ?? null : null;
    if (v === "all" || v === "backlog") return null;
    return v;
  };

  const [dragId, setDragId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ status: Status; index: number } | null>(null);

  const loadUsers = useCallback(async () => {
    setUsers(await api<User[]>("/api/users"));
  }, []);

  const loadTasks = useCallback(async () => {
    try {
      setTasks(await api<Task[]>("/api/tasks"));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers().catch((e) => setError((e as Error).message));
    loadTasks();
  }, [loadUsers, loadTasks]);

  // En vivo: los cambios de otros aparecen al instante (si se corta, se refresca cada 15 s)
  const live = useLiveStatus();
  const dragRef = useRef<string | null>(null);
  dragRef.current = dragId;
  const refreshSoon = useMemo(() => debounce(() => !dragRef.current && loadTasks(), 350), [loadTasks]);
  useLive("tasks", refreshSoon);
  useLive("ready", refreshSoon);
  useLive("projects", () => {
    reloadProjects();
    refreshSoon();
  });
  useEffect(() => {
    const t = setInterval(() => {
      if (!dragId && document.visibilityState === "visible") loadTasks();
    }, live ? 120_000 : 15_000);
    return () => clearInterval(t);
  }, [dragId, live, loadTasks]);

  const searchRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  // celular: los filtros se pliegan para que el tablero se vea de una vez
  const [showFilters, setShowFilters] = useState(false);
  const colsRef = useRef<HTMLDivElement>(null);
  const [mobileCol, setMobileCol] = useState<Status>("TODO");
  const onColsScroll = useCallback(() => {
    const el = colsRef.current;
    if (!el || el.clientWidth >= 768) return;
    const w = (el.firstElementChild as HTMLElement | null)?.offsetWidth ?? el.clientWidth;
    const i = Math.min(STATUSES.length - 1, Math.max(0, Math.round(el.scrollLeft / (w + 12))));
    setMobileCol(STATUSES[i]);
  }, []);
  const activeFilters = [filters.assigneeId, filters.priority, filters.mine, filters.tagId, filters.due].filter(Boolean).length;
  // aviso «Tarea enviada a la papelera · Deshacer»
  const [undo, setUndo] = useState<{ id: string; title: string } | null>(null);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 10_000);
    return () => clearTimeout(t);
  }, [undo]);
  useOpenTaskRequests(useCallback((id: string) => setOpenTaskId(id), []));
  // Atajos: N = nueva tarea (líder), / = buscar
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey || openTaskId || creatingIn) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if ((e.key === "n" || e.key === "N") && leader) {
        e.preventDefault();
        setCreatingIn("TODO");
      } else {
        const hit = LAYOUTS.find(([, , k]) => k === e.key.toUpperCase());
        if (hit) {
          e.preventDefault();
          setLayout(hit[0]);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [leader, openTaskId, creatingIn, setLayout]);

  const [showArchived, setShowArchived] = useState(false);
  const [tags, setTags] = useState<Tag[]>([]);
  useEffect(() => {
    api<Tag[]>("/api/tags").then(setTags).catch(() => {});
  }, []);

  // tareas del proyecto / sprint elegido (antes de los demás filtros)
  const scoped = useMemo(() => {
    const activeIds = new Set((projects ?? []).flatMap((p) => p.sprints.filter((x) => x.status === "ACTIVE").map((x) => x.id)));
    return tasks.filter((t) => {
      if (view.projectId && t.projectId !== view.projectId) return false;
      if (view.sprint === "backlog") return !t.sprintId;
      if (view.sprint === "active") return !!t.sprintId && activeIds.has(t.sprintId);
      if (view.sprint !== "all") return t.sprintId === view.sprint;
      return true;
    });
  }, [tasks, view, projects]);

  const archivedCount = useMemo(() => scoped.filter(isArchived).length, [scoped]);
  const today = localDay();
  const weekEnd = localDay(7);
  const visible = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    return scoped.filter((t) => {
      if (!showArchived && isArchived(t)) return false;
      if (filters.tagId && !t.tags.some((x) => x.id === filters.tagId)) return false;
      const has = (id: string) => t.assignees.some((u) => u.id === id);
      if (filters.mine && !has(me)) return false;
      if (filters.assigneeId === "unassigned" && t.assignees.length) return false;
      if (filters.assigneeId && filters.assigneeId !== "unassigned" && !has(filters.assigneeId)) return false;
      if (filters.priority && t.priority !== filters.priority) return false;
      if (filters.due === "overdue" && !isOverdue(t.dueDate, t.status)) return false;
      if (filters.due === "week" && (!t.dueDate || t.status === "DONE" || t.dueDate < today || t.dueDate > weekEnd)) return false;
      if (filters.due === "none" && t.dueDate) return false;
      if (q && !t.title.toLowerCase().includes(q) && !t.description.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [scoped, filters, me, showArchived, today, weekEnd]);

  /** Cambiar fechas desde el calendario o el cronograma (optimista). */
  const reschedule = useCallback(
    async (t: Task, dates: { startDate?: string | null; dueDate?: string | null }) => {
      setTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, ...dates } : x)));
      try {
        await api(`/api/tasks/${t.id}`, { method: "PATCH", body: JSON.stringify(dates) });
      } catch (e) {
        setError((e as Error).message);
      } finally {
        loadTasks();
      }
    },
    [loadTasks],
  );

  const currentFilter: FilterPayload = { projectId: view.projectId, sprint: view.sprint, filters };
  function applyFilter(p: FilterPayload) {
    const projectOk = !p.projectId || projects?.some((x) => x.id === p.projectId);
    setView({ projectId: projectOk ? p.projectId : "", sprint: projectOk ? p.sprint : "all" });
    setFilters({ ...NO_FILTERS, ...p.filters });
  }

  const columns = useMemo(() => {
    const map = Object.fromEntries(STATUSES.map((s) => [s, [] as Task[]])) as Record<Status, Task[]>;
    for (const t of [...visible].sort((a, b) => a.position - b.position)) map[t.status].push(t);
    return map;
  }, [visible]);

  const stats = useMemo(
    () => ({
      open: scoped.filter((t) => t.status !== "DONE").length,
      overdue: scoped.filter((t) => isOverdue(t.dueDate, t.status)).length,
      unassigned: scoped.filter((t) => !t.assignees.length && t.status !== "DONE").length,
    }),
    [scoped],
  );

  // El estado es automático (subtareas + revisión): arrastrar solo reordena dentro de la columna (líder)
  const canDrag = (t: Task) => leader && canManage(t);
  const dragStatus = dragId ? tasks.find((t) => t.id === dragId)?.status : undefined;

  function computeIndex(e: React.DragEvent, status: Status) {
    const container = e.currentTarget as HTMLElement;
    const cards = Array.from(container.querySelectorAll<HTMLElement>("[data-task-id]")).filter(
      (el) => el.dataset.taskId !== dragId,
    );
    let index = cards.length;
    for (let i = 0; i < cards.length; i++) {
      const r = cards[i].getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) {
        index = i;
        break;
      }
    }
    // Traducir índice visible (con filtros) a índice real de la columna completa
    const visibleIds = cards.map((c) => c.dataset.taskId!);
    const full = tasks
      .filter((t) => t.status === status && t.id !== dragId)
      .sort((a, b) => a.position - b.position)
      .map((t) => t.id);
    if (index >= visibleIds.length) {
      const lastVisible = visibleIds[visibleIds.length - 1];
      return { visualIndex: index, realIndex: lastVisible ? full.indexOf(lastVisible) + 1 : full.length };
    }
    return { visualIndex: index, realIndex: full.indexOf(visibleIds[index]) };
  }

  async function handleDrop(status: Status, realIndex: number) {
    const id = dragId;
    setDragId(null);
    setDropTarget(null);
    if (!id) return;

    // Actualización optimista
    setTasks((prev) => {
      const moving = prev.find((t) => t.id === id);
      if (!moving) return prev;
      const col = prev.filter((t) => t.status === status && t.id !== id).sort((a, b) => a.position - b.position);
      col.splice(realIndex, 0, { ...moving, status });
      const positions = new Map(col.map((t, i) => [t.id, i]));
      return prev.map((t) =>
        positions.has(t.id) ? { ...t, status: t.id === id ? status : t.status, position: positions.get(t.id)! } : t,
      );
    });

    try {
      await api(`/api/tasks/${id}/move`, { method: "POST", body: JSON.stringify({ status, index: realIndex }) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      loadTasks();
    }
  }

  return (
    <div className="flex flex-1 flex-col">
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-3 px-4 pt-3">
          <div className="flex rounded-md bg-slate-200/70 p-0.5 text-sm" role="radiogroup" aria-label="Vista">
            {LAYOUTS.map(([l, label, key]) => (
              <button
                key={l}
                role="radio"
                aria-checked={layout === l}
                onClick={() => setLayout(l)}
                title={`${label} (atajo: ${key})`}
                className={`rounded px-2.5 py-0.5 ${layout === l ? "bg-white font-semibold shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {projects && projects.length > 0 && (
            <div className="flex w-full items-center gap-1.5 sm:w-auto">
              <select
                aria-label="Proyecto"
                value={view.projectId}
                onChange={(e) => {
                  const p = projects.find((x) => x.id === e.target.value);
                  setView({ projectId: e.target.value, sprint: activeSprint(p) ? "active" : "all" });
                }}
                className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-sm font-medium sm:max-w-52 sm:flex-none"
              >
                <option value="">Todos los proyectos</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Sprint"
                value={view.sprint}
                onChange={(e) => setView({ ...view, sprint: e.target.value })}
                className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-sm sm:max-w-48 sm:flex-none"
              >
                <option value="all">Todas las tareas</option>
                <option value="active">{project ? (current ? `Sprint en curso · ${current.name}` : "Sprint en curso (ninguno)") : "En sprints en curso"}</option>
                <option value="backlog">Backlog (sin sprint)</option>
                {project?.sprints
                  .filter((x) => x.status !== "ACTIVE")
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name} · {x.status === "PLANNED" ? "planeado" : "cerrado"}
                    </option>
                  ))}
              </select>
            </div>
          )}
          <span
            className="hidden text-xs text-slate-400 2xl:inline"
            title="Por hacer → En curso al marcar la primera subtarea → En revisión al completarlas todas → Hecho cuando el líder aprueba"
          >
            ⓘ El estado avanza solo con las subtareas
          </span>
          <div className="flex gap-3 text-xs text-slate-500">
            <span>{stats.open} abiertas</span>
            <span className={stats.overdue ? "font-medium text-red-600" : ""}>{stats.overdue} vencidas</span>
            {leader && <span>{stats.unassigned} sin asignar</span>}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
          {leader && manageable.length > 0 && (
            <button
              type="button"
              onClick={() => setImporting(true)}
              className="hidden rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-700 hover:bg-slate-50 md:block"
            >
              Importar
            </button>
          )}
          <span className="hidden md:contents">
          <ExportButton
            label="Exportar a Excel"
            run={() => download("/api/export/tasks", { method: "POST", body: JSON.stringify({ ids: visible.map((t) => t.id) }) })}
          />
          </span>
          {leader && manageable.length > 0 && (
            <button
              onClick={() => setCreatingIn("TODO")}
              aria-label="Nueva tarea"
              className="fixed bottom-[calc(72px+env(safe-area-inset-bottom))] right-4 z-20 flex h-14 w-14 items-center justify-center rounded-full bg-indigo-600 text-2xl font-medium text-white shadow-lg hover:bg-indigo-700 md:static md:h-auto md:w-auto md:rounded-md md:px-3 md:py-1.5 md:text-sm md:shadow-none"
            >
              <span className="md:hidden" aria-hidden>+</span>
              <span className="hidden md:inline">
              + Nueva tarea{" "}
              <kbd className="ml-1 rounded border border-white/40 px-1 font-mono text-[10px]">N</kbd>
              </span>
            </button>
          )}
          </div>
        </div>
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-2 px-4 py-3">
          <input
            ref={searchRef}
            aria-label="Buscar tareas (atajo: /)"
            value={filters.q}
            onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
            placeholder="Buscar…  /"
            className="min-w-0 flex-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm md:w-48 md:flex-none"
          />
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            className={`rounded-md border px-3 py-1.5 text-sm md:hidden ${activeFilters ? "border-indigo-300 bg-indigo-50 font-medium text-indigo-700" : "border-slate-300 bg-white text-slate-700"}`}
          >
            Filtros{activeFilters ? ` · ${activeFilters}` : ""} {showFilters ? "▴" : "▾"}
          </button>
          <div className={`${showFilters ? "flex" : "hidden"} w-full flex-wrap items-center gap-2 md:contents`}>
          {leader && (
          <select
            value={filters.assigneeId}
            onChange={(e) => setFilters((f) => ({ ...f, assigneeId: e.target.value, mine: false }))}
            className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
          >
            <option value="">Todos los responsables</option>
            <option value="unassigned">Sin asignar</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
                {u.disabledAt ? " (desactivado)" : ""}
              </option>
            ))}
          </select>
          )}
          <select
            value={filters.priority}
            onChange={(e) => setFilters((f) => ({ ...f, priority: e.target.value }))}
            className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
          >
            <option value="">Todas las prioridades</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </select>
          {tags.length > 0 && (
            <select
              value={filters.tagId}
              onChange={(e) => setFilters((f) => ({ ...f, tagId: e.target.value }))}
              className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
              aria-label="Etiqueta"
            >
              <option value="">Todas las etiquetas</option>
              {tags.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
          {leader && (
          <label className="flex items-center gap-1.5 text-sm">
            <input
              type="checkbox"
              checked={filters.mine}
              onChange={(e) => setFilters((f) => ({ ...f, mine: e.target.checked, assigneeId: "" }))}
            />
            Mis tareas
          </label>
          )}
          <select
            value={filters.due}
            onChange={(e) => setFilters((f) => ({ ...f, due: e.target.value }))}
            className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
            aria-label="Vencimiento"
          >
            <option value="">Cualquier fecha</option>
            <option value="overdue">Vencidas</option>
            <option value="week">Vencen en 7 días</option>
            <option value="none">Sin fecha</option>
          </select>
          <SavedFilters current={currentFilter} onApply={applyFilter} canShare={leader} isAdmin={meUser.role === "ADMIN"} />
          {(filters.q || filters.assigneeId || filters.priority || filters.mine || filters.tagId || filters.due) && (
            <button
              onClick={() => setFilters(NO_FILTERS)}
              className="text-sm text-indigo-600 hover:underline"
            >
              Limpiar filtros
            </button>
          )}
          </div>
        </div>
      </div>

      {project && current && view.sprint === "active" && (
        <div className="mx-auto mt-3 w-full max-w-[1400px] px-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-indigo-100 bg-indigo-50/60 px-3 py-2 text-sm">
            <span className="font-semibold text-indigo-900">{current.name}</span>
            <span className="text-slate-600">{fmtRange(current.startDate, current.endDate)} · {daysLeftLabel(current.endDate)}</span>
            {current.goal && <span className="min-w-0 truncate text-slate-600">🎯 {current.goal}</span>}
            <span className="text-slate-600">
              {scoped.filter((t) => t.status === "DONE").length} de {scoped.length} hechas
            </span>
            {leader && (
              <a href="/proyectos" className="ml-auto text-xs font-medium text-indigo-700 hover:underline">
                Gestionar sprint →
              </a>
            )}
          </div>
        </div>
      )}

      {!leader && !loading && tasks.length === 0 && (
        <p className="mx-auto mt-6 w-full max-w-[1400px] px-4 text-sm text-slate-500">
          No tienes tareas asignadas por ahora.
        </p>
      )}

      {error && (
        <div className="mx-auto mt-3 w-full max-w-[1400px] px-4">
          <div className="flex items-center justify-between rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
            <button onClick={() => setError(null)} className="font-medium">
              ✕
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-[1400px] flex-1 overflow-x-auto px-4 py-4">
        {loading ? (
          <p className="text-sm text-slate-500">Cargando…</p>
        ) : layout === "calendar" ? (
          <CalendarView
            tasks={visible}
            onOpen={setOpenTaskId}
            canEdit={(t) => leader && canManage(t)}
            onReschedule={leader ? (t, due) => reschedule(t, { dueDate: due, ...(due && t.startDate && t.startDate > due ? { startDate: due } : {}) }) : undefined}
            highlight={
              project && current && (view.sprint === "active" || view.sprint === current.id)
                ? { start: current.startDate, end: current.endDate, label: current.name }
                : null
            }
          />
        ) : layout === "timeline" ? (
          <TimelineView
            tasks={visible}
            projects={projects ?? []}
            projectId={view.projectId}
            onOpen={setOpenTaskId}
            canEdit={(t) => leader && canManage(t)}
            onReschedule={leader ? (t, d) => reschedule(t, d) : undefined}
          />
        ) : (
          <>
          {/* celular: una columna a la vez; se desliza o se elige aquí */}
          <div className="-mt-1 mb-3 flex gap-1.5 overflow-x-auto md:hidden" role="tablist" aria-label="Columnas">
            {STATUSES.map((status) => (
              <button
                key={status}
                role="tab"
                aria-selected={mobileCol === status}
                onClick={() => {
                  const el = colsRef.current;
                  const col = el?.querySelector<HTMLElement>(`section[data-column="${status}"]`);
                  if (el && col) el.scrollTo({ left: col.offsetLeft - el.offsetLeft - 16, behavior: "smooth" });
                  setMobileCol(status);
                }}
                className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs ${mobileCol === status ? "border-slate-800 bg-slate-800 font-medium text-white" : "border-slate-300 bg-white text-slate-600"}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${COLUMN_ACCENT[status]}`} />
                {STATUS_LABELS[status]} {columns[status].length}
              </button>
            ))}
          </div>
          <div
            ref={colsRef}
            onScroll={onColsScroll}
            className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-4 px-4 pb-2 md:mx-0 md:grid md:min-w-[1000px] md:grid-cols-4 md:gap-4 md:overflow-visible md:px-0"
          >
            {STATUSES.map((status) => (
              <section
                key={status}
                data-column={status}
                className={`flex min-h-[60vh] w-[86vw] shrink-0 snap-start flex-col rounded-xl bg-slate-100/80 p-2 transition md:w-auto ${
                  dropTarget?.status === status ? "ring-2 ring-indigo-300" : ""
                } ${dragId && dragStatus !== status ? "opacity-50" : ""}`}
                onDragOver={(e) => {
                  if (!dragId || dragStatus !== status) return; // no se cambia de columna arrastrando
                  e.preventDefault();
                  const { visualIndex } = computeIndex(e, status);
                  if (dropTarget?.status !== status || dropTarget.index !== visualIndex)
                    setDropTarget({ status, index: visualIndex });
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropTarget(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragStatus !== status) return;
                  handleDrop(status, computeIndex(e, status).realIndex);
                }}
              >
                <div className="mb-2 flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${COLUMN_ACCENT[status]}`} />
                    <h2 className="text-sm font-semibold text-slate-700">{STATUS_LABELS[status]}</h2>
                    <span className="rounded-full bg-white px-2 text-xs text-slate-500">{columns[status].length}</span>
                    {status === "DONE" && archivedCount > 0 && (
                      <button
                        onClick={() => setShowArchived((v) => !v)}
                        className="text-xs text-slate-500 hover:text-slate-800 hover:underline"
                        title={`Las tareas hechas hace más de ${ARCHIVE_AFTER_DAYS} días se archivan`}
                      >
                        {showArchived ? "Ocultar archivadas" : `+${archivedCount} archivadas`}
                      </button>
                    )}
                  </div>
                  {leader && manageable.length > 0 && status === "TODO" && (
                  <button
                    onClick={() => setCreatingIn(status)}
                    title="Añadir tarea"
                    className="rounded px-1.5 text-lg leading-none text-slate-400 hover:bg-white hover:text-slate-700"
                  >
                    +
                  </button>
                  )}
                </div>
                <div className="flex flex-1 flex-col gap-2">
                  {(() => {
                    // índice "visual" = posición entre tarjetas que no se están arrastrando
                    let vi = 0;
                    return columns[status].map((t) => {
                      const isDragged = t.id === dragId;
                      const showIndicator =
                        !isDragged && dropTarget?.status === status && dropTarget.index === vi;
                      if (!isDragged) vi++;
                      return (
                        <div key={t.id}>
                          {showIndicator && <div className="mb-2 h-1 rounded bg-indigo-400" />}
                          <TaskCard
                            task={t}
                            showProject={!view.projectId && (projects?.length ?? 0) > 1}
                            dragging={isDragged}
                            draggable={canDrag(t)}
                            onOpen={setOpenTaskId}
                            onDragStart={setDragId}
                            onDragEnd={() => {
                              setDragId(null);
                              setDropTarget(null);
                            }}
                          />
                        </div>
                      );
                    });
                  })()}
                  {dropTarget?.status === status &&
                    dropTarget.index >= columns[status].filter((t) => t.id !== dragId).length && (
                      <div className="h-1 rounded bg-indigo-400" />
                    )}
                  {columns[status].length === 0 && !dropTarget && (
                    <p className="px-1 py-6 text-center text-xs text-slate-400">Sin tareas</p>
                  )}
                </div>
              </section>
            ))}
          </div>
          </>
        )}
      </main>

      {leader && users.length > 0 && (
        <footer className="hidden border-t border-slate-200 bg-white md:block">
          <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-4 px-4 py-2 text-xs text-slate-500">
            <span className="font-medium">Carga activa:</span>
            {users.filter((u) => !u.disabledAt && (!project || project.members.some((m) => m.id === u.id))).map((u) => (
              <button
                key={u.id}
                onClick={() => setFilters((f) => ({ ...f, assigneeId: u.id, mine: false }))}
                className="flex items-center gap-1.5 hover:text-slate-800"
              >
                <Avatar user={u} size={18} /> {u.name.split(" ")[0]} · {scoped.filter((t) => t.status !== "DONE" && t.assignees.some((a) => a.id === u.id)).length}
              </button>
            ))}
          </div>
        </footer>
      )}

      {(openTaskId || creatingIn) && (
        <TaskModal
          key={openTaskId ?? "new"}
          taskId={openTaskId}
          defaultStatus={creatingIn ?? "TODO"}
          users={users}
          me={meUser}
          defaultProjectId={view.projectId && manageable.some((p) => p.id === view.projectId) ? view.projectId : undefined}
          defaultSprintId={view.projectId ? sprintOf(view.sprint) : null}
          onClose={() => {
            setOpenTaskId(null);
            setCreatingIn(null);
          }}
          onChanged={() => {
            loadTasks();
            reloadProjects();
          }}
          onDeleted={(id, title) => setUndo({ id, title })}
          onOpenTask={(id) => {
            setCreatingIn(null);
            setOpenTaskId(id);
          }}
        />
      )}

      {importing && (
        <ImportModal
          onClose={() => setImporting(false)}
          onImported={loadTasks}
          projects={manageable}
          defaultProjectId={manageable.some((p) => p.id === view.projectId) ? view.projectId : manageable.find((p) => p.isDefault)?.id}
        />
      )}
      {undo && (
        <div role="status" className="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-lg bg-slate-900 px-4 py-2.5 text-sm text-white shadow-lg">
          <span className="max-w-[60vw] truncate">«{undo.title}» se envió a la papelera</span>
          <button
            onClick={async () => {
              const id = undo.id;
              setUndo(null);
              try {
                await api(`/api/trash/${id}`, { method: "POST" });
                loadTasks();
              } catch (e) {
                setError((e as Error).message);
              }
            }}
            className="font-semibold text-indigo-300 hover:text-indigo-200"
          >
            Deshacer
          </button>
          <button onClick={() => setUndo(null)} aria-label="Cerrar aviso" className="text-slate-400 hover:text-white">
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
