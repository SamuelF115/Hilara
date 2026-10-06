"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { Tag } from "@/lib/types";
import { fmtDuration } from "@/lib/timerStore";
import { Avatar } from "./Avatar";
import { ChartCard, Legend, LineChart, SERIES } from "./charts";

// ─── Burndown ────────────────────────────────────────────────────────────────

type Burn = {
  tag: { id: string; name: string; color: string; targetDate: string | null };
  unit: "points" | "tasks" | "hours";
  series: { date: string; label: string; remaining: number | null; scope: number | null; ideal: number | null }[];
  total: number;
  done: number;
  remaining: number;
  ratePerWeek?: number;
  forecast: { date: string; label: string; onTrack: boolean | null } | null;
  ideal: boolean;
  todayIndex: number;
  unestimated: number;
};
const UNIT_TXT = { points: ["puntos", "pts"], tasks: ["tareas", "tareas"], hours: ["horas estimadas", "h"] } as const;

export function BurndownCard() {
  const [tags, setTags] = useState<Tag[] | null>(null);
  const [tagId, setTagId] = useState("");
  const [unit, setUnit] = useState<Burn["unit"]>("points");
  const [b, setB] = useState<Burn | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Tag[]>("/api/tags")
      .then((list) => {
        setTags(list);
        // por defecto: la etiqueta con fecha meta más próxima
        const withTarget = list.filter((t) => t.targetDate).sort((a, b) => a.targetDate!.localeCompare(b.targetDate!));
        setTagId((withTarget[0] ?? list[0])?.id ?? "");
      })
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!tagId) return;
    api<Burn>(`/api/metrics/burndown?tagId=${tagId}&unit=${unit}`)
      .then((r) => (setB(r), setError(null)))
      .catch((e) => setError(e.message));
  }, [tagId, unit]);

  const [unitLong, unitShort] = UNIT_TXT[unit];
  const fmt = (v: number) => (unit === "hours" ? `${v} h` : String(v));

  let status: React.ReactNode = null;
  if (b && b.total > 0) {
    if (b.remaining <= 0) status = <span className="font-medium text-[var(--good-text)]">✓ Todo completado.</span>;
    else if (b.forecast)
      status = (
        <>
          Al ritmo actual ({b.ratePerWeek} {unitShort}/semana) terminaría el <strong>{b.forecast.label}</strong>
          {b.forecast.onTrack === true && <span className="font-medium text-[var(--good-text)]"> — a tiempo.</span>}
          {b.forecast.onTrack === false && <span className="font-medium text-[var(--bad-text)]"> — después de la fecha meta.</span>}
        </>
      );
    else status = <span className="text-[var(--bad-text)]">Sin avance en las últimas 2 semanas: no se puede estimar el final.</span>;
  }

  return (
    <ChartCard
      title="Burndown por etiqueta"
      description={
        <>
          Trabajo pendiente de las tareas con esa etiqueta. Si la línea real va por encima de la ideal, vamos atrasados.
          {!b?.ideal && b && " Pon una fecha meta a la etiqueta (Administración → Etiquetas) para ver la línea ideal."}
        </>
      }
      className="lg:col-span-2"
      table={
        b
          ? {
              columns: ["Fecha", `Pendiente (${unitShort})`, `Alcance (${unitShort})`, ...(b.ideal ? [`Ideal (${unitShort})`] : [])],
              rows: b.series
                .filter((p) => p.remaining !== null || p.ideal !== null)
                .map((p) => [p.label, p.remaining ?? "—", p.scope ?? "—", ...(b.ideal ? [p.ideal ?? "—"] : [])]),
            }
          : undefined
      }
      legend={
        b && (
          <Legend
            shape="line"
            items={[
              { name: "Pendiente", color: SERIES[1] },
              { name: "Alcance total", color: SERIES[0] },
              ...(b.ideal ? [{ name: "Ideal", color: "var(--ink-3)" }] : []),
            ]}
          />
        )
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2 print:hidden">
        <select
          value={tagId}
          onChange={(e) => setTagId(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
          aria-label="Etiqueta"
        >
          {!tags?.length && <option value="">Sin etiquetas</option>}
          {tags?.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
              {t.targetDate ? ` · meta ${t.targetDate.split("-").reverse().join("/")}` : ""}
            </option>
          ))}
        </select>
        <div className="flex rounded-md bg-slate-100 p-0.5 text-xs" role="radiogroup" aria-label="Unidad">
          {(["points", "tasks", "hours"] as const).map((u) => (
            <button
              key={u}
              role="radio"
              aria-checked={unit === u}
              onClick={() => setUnit(u)}
              className={`rounded px-2 py-0.5 ${unit === u ? "bg-white font-medium shadow-sm" : "text-slate-500"}`}
            >
              {u === "points" ? "Puntos" : u === "tasks" ? "Tareas" : "Horas"}
            </button>
          ))}
        </div>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {b && b.total === 0 && <p className="py-10 text-center text-sm text-slate-500">No hay tareas con esta etiqueta.</p>}
      {b && b.total > 0 && (
        <>
          <p className="mb-2 text-sm text-[var(--ink-2)]">
            <span className="mr-1 inline-flex items-center gap-1 font-medium text-[var(--ink-1)]">
              <span className="h-2 w-2 rounded-full" style={{ background: b.tag.color }} aria-hidden />
              {b.tag.name}:
            </span>
            <strong className="text-[var(--ink-1)]">{fmt(b.remaining)}</strong> {unit === "hours" ? "pendientes" : `${unitLong} pendientes`} de{" "}
            {fmt(b.total)} · {status}
          </p>
          <LineChart
            data={b.series.map((p) => ({ label: p.label, values: [p.remaining, p.scope, p.ideal] }))}
            series={[
              { name: "Pendiente", color: SERIES[1] },
              { name: "Alcance total", color: SERIES[0], dashed: false },
              { name: "Ideal", color: "var(--ink-3)", dashed: true },
            ]}
            format={fmt}
            marker={b.todayIndex >= 0 && b.todayIndex < b.series.length - 1 ? { index: b.todayIndex, label: "Hoy" } : null}
          />
          {b.unestimated > 0 && (
            <p className="mt-2 text-xs text-[var(--ink-3)]">
              {b.unestimated} {b.unestimated === 1 ? "tarea" : "tareas"} sin {unit === "hours" ? "horas estimadas (cuentan 0)" : "tamaño (cuentan 1 punto)"}.
            </p>
          )}
        </>
      )}
    </ChartCard>
  );
}

// ─── Carga vs. capacidad ────────────────────────────────────────────────────

type Cap = {
  id: string;
  name: string;
  color: string;
  role: string;
  avatarUpdatedAt: string | null;
  capacity: number;
  customCapacity: boolean;
  weekHours: number;
  totalHours: number;
  overdueHours: number;
  unestimated: number;
  load: number | null;
  backlogWeeks: number | null;
};

export function CapacityCard() {
  const [rows, setRows] = useState<Cap[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Cap[]>("/api/metrics/capacity").then(setRows).catch((e) => setError(e.message));
  }, []);
  // se muestran las personas con capacidad o con trabajo asignado
  const list = (rows ?? []).filter((r) => r.role === "MEMBER" || r.totalHours > 0 || r.unestimated > 0);
  const scale = Math.max(1.25, ...list.map((r) => r.load ?? 0));
  const tone = (l: number | null) =>
    l === null ? "var(--ink-3)" : l > 1 ? "var(--bad-text)" : l >= 0.85 ? "#d97706" : "var(--series-1)";
  const unest = list.reduce((a, r) => a + r.unestimated, 0);

  return (
    <ChartCard
      title="Carga vs. capacidad"
      description="Horas estimadas pendientes que vencen en los próximos 7 días frente a las horas disponibles por semana (se ajustan en Administración). Se descuenta el tiempo ya registrado."
      className="lg:col-span-2"
      table={{
        columns: ["Persona", "Capacidad h/sem", "Próx. 7 días", "Carga", "Pendiente total", "Semanas", "Sin estimar"],
        rows: list.map((r) => [
          r.name,
          r.capacity,
          fmtDuration(r.weekHours),
          r.load === null ? "—" : `${Math.round(r.load * 100)}%`,
          fmtDuration(r.totalHours),
          r.backlogWeeks ?? "—",
          r.unestimated,
        ]),
      }}
    >
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!rows ? (
        <p className="text-sm text-slate-500">Cargando…</p>
      ) : (
        <ul className="space-y-3">
          {list.map((r) => {
            const pct = r.load === null ? 0 : r.load;
            return (
              <li key={r.id} className="grid grid-cols-[120px_1fr_auto] items-center gap-3 text-sm sm:grid-cols-[160px_1fr_200px]">
                <span className="flex min-w-0 items-center gap-2">
                  <Avatar user={{ ...r, email: "", role: r.role as "MEMBER" }} size={22} />
                  <span className="truncate">{r.name.split(" ")[0]}</span>
                </span>
                <span className="relative h-3 rounded-full bg-slate-100" title={`${fmtDuration(r.weekHours)} de ${r.capacity} h`}>
                  <span
                    className="absolute inset-y-0 left-0 rounded-full"
                    style={{ width: `${Math.min(100, (pct / scale) * 100)}%`, background: tone(r.load) }}
                  />
                  {/* marca del 100 % de capacidad */}
                  <span className="absolute inset-y-[-3px] w-px bg-[var(--ink-2)]" style={{ left: `${(1 / scale) * 100}%` }} aria-hidden />
                </span>
                <span className="text-right text-xs tabular-nums text-[var(--ink-2)]">
                  <strong className="text-[var(--ink-1)]" style={{ color: r.load !== null && r.load > 1 ? "var(--bad-text)" : undefined }}>
                    {r.load === null ? "—" : `${Math.round(r.load * 100)}%`}
                  </strong>{" "}
                  · {fmtDuration(r.weekHours)}/{r.capacity} h
                  <span className="block">
                    {r.totalHours > 0 ? `${fmtDuration(r.totalHours)} pendientes ≈ ${r.backlogWeeks} sem.` : "sin pendientes estimados"}
                    {r.unestimated > 0 && ` · ${r.unestimated} sin estimar`}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {rows && (
        <p className="mt-3 text-xs text-[var(--ink-3)]">
          La línea vertical es el 100 % de la capacidad. Rojo = sobrecarga.
          {unest > 0 && ` Hay ${unest} subtareas/tareas sin horas estimadas: la carga real puede ser mayor.`}
        </p>
      )}
    </ChartCard>
  );
}
