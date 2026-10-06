"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { STATUS_LABELS } from "@/lib/constants";
import type { Project, Task } from "@/lib/types";
import { AvatarStack } from "./TaskExtras";

const DAY = 86_400_000;
const ROW = 34;
const LABEL_W = 260;
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parse = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (s: string, n: number) => {
  const d = parse(s);
  return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
};
const diff = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / DAY);
const fmt = (s: string) => parse(s).toLocaleDateString("es-CO", { day: "numeric", month: "short" });

const STATUS_COLOR: Record<string, string> = {
  TODO: "#94a3b8",
  IN_PROGRESS: "#3b82f6",
  REVIEW: "#f59e0b",
  DONE: "#10b981",
};

type Props = {
  tasks: Task[];
  projects: Project[];
  /** si hay un proyecto elegido se agrupa por sprint */
  projectId: string;
  onOpen: (id: string) => void;
  canEdit: (t: Task) => boolean;
  onReschedule?: (t: Task, dates: { startDate: string | null; dueDate: string | null }) => Promise<void>;
};

type Row =
  | { kind: "group"; key: string; label: string; color: string; sub?: string; band?: { start: string; end: string } }
  | { kind: "task"; key: string; t: Task; start: string; end: string; hasStart: boolean };

type Drag = { id: string; mode: "move" | "start" | "end"; x0: number; delta: number };

export function TimelineView({ tasks, projects, projectId, onOpen, canEdit, onReschedule }: Props) {
  const [zoom, setZoom] = useState<"weeks" | "months">("weeks");
  const [drag, setDrag] = useState<Drag | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const dayW = zoom === "weeks" ? 30 : 9;
  const today = ymd(new Date());

  const dated = tasks.filter((t) => t.dueDate || t.startDate);
  const undated = tasks.filter((t) => !t.dueDate && !t.startDate);
  const project = projects.find((p) => p.id === projectId) ?? null;

  // filas: agrupadas por sprint (un proyecto) o por proyecto (todos)
  const rows: Row[] = useMemo(() => {
    const out: Row[] = [];
    const taskRow = (t: Task): Row => {
      const start = t.startDate ?? t.dueDate!;
      const end = t.dueDate ?? t.startDate!;
      return { kind: "task", key: t.id, t, start: start <= end ? start : end, end: end >= start ? end : start, hasStart: !!t.startDate };
    };
    const sortRows = (list: Task[]) => list.map(taskRow).sort((a, b) => (a.kind === "task" && b.kind === "task" ? a.start.localeCompare(b.start) : 0));
    if (project) {
      const groups = [...project.sprints]
        .sort((a, b) => a.startDate.localeCompare(b.startDate))
        .map((s) => ({ s, list: dated.filter((t) => t.sprintId === s.id) }))
        .filter((g) => g.list.length);
      for (const { s, list } of groups) {
        out.push({
          kind: "group",
          key: `s${s.id}`,
          label: s.name,
          color: project.color,
          sub: s.status === "ACTIVE" ? "en curso" : s.status === "CLOSED" ? "cerrado" : "planeado",
          band: { start: s.startDate, end: s.endDate },
        });
        out.push(...sortRows(list));
      }
      const backlog = dated.filter((t) => !t.sprintId || !project.sprints.some((s) => s.id === t.sprintId));
      if (backlog.length) {
        out.push({ kind: "group", key: "backlog", label: "Backlog", color: "#94a3b8" });
        out.push(...sortRows(backlog));
      }
    } else {
      const ids = [...new Set(dated.map((t) => t.projectId ?? ""))];
      const name = (id: string) => projects.find((p) => p.id === id)?.name ?? dated.find((t) => t.projectId === id)?.project?.name ?? "Sin proyecto";
      ids.sort((a, b) => name(a).localeCompare(name(b)));
      for (const id of ids) {
        const p = projects.find((x) => x.id === id);
        out.push({ kind: "group", key: `p${id}`, label: name(id), color: p?.color ?? "#94a3b8" });
        out.push(...sortRows(dated.filter((t) => (t.projectId ?? "") === id)));
      }
    }
    return out;
  }, [dated, project, projects]);

  // rango visible: de la primera fecha a la última (con margen), incluyendo hoy
  const [from, to] = useMemo(() => {
    const ds: string[] = [today];
    for (const r of rows) if (r.kind === "task") ds.push(r.start, r.end);
    else if (r.band) ds.push(r.band.start, r.band.end);
    ds.sort();
    const pad = zoom === "weeks" ? 7 : 21;
    let a = addDays(ds[0], -pad);
    // empezar en lunes
    a = addDays(a, -((parse(a).getDay() + 6) % 7));
    const b = addDays(ds[ds.length - 1], pad * 2);
    return [a, b];
  }, [rows, today, zoom]);
  const totalDays = diff(from, to) + 1;
  const x = (d: string) => diff(from, d) * dayW;

  // primera fecha con tareas, para no esconderla al abrir
  const firstStart = rows.reduce<string | null>((m, r) => (r.kind === "task" && (!m || r.start < m) ? r.start : m), null);
  const initialScroll = () => Math.max(0, Math.min(x(today) - 200, firstStart ? x(firstStart) - 2 * dayW : Infinity));
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = initialScroll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, from]);

  // cabecera: meses + días o semanas
  const months: { label: string; left: number; width: number }[] = [];
  const ticks: { label: string; left: number; weekend?: boolean }[] = [];
  for (let i = 0; i < totalDays; i++) {
    const d = addDays(from, i);
    const dt = parse(d);
    if (i === 0 || dt.getDate() === 1) {
      months.push({ label: dt.toLocaleDateString("es-CO", { month: "long", year: "numeric" }), left: i * dayW, width: 0 });
    }
    if (zoom === "weeks") ticks.push({ label: String(dt.getDate()), left: i * dayW, weekend: dt.getDay() === 0 || dt.getDay() === 6 });
    else if (dt.getDay() === 1) ticks.push({ label: String(dt.getDate()), left: i * dayW });
  }
  months.forEach((m, i) => (m.width = (months[i + 1]?.left ?? totalDays * dayW) - m.left));

  // posición vertical de cada tarea (para las flechas de dependencias)
  const rowIndex = new Map<string, number>();
  rows.forEach((r, i) => r.kind === "task" && rowIndex.set(r.t.id, i));

  function effective(r: Extract<Row, { kind: "task" }>) {
    if (!drag || drag.id !== r.t.id) return { start: r.start, end: r.end };
    const d = drag.delta;
    if (drag.mode === "move") return { start: addDays(r.start, d), end: addDays(r.end, d) };
    if (drag.mode === "start") {
      const s = addDays(r.start, d);
      return { start: s <= r.end ? s : r.end, end: r.end };
    }
    const e = addDays(r.end, d);
    return { start: r.start, end: e >= r.start ? e : r.start };
  }

  function onPointerDown(e: React.PointerEvent, t: Task, mode: Drag["mode"]) {
    if (!onReschedule || !canEdit(t) || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ id: t.id, mode, x0: e.clientX, delta: 0 });
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!drag) return;
    const delta = Math.round((e.clientX - drag.x0) / dayW);
    if (delta !== drag.delta) setDrag({ ...drag, delta });
  }
  async function onPointerUp(r: Extract<Row, { kind: "task" }>) {
    if (!drag) return;
    const d = drag;
    setDrag(null);
    if (d.delta === 0) {
      if (d.mode === "move") onOpen(r.t.id);
      return;
    }
    const { start, end } = effective(r);
    // sin fecha de inicio: al mover solo cambia el vencimiento (a menos que se estire el inicio)
    const startDate = r.hasStart || d.mode === "start" ? start : null;
    const dueDate = r.t.dueDate || d.mode === "end" || d.mode === "move" ? end : null;
    setSaving(r.t.id);
    try {
      await onReschedule!(r.t, { startDate, dueDate });
    } finally {
      setSaving(null);
    }
  }
  // efectivo durante el arrastre (se recalcula en el render)
  const effectiveRef = (r: Extract<Row, { kind: "task" }>) => effective(r);

  const height = rows.length * ROW;
  const width = totalDays * dayW;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="flex rounded-md bg-slate-200/70 p-0.5 text-sm" role="radiogroup" aria-label="Escala">
          {(
            [
              ["weeks", "Días"],
              ["months", "Semanas"],
            ] as const
          ).map(([v, l]) => (
            <button
              key={v}
              role="radio"
              aria-checked={zoom === v}
              onClick={() => setZoom(v)}
              className={`rounded px-3 py-0.5 ${zoom === v ? "bg-white font-medium shadow-sm" : "text-slate-500"}`}
            >
              {l}
            </button>
          ))}
        </div>
        <button
          onClick={() => scroller.current && (scroller.current.scrollLeft = Math.max(0, x(today) - 200))}
          title="Ir a hoy"
          className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-sm hover:bg-slate-50"
        >
          Hoy
        </button>
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
          {(["TODO", "IN_PROGRESS", "REVIEW", "DONE"] as const).map((s) => (
            <span key={s} className="flex items-center gap-1">
              <span className="h-2.5 w-4 rounded-sm" style={{ background: STATUS_COLOR[s] }} /> {STATUS_LABELS[s]}
            </span>
          ))}
          <span className="flex items-center gap-1">
            <svg width="22" height="8" aria-hidden>
              <path d="M0 4 H18" stroke="#64748b" strokeWidth="1.5" />
              <path d="M15 1 L19 4 L15 7" fill="none" stroke="#64748b" strokeWidth="1.5" />
            </svg>
            depende de
          </span>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-500">
          Ninguna tarea de esta vista tiene fechas. Ponles «Inicio» y «Vencimiento» para verlas en el cronograma.
        </p>
      ) : (
        <div className="flex overflow-hidden rounded-xl border border-slate-200 bg-white">
          {/* columna de nombres */}
          <div className="shrink-0 border-r border-slate-200" style={{ width: LABEL_W }}>
            <div className="h-[46px] border-b border-slate-200 bg-slate-50" />
            {rows.map((r) =>
              r.kind === "group" ? (
                <div key={r.key} className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-3 text-xs font-semibold text-slate-700" style={{ height: ROW }}>
                  <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: r.color }} />
                  <span className="truncate">{r.label}</span>
                  {r.sub && <span className="font-normal text-slate-400">· {r.sub}</span>}
                </div>
              ) : (
                <button
                  key={r.key}
                  onClick={() => onOpen(r.t.id)}
                  className="flex w-full items-center gap-2 border-b border-slate-100 px-3 text-left text-[13px] hover:bg-slate-50"
                  style={{ height: ROW }}
                  title={r.t.title}
                >
                  <span className={`min-w-0 flex-1 truncate ${r.t.status === "DONE" ? "text-slate-400 line-through" : ""}`}>
                    {r.t.blocked && r.t.status !== "DONE" ? "🔒 " : ""}
                    {r.t.title}
                  </span>
                  <AvatarStack users={r.t.assignees} size={18} max={2} />
                </button>
              ),
            )}
          </div>

          {/* zona de tiempo */}
          <div ref={scroller} className="min-w-0 flex-1 overflow-x-auto">
            <div className="relative" style={{ width, minHeight: height + 46 }}>
              {/* cabecera */}
              <div className="sticky top-0 z-10 h-[46px] border-b border-slate-200 bg-slate-50">
                {months.map((m) => (
                  <div
                    key={m.left}
                    className="absolute top-0 h-[22px] truncate border-l border-slate-200 px-1.5 text-[11px] font-medium leading-[22px] text-slate-600 first-letter:uppercase"
                    style={{ left: m.left, width: m.width }}
                  >
                    {m.label}
                  </div>
                ))}
                {ticks.map((t) => (
                  <div
                    key={t.left}
                    className={`absolute top-[22px] h-6 text-center text-[10px] leading-6 ${t.weekend ? "text-slate-300" : "text-slate-500"}`}
                    style={{ left: t.left, width: zoom === "weeks" ? dayW : 7 * dayW, textAlign: zoom === "weeks" ? "center" : "left" }}
                  >
                    {t.label}
                  </div>
                ))}
              </div>

              <div className="relative" style={{ height }}>
                {/* fines de semana */}
                {zoom === "weeks" &&
                  ticks
                    .filter((t) => t.weekend)
                    .map((t) => <div key={t.left} className="absolute top-0 bg-slate-50" style={{ left: t.left, width: dayW, height }} />)}
                {/* franjas de sprint */}
                {rows.map(
                  (r) =>
                    r.kind === "group" &&
                    r.band && (
                      <div
                        key={`b${r.key}`}
                        className="absolute top-0 border-x border-dashed border-indigo-200 bg-indigo-50/40"
                        style={{ left: x(r.band.start), width: (diff(r.band.start, r.band.end) + 1) * dayW, height }}
                        title={`${r.label}: ${fmt(r.band.start)} – ${fmt(r.band.end)}`}
                      />
                    ),
                )}
                {/* líneas de fila */}
                {rows.map((r, i) => (
                  <div
                    key={`l${r.key}`}
                    className={`absolute left-0 border-b border-slate-100 ${r.kind === "group" ? "bg-slate-50/70" : ""}`}
                    style={{ top: i * ROW, height: ROW, width }}
                  />
                ))}
                {/* hoy */}
                <div className="absolute top-0 z-[5] w-px bg-red-400" style={{ left: x(today) + dayW / 2, height }} title="Hoy" />

                {/* barras */}
                {rows.map((r, i) => {
                  if (r.kind === "group") {
                    if (!r.band) return null;
                    return (
                      <div
                        key={`g${r.key}`}
                        className="absolute h-1.5 rounded-full opacity-60"
                        style={{ top: i * ROW + ROW / 2 - 3, left: x(r.band.start), width: (diff(r.band.start, r.band.end) + 1) * dayW, background: r.color }}
                      />
                    );
                  }
                  const t = r.t;
                  const { start, end } = effectiveRef(r);
                  const left = x(start);
                  const w = Math.max(dayW, (diff(start, end) + 1) * dayW);
                  const overdue = t.status !== "DONE" && !!t.dueDate && t.dueDate < today;
                  const editable = !!onReschedule && canEdit(t);
                  const pct = t._count.subtasks ? t._count.subtasksDone / t._count.subtasks : t.status === "DONE" ? 1 : 0;
                  const isDrag = drag?.id === t.id;
                  return (
                    <div
                      key={t.id}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => e.key === "Enter" && onOpen(t.id)}
                      onPointerDown={(e) => (editable ? onPointerDown(e, t, "move") : undefined)}
                      onPointerMove={onPointerMove}
                      onPointerUp={editable ? () => onPointerUp(r) : undefined}
                      onClick={() => !editable && onOpen(t.id)}
                      title={`${t.title}\n${r.hasStart ? `${fmt(start)} → ` : ""}${t.dueDate ? `vence ${fmt(end)}` : "sin vencimiento"} · ${STATUS_LABELS[t.status]}${editable ? "\nArrastra para mover; estira los bordes para cambiar inicio o fin" : ""}`}
                      className={`group absolute z-[6] flex items-center overflow-hidden rounded-md text-[11px] font-medium text-white shadow-sm ${
                        editable ? (isDrag ? "cursor-grabbing" : "cursor-grab") : "cursor-pointer"
                      } ${overdue ? "ring-2 ring-red-400" : ""} ${saving === t.id ? "opacity-60" : ""} ${isDrag ? "ring-2 ring-indigo-400" : ""}`}
                      style={{
                        top: i * ROW + 6,
                        height: ROW - 12,
                        left,
                        width: w,
                        background: `linear-gradient(90deg, ${STATUS_COLOR[t.status]} ${pct * 100}%, ${STATUS_COLOR[t.status]}b3 ${pct * 100}%)`,
                        // sin fecha de inicio: barra de un día con borde punteado a la izquierda
                        borderLeft: r.hasStart ? undefined : "2px dashed rgba(255,255,255,.7)",
                      }}
                    >
                      {editable && (
                        <span
                          onPointerDown={(e) => onPointerDown(e, t, "start")}
                          className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize bg-black/0 group-hover:bg-black/15"
                          aria-hidden
                        />
                      )}
                      {w > 60 && <span className="truncate px-2">{t.title}</span>}
                      {editable && (
                        <span
                          onPointerDown={(e) => onPointerDown(e, t, "end")}
                          className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize bg-black/0 group-hover:bg-black/15"
                          aria-hidden
                        />
                      )}
                    </div>
                  );
                })}
                {/* etiqueta de fechas durante el arrastre */}
                {drag &&
                  (() => {
                    const i = rowIndex.get(drag.id);
                    const r = i !== undefined ? rows[i] : null;
                    if (!r || r.kind !== "task") return null;
                    const { start, end } = effective(r);
                    return (
                      <div
                        className="absolute z-20 rounded bg-slate-900 px-1.5 py-0.5 text-[11px] text-white"
                        style={{ top: i! * ROW - 18, left: x(start) }}
                      >
                        {start === end ? fmt(end) : `${fmt(start)} → ${fmt(end)}`}
                      </div>
                    );
                  })()}

                {/* dependencias */}
                <svg className="pointer-events-none absolute left-0 top-0 z-[7]" width={width} height={height} aria-hidden>
                  <defs>
                    <marker id="tl-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                      <path d="M0 0 L8 4 L0 8 z" fill="#64748b" />
                    </marker>
                    <marker id="tl-arrow-bad" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                      <path d="M0 0 L8 4 L0 8 z" fill="#ef4444" />
                    </marker>
                  </defs>
                  {rows.map((r) => {
                    if (r.kind !== "task") return null;
                    const ti = rowIndex.get(r.t.id)!;
                    const me = effective(r);
                    return r.t.dependsOn.map((dep) => {
                      const di = rowIndex.get(dep.id);
                      if (di === undefined) return null;
                      const dr = rows[di] as Extract<Row, { kind: "task" }>;
                      const de = effective(dr);
                      const x1 = x(de.end) + dayW;
                      const y1 = di * ROW + ROW / 2;
                      const x2 = x(me.start);
                      const y2 = ti * ROW + ROW / 2;
                      const bad = de.end >= me.start && dep.status !== "DONE";
                      const path =
                        x2 - 12 > x1
                          ? `M${x1} ${y1} H${x1 + 6} V${y2} H${x2 - 1}`
                          : `M${x1} ${y1} H${x1 + 6} V${(y1 + y2) / 2} H${x2 - 10} V${y2} H${x2 - 1}`;
                      return (
                        <path
                          key={`${dep.id}-${r.t.id}`}
                          d={path}
                          fill="none"
                          stroke={bad ? "#ef4444" : "#64748b"}
                          strokeWidth="1.4"
                          markerEnd={`url(#${bad ? "tl-arrow-bad" : "tl-arrow"})`}
                        />
                      );
                    });
                  })}
                </svg>
              </div>
            </div>
          </div>
        </div>
      )}

      {undated.length > 0 && (
        <details className="mt-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">
          <summary className="cursor-pointer text-slate-600">
            {undated.length} {undated.length === 1 ? "tarea sin fechas" : "tareas sin fechas"} (no aparecen en el cronograma)
          </summary>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {undated.map((t) => (
              <li key={t.id}>
                <button onClick={() => onOpen(t.id)} className="rounded-md border border-slate-200 px-2 py-0.5 text-xs hover:border-indigo-300">
                  {t.title}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="mt-2 text-xs text-slate-500">
        Cada barra va de la fecha de inicio al vencimiento (sin inicio: solo el día que vence). El relleno muestra el avance de las subtareas; borde rojo =
        vencida; flecha roja = empieza antes de que termine aquello de lo que depende.
      </p>
    </div>
  );
}
