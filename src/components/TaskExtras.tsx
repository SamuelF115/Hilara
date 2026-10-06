"use client";

import { useEffect, useState } from "react";
import { STATUS_LABELS, type Status } from "@/lib/constants";
import { api } from "@/lib/client";
import type { Task, Template, User } from "@/lib/types";
import { Avatar } from "./Avatar";
import { inputCls } from "./Modal";

/** input sin ancho completo (para selects en línea) */
const inlineCls = inputCls.replace("w-full", "w-auto");

// ─── Varios responsables ─────────────────────────────────────────────────────

export function AssigneePicker({
  users,
  value,
  onChange,
}: {
  users: User[];
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const options = users.filter((u) => !u.disabledAt || value.includes(u.id));
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Responsables">
      {options.map((u) => {
        const on = value.includes(u.id);
        return (
          <button
            key={u.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== u.id) : [...value, u.id])}
            className={`flex items-center gap-1.5 rounded-full border py-0.5 pl-0.5 pr-2.5 text-sm transition ${
              on ? "border-indigo-400 bg-indigo-50 font-medium text-indigo-900" : "border-slate-200 text-slate-600 hover:border-slate-300"
            }`}
          >
            <Avatar user={u} size={22} />
            {u.name.split(" ")[0]}
            {on && <span aria-hidden>✓</span>}
          </button>
        );
      })}
      {options.length === 0 && <span className="text-xs text-slate-500">No hay personas activas en el equipo.</span>}
    </div>
  );
}

/** Avatares apilados (tarjeta, listas) */
export function AvatarStack({ users, size = 22, max = 3 }: { users: User[]; size?: number; max?: number }) {
  if (!users.length) return <Avatar user={null} size={size} />;
  const shown = users.slice(0, max);
  const rest = users.length - shown.length;
  return (
    <span className="flex shrink-0 -space-x-1.5" title={users.map((u) => u.name).join(", ")}>
      {shown.map((u) => (
        <span key={u.id} className="rounded-full ring-2 ring-white">
          <Avatar user={u} size={size} />
        </span>
      ))}
      {rest > 0 && (
        <span
          className="inline-flex items-center justify-center rounded-full bg-slate-200 font-semibold text-slate-600 ring-2 ring-white"
          style={{ width: size, height: size, fontSize: size * 0.4 }}
        >
          +{rest}
        </span>
      )}
    </span>
  );
}

// ─── Dependencias ────────────────────────────────────────────────────────────

export function DependencyPicker({
  taskId,
  value,
  onChange,
}: {
  taskId: string | null;
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const [all, setAll] = useState<Task[]>([]);
  useEffect(() => {
    api<Task[]>("/api/tasks").then(setAll).catch(() => {});
  }, []);
  const byId = new Map(all.map((t) => [t.id, t]));
  const options = all.filter((t) => t.id !== taskId && !value.includes(t.id) && t.status !== "DONE");

  return (
    <div className="space-y-1.5">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {value.map((id) => {
            const t = byId.get(id);
            const done = t?.status === "DONE";
            return (
              <li
                key={id}
                className={`flex max-w-full items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs ${
                  done ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-300 bg-slate-50 text-slate-700"
                }`}
              >
                <span aria-hidden>{done ? "✓" : "⏳"}</span>
                <span className="truncate">{t?.title ?? "…"}</span>
                {t && <span className="shrink-0 text-slate-500">· {STATUS_LABELS[t.status as Status]}</span>}
                <button
                  type="button"
                  onClick={() => onChange(value.filter((x) => x !== id))}
                  className="shrink-0 text-slate-400 hover:text-red-600"
                  aria-label="Quitar dependencia"
                >
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <select
        className={inputCls}
        value=""
        onChange={(e) => e.target.value && onChange([...value, e.target.value])}
        aria-label="Agregar dependencia"
      >
        <option value="">{value.length ? "+ Otra tarea de la que depende…" : "No depende de otra tarea"}</option>
        {options.map((t) => (
          <option key={t.id} value={t.id}>
            {t.title} ({STATUS_LABELS[t.status as Status]})
          </option>
        ))}
      </select>
    </div>
  );
}

/** Aviso: la tarea espera a otras */
export function BlockedBanner({ task }: { task: Task }) {
  const pending = task.dependsOn.filter((d) => d.status !== "DONE");
  if (!pending.length) return null;
  return (
    <div className="rounded-lg border border-slate-300 bg-slate-100 px-4 py-3 text-sm text-slate-800">
      <p className="font-semibold">🔒 Bloqueada</p>
      <p className="mt-0.5 text-xs">
        Espera a que se termine{pending.length > 1 ? "n" : ""}:{" "}
        {pending.map((d, i) => (
          <span key={d.id}>
            {i > 0 && ", "}«{d.title}» ({STATUS_LABELS[d.status as Status]})
          </span>
        ))}
        .
      </p>
    </div>
  );
}

// ─── Repetición ──────────────────────────────────────────────────────────────

export type RepeatForm = { frequency: "" | "DAILY" | "WEEKLY" | "MONTHLY"; weekday: number; monthDay: number; dueInDays: string };
export const NO_REPEAT: RepeatForm = { frequency: "", weekday: 1, monthDay: 1, dueInDays: "" };
const WEEKDAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

export function repeatToApi(r: RepeatForm) {
  if (!r.frequency) return null;
  return {
    frequency: r.frequency,
    weekday: r.frequency === "WEEKLY" ? r.weekday : null,
    monthDay: r.frequency === "MONTHLY" ? r.monthDay : null,
    dueInDays: r.dueInDays === "" ? null : Number(r.dueInDays),
  };
}

export function RepeatPicker({ value, onChange }: { value: RepeatForm; onChange: (r: RepeatForm) => void }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <select
          className={inlineCls}
          value={value.frequency}
          onChange={(e) => onChange({ ...value, frequency: e.target.value as RepeatForm["frequency"] })}
          aria-label="Repetir"
        >
          <option value="">No se repite</option>
          <option value="DAILY">Cada día</option>
          <option value="WEEKLY">Cada semana</option>
          <option value="MONTHLY">Cada mes</option>
        </select>
        {value.frequency === "WEEKLY" && (
          <select
            className={inlineCls}
            value={value.weekday}
            onChange={(e) => onChange({ ...value, weekday: Number(e.target.value) })}
            aria-label="Día de la semana"
          >
            {WEEKDAYS.map((d, i) => (
              <option key={d} value={i}>
                los {d.toLowerCase()}
              </option>
            ))}
          </select>
        )}
        {value.frequency === "MONTHLY" && (
          <select
            className={inlineCls}
            value={value.monthDay}
            onChange={(e) => onChange({ ...value, monthDay: Number(e.target.value) })}
            aria-label="Día del mes"
          >
            {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                el día {d}
              </option>
            ))}
          </select>
        )}
        {value.frequency && (
          <label className="flex items-center gap-1.5 whitespace-nowrap text-xs text-slate-600">
            vence a los
            <input
              className={`${inputCls.replace("w-full", "")} w-16`}
              inputMode="numeric"
              placeholder="—"
              value={value.dueInDays}
              onChange={(e) => onChange({ ...value, dueInDays: e.target.value.replace(/\D/g, "").slice(0, 3) })}
            />
            días
          </label>
        )}
      </div>
      {value.frequency && (
        <p className="text-xs text-slate-500">
          Se crea esta tarea ahora y luego una copia nueva {value.frequency === "DAILY" ? "cada día" : value.frequency === "WEEKLY" ? `cada ${WEEKDAYS[value.weekday].toLowerCase()}` : `el día ${value.monthDay} de cada mes`}{" "}
          (con los mismos responsables y subtareas). Se gestiona en Administración → Tareas recurrentes.
        </p>
      )}
    </div>
  );
}

// ─── Plantillas ──────────────────────────────────────────────────────────────

export function TemplateSelect({ onApply }: { onApply: (t: Template) => void }) {
  const [list, setList] = useState<Template[]>([]);
  useEffect(() => {
    api<Template[]>("/api/templates").then(setList).catch(() => {});
  }, []);
  if (!list.length) return null;
  return (
    <div className="flex items-center gap-2 rounded-lg bg-indigo-50/60 px-3 py-2">
      <span className="text-xs font-medium text-indigo-900">Usar plantilla</span>
      <select
        className={`${inputCls} flex-1 bg-white`}
        value=""
        onChange={(e) => {
          const t = list.find((x) => x.id === e.target.value);
          if (t) onApply(t);
        }}
        aria-label="Usar plantilla"
      >
        <option value="">Elegir…</option>
        {list.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name} {t.task.subtasks.length ? `(${t.task.subtasks.length} subtareas)` : ""}
          </option>
        ))}
      </select>
    </div>
  );
}
