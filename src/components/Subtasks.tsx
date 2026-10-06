"use client";

import { useState } from "react";
import { STATUS_LABELS, type Status } from "@/lib/constants";
import { api, formatDate, isOverdue, timeAgo } from "@/lib/client";
import type { Subtask, SubtaskDraft, Task, TaskDetail, User } from "@/lib/types";
import { fmtDuration, timer } from "@/lib/timerStore";
import { Avatar } from "./Avatar";
import { Markdown } from "./Markdown";
import { inputCls } from "./Modal";
import { TimerButton } from "./Timer";
import { AttachmentList } from "./Attachments";

// ─── Piezas pequeñas ─────────────────────────────────────────────────────────

const STATUS_BADGE: Record<Status, string> = {
  TODO: "bg-slate-100 text-slate-700",
  IN_PROGRESS: "bg-blue-50 text-blue-700",
  REVIEW: "bg-amber-50 text-amber-800",
  DONE: "bg-emerald-50 text-emerald-700",
};

export function StatusBadge({ status }: { status: Status }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_BADGE[status]}`}>
      {STATUS_LABELS[status]}
    </span>
  );
}

export function ProgressBar({ done, total, className = "" }: { done: number; total: number; className?: string }) {
  if (!total) return null;
  const pct = Math.round((done / total) * 100);
  return (
    <div className={`flex items-center gap-2 ${className}`} title={`${done} de ${total} subtareas`}>
      <div
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`h-full rounded-full ${done === total ? "bg-emerald-500" : "bg-indigo-500"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="shrink-0 text-xs tabular-nums text-slate-500">
        {done}/{total}
      </span>
    </div>
  );
}

function Check({ checked, disabled, onChange, label }: { checked: boolean; disabled?: boolean; onChange: () => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition ${
        checked ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-300 bg-white hover:border-indigo-400"
      } ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
    >
      {checked && (
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2.5}>
          <path d="M3.5 8.5l3 3 6-6.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </button>
  );
}

// ─── Checklist de una tarea existente ───────────────────────────────────────

type Mode = "leader" | "member" | "readonly";

/** Resumen por persona: "Luis 2/3 · Sofía 1/4" */
export function PeopleProgress({ task }: { task: Task }) {
  const rows = task.assignees
    .map((u) => ({ u, c: task._count.byAssignee[u.id] }))
    .filter((r) => r.c && r.c.n > 0);
  const free = task._count.byAssignee["_"];
  if (rows.length < 1 || (rows.length === 1 && !free)) return null;
  return (
    <ul className="mb-3 flex flex-wrap gap-1.5">
      {rows.map(({ u, c }) => (
        <li
          key={u.id}
          className={`flex items-center gap-1.5 rounded-full border py-0.5 pl-0.5 pr-2 text-xs ${
            c.done === c.n ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 text-slate-600"
          }`}
        >
          <Avatar user={u} size={18} />
          {u.name.split(" ")[0]} <span className="tabular-nums">{c.done}/{c.n}</span>
        </li>
      ))}
      {free && free.n > 0 && (
        <li className="flex items-center gap-1 rounded-full border border-dashed border-slate-300 px-2 py-0.5 text-xs text-slate-500">
          Cualquiera <span className="tabular-nums">{free.done}/{free.n}</span>
        </li>
      )}
    </ul>
  );
}

export function SubtaskChecklist({
  task,
  mode,
  me,
  onChanged,
  onError,
}: {
  task: TaskDetail;
  mode: Mode;
  me: User | null;
  onChanged: () => Promise<void> | void;
  onError: (msg: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [onlyMine, setOnlyMine] = useState(false);
  const locked = mode === "member" && (task.status === "REVIEW" || task.status === "DONE");
  const blocked = mode === "member" && task.blocked;
  const done = task.subtasks.filter((s) => s.done).length;
  const multi = task.assignees.length > 1;
  const isMine = (s: Subtask) => !!me && (s.assigneeId === null || s.assigneeId === me.id);
  const canCheck = (s: Subtask) => mode === "leader" || (mode === "member" && isMine(s));
  // orden local mientras se arrastra (se confirma en el servidor al soltar)
  const [order, setOrder] = useState<string[] | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const ordered = order
    ? order.map((id) => task.subtasks.find((x) => x.id === id)).filter((x): x is Subtask => !!x)
    : task.subtasks;
  const list = onlyMine ? ordered.filter((s) => s.assigneeId === me?.id) : ordered;
  const canReorder = mode === "leader" && task.subtasks.length > 1;

  async function saveOrder(ids: string[]) {
    setOrder(ids);
    try {
      await api(`/api/tasks/${task.id}/subtasks/order`, { method: "PUT", body: JSON.stringify({ ids }) });
      await onChanged();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setOrder(null);
    }
  }
  function move(id: string, delta: number) {
    const ids = ordered.map((x) => x.id);
    const i = ids.indexOf(id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    saveOrder(ids);
  }
  const timerOk = task.status !== "DONE" && mode !== "readonly";

  async function call(id: string, fn: () => Promise<unknown>) {
    setBusy(id);
    try {
      await fn();
      await onChanged();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const toggle = (s: Subtask) =>
    call(s.id, async () => {
      await api(`/api/subtasks/${s.id}`, { method: "PATCH", body: JSON.stringify({ done: !s.done }) });
      // al completarla, el servidor detiene su cronómetro
      if (!s.done) await timer.refresh().catch(() => {});
    });

  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">
          Subtareas {task.subtasks.length > 0 && <span className="font-normal text-slate-500">· {done} de {task.subtasks.length}</span>}
        </h3>
        <div className="flex items-center gap-3">
          {mode === "member" && multi && (
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />
              Solo las mías
            </label>
          )}
          {mode === "leader" && !adding && (
            <button type="button" onClick={() => setAdding(true)} className="text-xs font-medium text-indigo-600 hover:underline">
              + Agregar subtarea
            </button>
          )}
        </div>
      </div>
      <ProgressBar done={done} total={task.subtasks.length} className="mb-2" />
      {multi && <PeopleProgress task={task} />}

      {locked && (
        <p className="mb-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {task.status === "REVIEW"
            ? "Todas las subtareas están completas. La tarea está en revisión: espera la respuesta del líder."
            : "Tarea aprobada por el líder."}
        </p>
      )}
      {blocked && !locked && (
        <p className="mb-2 rounded-md bg-slate-100 px-3 py-2 text-xs text-slate-700">
          🔒 No puedes completar subtareas hasta que terminen las tareas de las que depende.
        </p>
      )}

      {task.subtasks.length === 0 && !adding && (
        <p className="rounded-md border border-dashed border-slate-300 px-3 py-4 text-center text-xs text-slate-500">
          {mode === "leader"
            ? "Sin subtareas. Agrega pasos para que el progreso se calcule solo."
            : "Esta tarea no tiene subtareas."}
        </p>
      )}

      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {list.map((s) => {
          const overdue = !s.done && isOverdue(s.dueDate, "TODO");
          const expanded = open === s.id;
          const allowed = canCheck(s);
          const othersTurn = mode === "member" && !allowed;
          return (
            <li
              key={s.id}
              draggable={canReorder && !expanded}
              onDragStart={(e) => {
                if (!canReorder) return;
                e.dataTransfer.effectAllowed = "move";
                setDragId(s.id);
                setOrder(ordered.map((x) => x.id));
              }}
              onDragOver={(e) => {
                if (!dragId || dragId === s.id || !order) return;
                e.preventDefault();
                const ids = order.filter((x) => x !== dragId);
                ids.splice(ids.indexOf(s.id) + (order.indexOf(dragId) < order.indexOf(s.id) ? 1 : 0), 0, dragId);
                if (ids.join() !== order.join()) setOrder(ids);
              }}
              onDrop={(e) => e.preventDefault()}
              onDragEnd={() => {
                const before = task.subtasks.map((x) => x.id).join();
                const ids = order;
                setDragId(null);
                if (ids && ids.join() !== before) saveOrder(ids);
                else setOrder(null);
              }}
              className={`px-3 py-2.5 ${busy === s.id ? "opacity-60" : ""} ${othersTurn ? "bg-slate-50/60" : ""} ${
                dragId === s.id ? "bg-indigo-50 opacity-70" : ""
              }`}
            >
              <div className="flex items-start gap-3">
                {canReorder && (
                  <span className="-ml-1 mt-0.5 flex shrink-0 flex-col text-[10px] leading-none text-slate-400">
                    <button
                      type="button"
                      onClick={() => move(s.id, -1)}
                      disabled={ordered[0]?.id === s.id || order !== null}
                      className="rounded px-0.5 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                      aria-label={`Subir «${s.title}»`}
                    >
                      ▲
                    </button>
                    <span className="cursor-grab select-none px-0.5 active:cursor-grabbing" title="Arrastra para reordenar" aria-hidden>
                      ⋮⋮
                    </span>
                    <button
                      type="button"
                      onClick={() => move(s.id, 1)}
                      disabled={ordered[ordered.length - 1]?.id === s.id || order !== null}
                      className="rounded px-0.5 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                      aria-label={`Bajar «${s.title}»`}
                    >
                      ▼
                    </button>
                  </span>
                )}
                <Check
                  checked={s.done}
                  disabled={!allowed || locked || (blocked && !s.done) || busy !== null}
                  onChange={() => toggle(s)}
                  label={othersTurn ? `«${s.title}» le corresponde a ${s.assignee?.name ?? "otra persona"}` : `Marcar «${s.title}»`}
                />
                <button
                  type="button"
                  onClick={() => setOpen(expanded ? null : s.id)}
                  className="min-w-0 flex-1 text-left"
                  aria-expanded={expanded}
                >
                  <span className={`block text-sm ${s.done ? "text-slate-400 line-through" : othersTurn ? "text-slate-500" : "text-slate-800"}`}>
                    {s.title}
                  </span>
                  <span className="flex flex-wrap gap-x-3 text-xs text-slate-500">
                    {s.dueDate && (
                      <span className={overdue ? "font-medium text-red-600" : ""}>
                        {overdue ? "Vencida · " : "Para el "}
                        {formatDate(s.dueDate)}
                      </span>
                    )}
                    {(s.estimateHours || s.loggedHours) ? (
                      <span title="Tiempo real / estimado">
                        ⏱ {s.loggedHours ? fmtDuration(s.loggedHours) : ""}
                        {s.loggedHours && s.estimateHours ? " / " : ""}
                        {s.estimateHours ? `${fmtDuration(s.estimateHours)} est.` : ""}
                      </span>
                    ) : null}
                    {s.done && s.doneAt && (
                      <span>
                        Hecha {timeAgo(s.doneAt)}
                        {s.doneBy ? ` por ${s.doneBy.name.split(" ")[0]}` : ""}
                      </span>
                    )}
                    {(() => {
                      const n = task.attachments.filter((a) => a.subtaskId === s.id).length;
                      return n > 0 ? <span title={`${n} archivos adjuntos`}>📎 {n}</span> : null;
                    })()}
                    {(s.description.trim() || (allowed && task.status !== "DONE")) && !expanded && (
                      <span className="text-indigo-600">{s.description.trim() ? "Ver detalles" : "Detalles y archivos"}</span>
                    )}
                  </span>
                </button>
                <div className="flex shrink-0 items-center gap-1.5">
                  {timerOk && !s.done && allowed && !locked && (
                    <TimerButton taskId={task.id} subtaskId={s.id} compact onChanged={onChanged} onError={onError} />
                  )}
                  {(multi || s.assignee) &&
                    (s.assignee ? (
                      <Avatar user={s.assignee} size={22} />
                    ) : (
                      <span
                        title="Cualquiera de los responsables"
                        className="inline-flex h-[22px] items-center rounded-full border border-dashed border-slate-300 px-1.5 text-[10px] text-slate-500"
                      >
                        Todos
                      </span>
                    ))}
                </div>
              </div>
              {expanded && (
                <div className="ml-8 mt-2">
                  <AttachmentList
                    task={task}
                    subtaskId={s.id}
                    me={me}
                    canUpload={allowed}
                    onChanged={onChanged}
                    onError={onError}
                  />
                </div>
              )}
              {expanded &&
                (mode === "leader" ? (
                  <SubtaskEditForm
                    sub={s}
                    people={task.assignees}
                    onSave={(patch) =>
                      call(s.id, () => api(`/api/subtasks/${s.id}`, { method: "PATCH", body: JSON.stringify(patch) })).then(() =>
                        setOpen(null),
                      )
                    }
                    onDelete={() => {
                      if (window.confirm(`¿Eliminar la subtarea «${s.title}»?`))
                        call(s.id, () => api(`/api/subtasks/${s.id}`, { method: "DELETE" }));
                    }}
                  />
                ) : (
                  s.description.trim() && (
                    <div className="ml-8 mt-2 rounded-md bg-slate-50 px-3 py-2">
                      <Markdown>{s.description}</Markdown>
                    </div>
                  )
                ))}
            </li>
          );
        })}
        {adding && (
          <li className="px-3 py-2.5">
            <SubtaskFields
              autoFocus
              keepOpen
              people={task.assignees}
              submitLabel="Agregar"
              onCancel={() => setAdding(false)}
              onSubmit={(v) => call("new", () => api(`/api/tasks/${task.id}/subtasks`, { method: "POST", body: JSON.stringify(toApi(v)) }))}
            />
          </li>
        )}
      </ul>
    </section>
  );
}

type FieldValues = { title: string; description: string; dueDate: string; assigneeId: string; estimateHours: string };
const EMPTY: FieldValues = { title: "", description: "", dueDate: "", assigneeId: "", estimateHours: "" };

/** Convierte los campos del formulario al formato de la API. */
export const toApi = (v: FieldValues) => ({
  title: v.title,
  description: v.description,
  dueDate: v.dueDate || null,
  assigneeId: v.assigneeId || null,
  estimateHours: v.estimateHours ? Number(v.estimateHours.replace(",", ".")) || null : null,
});

function SubtaskEditForm({
  sub,
  people,
  onSave,
  onDelete,
}: {
  sub: Subtask;
  people: User[];
  onSave: (patch: ReturnType<typeof toApi>) => void;
  onDelete: () => void;
}) {
  return (
    <div className="ml-8 mt-2">
      <SubtaskFields
        people={people}
        initial={{
          title: sub.title,
          description: sub.description,
          dueDate: sub.dueDate ?? "",
          assigneeId: sub.assigneeId ?? "",
          estimateHours: sub.estimateHours != null ? String(sub.estimateHours) : "",
        }}
        submitLabel="Guardar"
        onSubmit={(v) => onSave(toApi(v))}
        extra={
          <button type="button" onClick={onDelete} className="mr-auto text-xs text-red-600 hover:underline">
            Eliminar
          </button>
        }
      />
    </div>
  );
}

/** Campos de una subtarea: título, quién la hace, horas estimadas, notas y fecha límite. */
function SubtaskFields({
  initial = EMPTY,
  people,
  submitLabel,
  onSubmit,
  onCancel,
  extra,
  autoFocus,
  keepOpen,
}: {
  initial?: FieldValues;
  people: User[];
  submitLabel: string;
  onSubmit: (v: FieldValues) => void | Promise<void>;
  onCancel?: () => void;
  extra?: React.ReactNode;
  autoFocus?: boolean;
  keepOpen?: boolean;
}) {
  const [v, setV] = useState(initial);
  const [showMore, setShowMore] = useState(!!(initial.description || initial.dueDate));

  async function submit() {
    if (!v.title.trim()) return;
    await onSubmit({ ...v, title: v.title.trim() });
    if (keepOpen) {
      // conserva la persona elegida: suele cargar varias seguidas para la misma
      setV({ ...EMPTY, assigneeId: v.assigneeId });
      setShowMore(false);
    }
  }

  return (
    <div className="space-y-2">
      <input
        className={inputCls}
        placeholder="Ej: Conectar a la base de datos"
        value={v.title}
        autoFocus={autoFocus}
        maxLength={200}
        onChange={(e) => setV({ ...v, title: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
          if (e.key === "Escape" && onCancel) {
            e.stopPropagation();
            onCancel();
          }
        }}
      />
      <div className="grid grid-cols-[1fr_110px] gap-2">
        <select
          className={inputCls}
          value={v.assigneeId}
          onChange={(e) => setV({ ...v, assigneeId: e.target.value })}
          aria-label="Quién la hace"
          disabled={people.length === 0}
          title={people.length === 0 ? "Primero elige los responsables de la tarea" : undefined}
        >
          <option value="">{people.length > 1 ? "Cualquiera de los responsables" : people.length ? "El responsable" : "Sin responsables aún"}</option>
          {people.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        <input
          className={inputCls}
          inputMode="decimal"
          placeholder="Horas est."
          aria-label="Horas estimadas"
          value={v.estimateHours}
          onChange={(e) => setV({ ...v, estimateHours: e.target.value.replace(/[^\d.,]/g, "") })}
        />
      </div>
      {showMore ? (
        <div className="grid gap-2 sm:grid-cols-[1fr_160px]">
          <textarea
            className={`${inputCls} min-h-16`}
            placeholder="Notas o detalles (opcional, admite Markdown)"
            value={v.description}
            onChange={(e) => setV({ ...v, description: e.target.value })}
          />
          <div>
            <label className="mb-1 block text-xs text-slate-500">Fecha límite (opcional)</label>
            <input type="date" className={inputCls} value={v.dueDate} onChange={(e) => setV({ ...v, dueDate: e.target.value })} />
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setShowMore(true)} className="text-xs text-slate-500 hover:text-slate-800">
          + Notas y fecha límite
        </button>
      )}
      <div className="flex items-center justify-end gap-2">
        {extra}
        {onCancel && (
          <button type="button" onClick={onCancel} className="rounded-md px-2.5 py-1 text-xs hover:bg-slate-100">
            Cancelar
          </button>
        )}
        <button
          type="button"
          onClick={submit}
          disabled={!v.title.trim()}
          className="rounded-md bg-slate-800 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-900 disabled:opacity-40"
        >
          {submitLabel}
        </button>
      </div>
    </div>
  );
}

// ─── Editor de subtareas para una tarea NUEVA (borrador local) ──────────────

export function SubtaskDraftEditor({
  drafts,
  people,
  onChange,
}: {
  drafts: SubtaskDraft[];
  people: User[];
  onChange: (d: SubtaskDraft[]) => void;
}) {
  const who = (id: string) => people.find((u) => u.id === id) ?? null;
  return (
    <section>
      <h3 className="mb-1 text-sm font-semibold">
        Subtareas {drafts.length > 0 && <span className="font-normal text-slate-500">· {drafts.length}</span>}
      </h3>
      <p className="mb-2 text-xs text-slate-500">
        {people.length > 1
          ? "Reparte el trabajo: cada persona solo marca las suyas. Cuando estén todas, la tarea pasa a «En revisión»."
          : "El responsable las marca al completarlas. Con una marcada la tarea pasa a «En curso»; con todas, a «En revisión»."}
      </p>
      {drafts.length > 0 && (
        <ol className="mb-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
          {drafts.map((d, i) => {
            const owner = who(d.assigneeId);
            return (
              <li key={d.key} className="flex items-start gap-3 px-3 py-2">
                <span className="mt-0.5 w-5 shrink-0 text-right text-xs tabular-nums text-slate-400">{i + 1}.</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm">{d.title}</p>
                  {(d.dueDate || d.description || d.estimateHours) && (
                    <p className="truncate text-xs text-slate-500">
                      {[
                        d.estimateHours && `${d.estimateHours} h est.`,
                        d.dueDate && `Para el ${formatDate(d.dueDate)}`,
                        d.description,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                </div>
                {people.length > 0 && (
                  <select
                    value={owner ? d.assigneeId : ""}
                    onChange={(e) => onChange(drafts.map((x) => (x.key === d.key ? { ...x, assigneeId: e.target.value } : x)))}
                    className="max-w-32 shrink-0 rounded border border-slate-200 bg-white px-1 py-0.5 text-xs"
                    aria-label={`Quién hace «${d.title}»`}
                  >
                    <option value="">{people.length > 1 ? "Cualquiera" : "Responsable"}</option>
                    {people.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name.split(" ")[0]}
                      </option>
                    ))}
                  </select>
                )}
                <div className="flex shrink-0 gap-1 text-xs text-slate-400">
                  <button
                    type="button"
                    disabled={i === 0}
                    onClick={() => {
                      const n = [...drafts];
                      [n[i - 1], n[i]] = [n[i], n[i - 1]];
                      onChange(n);
                    }}
                    className="rounded px-1 hover:bg-slate-100 disabled:opacity-30"
                    aria-label="Subir"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={i === drafts.length - 1}
                    onClick={() => {
                      const n = [...drafts];
                      [n[i + 1], n[i]] = [n[i], n[i + 1]];
                      onChange(n);
                    }}
                    className="rounded px-1 hover:bg-slate-100 disabled:opacity-30"
                    aria-label="Bajar"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange(drafts.filter((x) => x.key !== d.key))}
                    className="rounded px-1 text-red-500 hover:bg-red-50"
                    aria-label={`Quitar ${d.title}`}
                  >
                    ✕
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div className="rounded-lg border border-dashed border-slate-300 p-3">
        <SubtaskFields
          keepOpen
          people={people}
          submitLabel="+ Añadir subtarea"
          onSubmit={(v) => onChange([...drafts, { ...v, key: crypto.randomUUID() }])}
        />
      </div>
    </section>
  );
}

// ─── Panel de revisión del líder ────────────────────────────────────────────

/** "Luis, Sofía y Ana" */
export function names(task: Task, first = false) {
  const n = task.assignees.map((u) => (first ? u.name.split(" ")[0] : u.name));
  return n.length <= 1 ? (n[0] ?? "") : `${n.slice(0, -1).join(", ")} y ${n[n.length - 1]}`;
}

export function ReviewPanel({
  task,
  onDone,
  onError,
}: {
  task: TaskDetail;
  onDone: () => Promise<void> | void;
  onError: (msg: string) => void;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [reopen, setReopen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function send(body: object) {
    setBusy(true);
    try {
      await api(`/api/tasks/${task.id}/review`, { method: "POST", body: JSON.stringify(body) });
      await onDone();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 p-4">
      <p className="text-sm font-semibold text-amber-900">Esta tarea espera tu revisión</p>
      <p className="mt-0.5 text-xs text-amber-800">
        {names(task) || "El responsable"}{" "}
        {task.subtasks.length
          ? task.assignees.length > 1
            ? "completaron todas las subtareas."
            : "completó todas las subtareas."
          : "la marcó como terminada."}{" "}
        ¿Está bien?
      </p>

      {!rejecting ? (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => send({ decision: "approve" })}
            className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            ✓ Aprobar
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setRejecting(true)}
            className="rounded-md border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50"
          >
            Rechazar y pedir cambios
          </button>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          {task.subtasks.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium text-slate-700">¿Qué subtareas hay que rehacer?</p>
              <ul className="space-y-1.5 rounded-md bg-white p-2">
                {task.subtasks.map((s) => (
                  <li key={s.id}>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={reopen.includes(s.id)}
                        onChange={(e) =>
                          setReopen((r) => (e.target.checked ? [...r, s.id] : r.filter((x) => x !== s.id)))
                        }
                      />
                      <span className="min-w-0 flex-1">{s.title}</span>
                      {(s.assignee ?? s.doneBy) && (
                        <span className="flex shrink-0 items-center gap-1 text-xs text-slate-500">
                          <Avatar user={s.assignee ?? s.doneBy} size={16} />
                          {(s.assignee ?? s.doneBy)!.name.split(" ")[0]}
                        </span>
                      )}
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <p className="mb-1 text-xs font-medium text-slate-700">
              Motivo (lo {task.assignees.length > 1 ? "verán" : "verá"} {names(task, true) || "el responsable"})
            </p>
            <textarea
              className={`${inputCls} min-h-20 bg-white`}
              placeholder="Ej: Falta validar el email en el formulario y manejar el error de conexión."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRejecting(false)} className="rounded-md px-3 py-1.5 text-sm hover:bg-amber-100">
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy || reason.trim().length < 3 || (task.subtasks.length > 0 && reopen.length === 0)}
              onClick={() => send({ decision: "reject", reason, reopen })}
              className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-40"
            >
              Rechazar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Aviso al responsable cuando el líder pidió cambios. */
export function ReviewNoteBanner({ note }: { note: string }) {
  return (
    <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3">
      <p className="text-sm font-semibold text-red-800">El líder pidió cambios</p>
      <p className="mt-0.5 whitespace-pre-wrap text-sm text-red-800">{note}</p>
    </div>
  );
}
