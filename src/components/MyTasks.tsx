"use client";

import { isLeaderRole } from "@/lib/constants";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PRIORITY_LABELS, PRIORITY_RANK, PRIORITY_STYLES, STATUS_LABELS, type Status } from "@/lib/constants";
import { api, formatDate, isOverdue } from "@/lib/client";
import type { Task, User } from "@/lib/types";
import { Avatar } from "./Avatar";
import { Board } from "./Board";
import { TaskModal } from "./TaskModal";
import { useOpenTaskRequests } from "@/lib/openTask";
import { ProgressBar } from "./Subtasks";
import { debounce, useLive, useLiveStatus } from "@/lib/liveClient";

const GROUPS: { status: Status; hint: string }[] = [
  { status: "IN_PROGRESS", hint: "Lo que estás haciendo ahora" },
  { status: "TODO", hint: "Marca la primera subtarea para empezar" },
  { status: "REVIEW", hint: "Completas: esperando aprobación del líder" },
];

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Orden: vencidas primero, luego por fecha (sin fecha al final) y prioridad. */
function byUrgency(a: Task, b: Task) {
  const ad = a.dueDate ?? "9999-12-31";
  const bd = b.dueDate ?? "9999-12-31";
  if (ad !== bd) return ad < bd ? -1 : 1;
  return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
}

export function MyTasks({ me }: { me: User }) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [view, setView] = useState<"list" | "board">("list");
  const leader = isLeaderRole(me.role);
  useOpenTaskRequests(useCallback((id: string) => setOpenTaskId(id), []));

  const load = useCallback(async () => {
    try {
      const all = await api<Task[]>("/api/tasks");
      setTasks(all.filter((t) => t.assignees.some((u) => u.id === me.id)));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [me.id]);

  useEffect(() => {
    load();
    api<User[]>("/api/users").then(setUsers).catch(() => {});
  }, [load]);

  // en vivo (y cada 15 s si la conexión se corta)
  const live = useLiveStatus();
  const refreshSoon = useMemo(() => debounce(() => load(), 350), [load]);
  useLive("tasks", refreshSoon);
  useLive("ready", refreshSoon);
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, live ? 120_000 : 15_000);
    return () => clearInterval(t);
  }, [live, load]);

  const today = localToday();
  const weekEnd = addDays(today, 7);
  const open = tasks.filter((t) => t.status !== "DONE");
  const done = tasks.filter((t) => t.status === "DONE");
  const stats = {
    open: open.length,
    overdue: open.filter((t) => isOverdue(t.dueDate, t.status)).length,
    week: open.filter((t) => t.dueDate && t.dueDate >= today && t.dueDate <= weekEnd).length,
    done: done.length,
  };

  const grouped = useMemo(
    () => GROUPS.map((g) => ({ ...g, items: tasks.filter((t) => t.status === g.status).sort(byUrgency) })),
    [tasks],
  );

  const row = (t: Task) => {
    const overdue = isOverdue(t.dueDate, t.status);
    const dueSoon = !overdue && t.dueDate && t.dueDate <= weekEnd && t.status !== "DONE";
    return (
      <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 hover:bg-slate-50 sm:flex-nowrap">
        <span className={`w-16 shrink-0 rounded px-1.5 py-0.5 text-center text-xs font-medium ${PRIORITY_STYLES[t.priority]}`}>
          {PRIORITY_LABELS[t.priority]}
        </span>
        <button onClick={() => setOpenTaskId(t.id)} className="min-w-0 flex-1 text-left">
          <span className={`block truncate text-sm font-medium hover:text-indigo-700 ${t.status === "DONE" ? "text-slate-400 line-through" : ""}`}>
            {t.title}
          </span>
          {t.blocked && t.status !== "DONE" ? (
            <span className="block truncate text-xs font-medium text-slate-600">
              🔒 Espera a: {t.dependsOn.filter((d) => d.status !== "DONE").map((d) => d.title).join(", ")}
            </span>
          ) : t.reviewNote && (t.status === "TODO" || t.status === "IN_PROGRESS") ? (
            <span className="block truncate text-xs font-medium text-red-700">Cambios pedidos: {t.reviewNote}</span>
          ) : t.description.trim() && (
            <span className="block truncate text-xs text-slate-400">
              {t.description.replace(/[#*_`>\[\]-]/g, "").replace(/\s+/g, " ").trim().slice(0, 120)}
            </span>
          )}
        </button>
        <span
          className={`w-28 shrink-0 text-xs ${
            overdue ? "font-medium text-red-600" : dueSoon ? "font-medium text-amber-700" : "text-slate-500"
          }`}
        >
          {t.dueDate ? `${overdue ? "Vencida · " : ""}${formatDate(t.dueDate)}` : "Sin fecha"}
        </span>
        <span className="hidden w-6 shrink-0 md:block" title={t.createdBy ? `Asignada por ${t.createdBy.name}` : undefined}>
          <Avatar user={t.createdBy} size={22} />
        </span>
        <span className="w-28 shrink-0">
          {t._count.subtasks > 0 ? (
            <>
              <ProgressBar done={t._count.subtasksDone} total={t._count.subtasks} />
              {t.assignees.length > 1 && t._count.byAssignee[me.id] && (
                <span className="block text-[11px] text-slate-500" title="Tus subtareas en esta tarea compartida">
                  Mías {t._count.byAssignee[me.id].done}/{t._count.byAssignee[me.id].n} · con{" "}
                  {t.assignees.filter((u) => u.id !== me.id).map((u) => u.name.split(" ")[0]).join(", ")}
                </span>
              )}
            </>
          ) : (
            <span className="text-xs text-slate-400">Sin subtareas</span>
          )}
        </span>
        <button
          onClick={() => setOpenTaskId(t.id)}
          className="w-28 shrink-0 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium hover:bg-slate-50"
        >
          {t.status === "DONE" || t.status === "REVIEW" ? "Ver" : t._count.subtasks ? "Abrir checklist" : "Abrir"}
        </button>
      </li>
    );
  };

  return (
    <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Hola, {me.name.split(" ")[0]}</h1>
          <p className="text-sm text-slate-500">
            {leader ? "Tareas que tienes asignadas a ti." : "Estas son las tareas que te asignaron."}
          </p>
        </div>
        {!leader && (
          <div className="flex rounded-md bg-slate-200/70 p-0.5 text-sm">
            {(["list", "board"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`rounded px-3 py-1 ${view === v ? "bg-white font-medium shadow-sm" : "text-slate-500"}`}
              >
                {v === "list" ? "Lista" : "Tablero"}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Pendientes", value: stats.open, tone: "text-slate-900" },
          { label: "Vencidas", value: stats.overdue, tone: stats.overdue ? "text-red-600" : "text-slate-900" },
          { label: "Vencen en 7 días", value: stats.week, tone: stats.week ? "text-amber-700" : "text-slate-900" },
          { label: "Completadas", value: stats.done, tone: "text-emerald-700" },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
            <p className="text-xs text-slate-500">{s.label}</p>
            <p className={`text-2xl font-semibold ${s.tone}`}>{s.value}</p>
          </div>
        ))}
      </div>

      {error && <p className="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {view === "board" && !leader ? (
        <div className="-mx-4">
          <Board me={me} />
        </div>
      ) : loading ? (
        <p className="text-sm text-slate-500">Cargando…</p>
      ) : tasks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <p className="font-medium">No tienes tareas asignadas</p>
          <p className="mt-1 text-sm text-slate-500">Cuando un líder te asigne algo, aparecerá aquí.</p>
        </div>
      ) : (
        <div className="space-y-5">
          {grouped.map(
            (g) =>
              g.items.length > 0 && (
                <section key={g.status} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <header className="flex items-baseline gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2">
                    <h2 className="text-sm font-semibold">{STATUS_LABELS[g.status]}</h2>
                    <span className="text-xs text-slate-500">
                      {g.items.length} · {g.hint}
                    </span>
                  </header>
                  <ul className="divide-y divide-slate-100">
                    {g.items.map(row)}
                  </ul>
                </section>
              ),
          )}

          {done.length > 0 && (
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <button
                onClick={() => setShowDone((s) => !s)}
                className="flex w-full items-center gap-2 bg-slate-50 px-4 py-2 text-left text-sm"
              >
                <span className="text-slate-400">{showDone ? "▾" : "▸"}</span>
                <span className="font-semibold">Hechas</span>
                <span className="text-xs text-slate-500">{done.length}</span>
              </button>
              {showDone && (
                <ul className="divide-y divide-slate-100 border-t border-slate-100">
                  {done.map(row)}
                </ul>
              )}
            </section>
          )}
        </div>
      )}

      {openTaskId && (
        <TaskModal
          taskId={openTaskId}
          defaultStatus="TODO"
          users={users}
          me={me}
          key={openTaskId}
          onClose={() => setOpenTaskId(null)}
          onChanged={load}
          onOpenTask={setOpenTaskId}
        />
      )}
    </main>
  );
}
