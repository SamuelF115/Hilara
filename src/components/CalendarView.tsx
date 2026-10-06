"use client";

import { useMemo, useState } from "react";
import type { Task } from "@/lib/types";
import { AvatarStack } from "./TaskExtras";

const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parse = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** lunes de la semana de `d` */
const monday = (d: Date) => addDays(d, -((d.getDay() + 6) % 7));

type Props = {
  tasks: Task[];
  onOpen: (id: string) => void;
  canEdit: (t: Task) => boolean;
  /** cambiar el vencimiento (arrastrar y soltar) */
  onReschedule?: (t: Task, due: string | null) => Promise<void>;
  /** franja a resaltar (sprint en curso) */
  highlight?: { start: string; end: string; label: string } | null;
};

export function CalendarView({ tasks, onOpen, canEdit, onReschedule, highlight }: Props) {
  const [mode, setMode] = useState<"month" | "week">("month");
  const [cursor, setCursor] = useState(() => new Date());
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const today = ymd(new Date());

  const byDay = useMemo(() => {
    const m = new Map<string, Task[]>();
    for (const t of tasks) if (t.dueDate) m.set(t.dueDate, [...(m.get(t.dueDate) ?? []), t]);
    for (const list of m.values()) list.sort((a, b) => Number(a.status === "DONE") - Number(b.status === "DONE"));
    return m;
  }, [tasks]);
  const undated = tasks.filter((t) => !t.dueDate && t.status !== "DONE");

  const days = useMemo(() => {
    if (mode === "week") return Array.from({ length: 7 }, (_, i) => addDays(monday(cursor), i));
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const start = monday(first);
    const last = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
    const weeks = Math.ceil(((last.getTime() - start.getTime()) / 86_400_000 + 1) / 7);
    return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
  }, [mode, cursor]);

  const title =
    mode === "month"
      ? cursor.toLocaleDateString("es-CO", { month: "long", year: "numeric" })
      : `${days[0].toLocaleDateString("es-CO", { day: "numeric", month: "short" })} – ${days[6].toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" })}`;
  const move = (n: number) =>
    setCursor((c) => (mode === "month" ? new Date(c.getFullYear(), c.getMonth() + n, 1) : addDays(c, 7 * n)));

  const dragging = dragId ? tasks.find((t) => t.id === dragId) : null;
  async function drop(day: string | null) {
    const t = dragging;
    setDragId(null);
    setOver(null);
    if (!t || !onReschedule || t.dueDate === day) return;
    await onReschedule(t, day);
  }

  function chip(t: Task) {
    const overdue = t.status !== "DONE" && !!t.dueDate && t.dueDate < today;
    const editable = !!onReschedule && canEdit(t);
    return (
      <button
        key={t.id}
        type="button"
        draggable={editable}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", t.id);
          setDragId(t.id);
        }}
        onDragEnd={() => (setDragId(null), setOver(null))}
        onClick={() => onOpen(t.id)}
        title={`${t.title}${t.project ? ` · ${t.project.name}` : ""}${editable ? " (arrastra para cambiar la fecha)" : ""}`}
        className={`flex w-full items-center gap-1 truncate rounded border-l-[3px] bg-white px-1.5 py-0.5 text-left text-[11px] shadow-sm hover:bg-slate-50 ${
          editable ? "cursor-grab" : ""
        } ${overdue ? "text-red-700" : "text-slate-700"} ${dragId === t.id ? "opacity-40" : ""}`}
        style={{ borderLeftColor: t.project?.color ?? "#94a3b8" }}
      >
        <span className={`min-w-0 flex-1 truncate ${t.status === "DONE" ? "text-slate-400 line-through" : ""}`}>
          {t.blocked && t.status !== "DONE" ? "🔒 " : ""}
          {t.title}
        </span>
        {mode === "week" && <AvatarStack users={t.assignees} size={16} max={2} />}
      </button>
    );
  }

  const inHighlight = (d: string) => !!highlight && d >= highlight.start && d <= highlight.end;
  const maxShown = mode === "month" ? 3 : 50;

  return (
    <div className="flex gap-4">
      <div className="min-w-0 flex-1">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <button onClick={() => move(-1)} aria-label="Anterior" className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm hover:bg-slate-50">
              ‹
            </button>
            <button onClick={() => setCursor(new Date())} className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-sm hover:bg-slate-50">
              Hoy
            </button>
            <button onClick={() => move(1)} aria-label="Siguiente" className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm hover:bg-slate-50">
              ›
            </button>
          </div>
          <h2 className="text-base font-semibold first-letter:uppercase">{title}</h2>
          {highlight && (
            <span className="flex items-center gap-1.5 text-xs text-slate-500">
              <span className="h-3 w-4 rounded-sm bg-indigo-100 ring-1 ring-indigo-200" /> {highlight.label}
            </span>
          )}
          <div className="ml-auto flex rounded-md bg-slate-200/70 p-0.5 text-sm" role="radiogroup" aria-label="Rango">
            {(
              [
                ["month", "Mes"],
                ["week", "Semana"],
              ] as const
            ).map(([v, l]) => (
              <button
                key={v}
                role="radio"
                aria-checked={mode === v}
                onClick={() => setMode(v)}
                className={`rounded px-3 py-0.5 ${mode === v ? "bg-white font-medium shadow-sm" : "text-slate-500"}`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-7 overflow-hidden rounded-xl border border-slate-200 bg-slate-200 [gap:1px]">
          {WEEKDAYS.map((w) => (
            <div key={w} className="bg-slate-50 px-2 py-1 text-center text-xs font-medium text-slate-500">
              {w}
            </div>
          ))}
          {days.map((d) => {
            const key = ymd(d);
            const list = byDay.get(key) ?? [];
            const outside = mode === "month" && d.getMonth() !== cursor.getMonth();
            const isOpen = expanded === key;
            const shown = isOpen ? list : list.slice(0, maxShown);
            return (
              <div
                key={key}
                onDragOver={(e) => {
                  if (!dragging) return;
                  e.preventDefault();
                  if (over !== key) setOver(key);
                }}
                onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  drop(key);
                }}
                className={`flex flex-col gap-1 p-1 ${mode === "month" ? "min-h-[104px]" : "min-h-[60vh]"} ${
                  over === key ? "bg-indigo-50 ring-2 ring-inset ring-indigo-300" : inHighlight(key) ? "bg-indigo-50/50" : outside ? "bg-slate-50" : "bg-white"
                }`}
              >
                <span
                  className={`self-end px-1 text-xs ${
                    key === today ? "rounded-full bg-indigo-600 font-semibold text-white" : outside ? "text-slate-300" : "text-slate-500"
                  }`}
                >
                  {d.getDate()}
                </span>
                {shown.map((t) => chip(t))}
                {list.length > shown.length && (
                  <button onClick={() => setExpanded(key)} className="text-left text-[11px] font-medium text-indigo-600 hover:underline">
                    +{list.length - shown.length} más
                  </button>
                )}
                {isOpen && list.length > maxShown && (
                  <button onClick={() => setExpanded(null)} className="text-left text-[11px] text-slate-500 hover:underline">
                    ver menos
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Las tareas aparecen el día que vencen. El borde de color es el proyecto
          {onReschedule ? "; arrástralas a otro día para cambiar el vencimiento." : "."}
        </p>
      </div>

      <aside
        className={`hidden w-56 shrink-0 rounded-xl border p-2 lg:block ${over === "none" ? "border-indigo-300 bg-indigo-50" : "border-slate-200 bg-white"}`}
        onDragOver={(e) => {
          if (!dragging?.dueDate) return;
          e.preventDefault();
          setOver("none");
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(null)}
        onDrop={(e) => {
          e.preventDefault();
          drop(null);
        }}
      >
        <p className="mb-2 px-1 text-xs font-semibold text-slate-600">Sin fecha · {undated.length}</p>
        <div className="flex max-h-[70vh] flex-col gap-1 overflow-y-auto">
          {undated.map((t) => chip(t))}
          {!undated.length && <p className="px-1 text-xs text-slate-400">Todas las tareas abiertas tienen fecha.</p>}
        </div>
        {onReschedule && <p className="mt-2 px-1 text-[11px] text-slate-400">Arrastra aquí para quitar la fecha, o desde aquí a un día para ponérsela.</p>}
      </aside>
    </div>
  );
}

