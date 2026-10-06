"use client";

import { fmtDuration } from "@/lib/timerStore";
import { AiSummaryButton } from "./AiTools";
import { download, ExportButton } from "./ImportExport";
import { BurndownCard, CapacityCard } from "./Planning";
import { useEffect, useState } from "react";
import { PRIORITY_LABELS } from "@/lib/constants";
import { api, fmtHours, fmtPct } from "@/lib/client";
import type { Metrics } from "@/lib/metrics";
import type { User, Project } from "@/lib/types";
import { Avatar } from "./Avatar";
import { ChartCard, ColumnChart, HBarChart, Legend, SERIES, StatTile } from "./charts";

const PERIODS = [
  { value: "7", label: "7 días" },
  { value: "30", label: "30 días" },
  { value: "90", label: "90 días" },
  { value: "365", label: "12 meses" },
  { value: "all", label: "Todo" },
] as const;

const STAGE_SERIES = [
  { key: "TODO", name: "Esperando inicio", color: SERIES[0] },
  { key: "IN_PROGRESS", name: "En curso", color: SERIES[1] },
  { key: "REVIEW", name: "En revisión", color: SERIES[2] },
] as const;

const TONE_STYLE = {
  good: { dot: "bg-[#0ca30c]", label: "Bien" },
  warning: { dot: "bg-[#d03b3b]", label: "Atención" },
  neutral: { dot: "bg-slate-400", label: "Info" },
};

function deltaCount(cur: number, prev: number | null) {
  if (prev === null) return undefined;
  const d = cur - prev;
  if (d === 0) return { text: "Igual que el periodo anterior", good: null };
  return { text: `${d > 0 ? "▲" : "▼"} ${Math.abs(d)} vs periodo anterior (${prev})`, good: d > 0 };
}

function deltaHours(cur: number | null, prev: number | null) {
  if (cur === null || prev === null || prev === 0) return undefined;
  const pct = Math.round(((cur - prev) / prev) * 100);
  if (pct === 0) return { text: "Igual que el periodo anterior", good: null };
  // menos tiempo = mejor
  return { text: `${pct < 0 ? "▼" : "▲"} ${Math.abs(pct)}% vs periodo anterior (${fmtHours(prev)})`, good: pct < 0 };
}

export function MetricsDashboard({
  personal = false,
  me,
  report,
}: {
  personal?: boolean;
  me?: User;
  /** modo informe para imprimir / guardar como PDF */
  report?: { days: string; userId: string; projectId?: string };
} = {}) {
  const [days, setDays] = useState<string>(report?.days ?? "30");
  const [userId, setUserId] = useState(report?.userId ?? "");
  const [projectId, setProjectId] = useState(report?.projectId ?? "");
  const [projects, setProjects] = useState<Project[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [m, setM] = useState<Metrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!personal) {
      api<User[]>("/api/users").then(setUsers).catch(() => {});
      api<Project[]>("/api/projects").then(setProjects).catch(() => {});
    }
  }, []);

  useEffect(() => {
    let cancel = false;
    setLoading(true);
    const qs = new URLSearchParams({
      days,
      ...(userId ? { userId } : {}),
      ...(projectId && !personal ? { projectId } : {}),
      ...(personal ? { personal: "1" } : {}),
    });
    api<Metrics>(`/api/metrics?${qs}`)
      .then((data) => !cancel && (setM(data), setError(null)))
      .catch((e) => !cancel && setError((e as Error).message))
      .finally(() => !cancel && setLoading(false));
    return () => {
      cancel = true;
    };
  }, [days, userId, projectId, personal]);

  // informe: abrir el diálogo de impresión cuando todo esté dibujado
  useEffect(() => {
    if (!report || !m) return;
    const t = setTimeout(() => window.print(), 1200);
    return () => clearTimeout(t);
  }, [report, m]);

  const qsExport = new URLSearchParams({ days, ...(userId ? { userId } : {}), ...(projectId && !personal ? { projectId } : {}) }).toString();
  const projectName = projects.find((p) => p.id === projectId)?.name;
  const periodTxt = PERIODS.find((p) => p.value === days)?.label.toLowerCase();
  const granularityTxt = m ? { day: "día", week: "semana", month: "mes" }[m.range.granularity] : "";

  return (
    <main className={`mx-auto w-full flex-1 px-4 py-6 ${report ? "max-w-[1000px] print:p-0" : "max-w-[1400px]"}`}>
      <div className="mb-4">
        {report && (
          <p className="mb-1 text-xs text-slate-500">
            Team Tasks · Informe generado el {new Date().toLocaleString("es-CO", { dateStyle: "long", timeStyle: "short" })}
          </p>
        )}
        <h1 className="text-xl font-semibold">
          {personal ? "Mi rendimiento" : report ? "Informe de métricas del equipo" : "Métricas del equipo"}
          {report && (
            <span className="font-normal text-slate-500">
              {" "}
              · {periodTxt}
              {projectName ? ` · ${projectName}` : ""}
              {userId && users.length ? ` · ${users.find((u) => u.id === userId)?.name ?? ""}` : ""}
            </span>
          )}
        </h1>
        <p className="text-sm text-slate-500">
          {personal
            ? `${me ? me.name.split(" ")[0] + ", e" : "E"}stas son tus cifras: solo tú y los líderes las ven.`
            : "Rendimiento, tiempos de entrega y cumplimiento de plazos."}
        </p>
      </div>

      {report && (
        <div className="mb-4 flex items-center gap-3 rounded-lg bg-indigo-50 px-3 py-2 text-sm text-indigo-900 print:hidden">
          Se abrirá el diálogo de impresión: elige «Guardar como PDF» como destino.
          <button onClick={() => window.print()} className="ml-auto rounded-md bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-700">
            Imprimir / PDF
          </button>
        </div>
      )}
      {/* Filtros: una fila, arriba de todo lo que afectan */}
      <div className={`mb-5 flex flex-wrap items-center gap-3 ${report ? "hidden" : ""}`}>
        <div className="flex max-w-full overflow-x-auto whitespace-nowrap rounded-md bg-slate-200/70 p-0.5 text-sm" role="radiogroup" aria-label="Periodo">
          {PERIODS.map((p) => (
            <button
              key={p.value}
              role="radio"
              aria-checked={days === p.value}
              onClick={() => setDays(p.value)}
              className={`rounded px-3 py-1 ${days === p.value ? "bg-white font-medium shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        {!personal && projects.length > 1 && (
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
            aria-label="Proyecto"
          >
            <option value="">Todos los proyectos</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
        {!personal && (
        <select
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
          aria-label="Persona"
        >
          <option value="">Todo el equipo</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        )}
        {loading && m && <span className="text-xs text-slate-400">Actualizando…</span>}
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <ExportButton label="Excel" run={() => download(`/api/export/metrics?${qsExport}`)} />
          <a
            href={`/${personal ? "mi-rendimiento" : "metricas"}/informe?${qsExport}`}
            target="_blank"
            rel="noopener"
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
          >
            PDF
          </a>
          {!personal && <AiSummaryButton days={Number(days) || 365} projectId={projectId || undefined} />}
        </span>
      </div>

      {error && <p className="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {!m ? (
        <p className="text-sm text-slate-500">Cargando métricas…</p>
      ) : (
        <div className={`space-y-5 transition-opacity ${loading ? "opacity-60" : ""}`}>
          {/* KPIs */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatTile
              label="Tareas completadas"
              value={String(m.kpis.completed)}
              delta={deltaCount(m.kpis.completed, m.kpis.completedPrev)}
              hint={
                m.kpis.points
                  ? `${m.kpis.points} puntos (${m.kpis.sizedCount} con tamaño)`
                  : m.kpis.completedPrev === null
                    ? `${m.kpis.created} creadas en el periodo`
                    : undefined
              }
            />
            <StatTile
              label="Tiempo de ciclo (mediana)"
              value={fmtHours(m.kpis.medianCycleHours)}
              delta={deltaHours(m.kpis.medianCycleHours, m.kpis.medianCyclePrevHours)}
              hint={m.kpis.medianCyclePrevHours === null ? "Desde que se empieza hasta que se termina" : undefined}
            />
            <StatTile
              label="Entregadas a tiempo"
              value={fmtPct(m.kpis.onTimeRate)}
              hint={
                m.kpis.withDueCount
                  ? `${m.kpis.onTimeCount} de ${m.kpis.withDueCount} con fecha límite`
                  : "Ninguna completada tenía fecha límite"
              }
            />
            <StatTile
              label="Tasa de rechazo"
              value={fmtPct(m.kpis.rejectionRate)}
              hint={
                m.kpis.approved + m.kpis.rejected
                  ? `${m.kpis.rejected} rechazos en ${m.kpis.approved + m.kpis.rejected} revisiones`
                  : "Sin revisiones en el periodo"
              }
            />
            <StatTile
              label="Horas registradas"
              value={m.kpis.loggedHours ? fmtDuration(m.kpis.loggedHours) : "—"}
              hint={
                m.kpis.estimateDone
                  ? `Terminadas: ${fmtDuration(m.kpis.loggedDone)} reales / ${fmtDuration(m.kpis.estimateDone)} estimadas`
                  : "Con el cronómetro de cada tarea"
              }
            />
            <StatTile
              label="Abiertas ahora"
              value={String(m.kpis.open)}
              hint={[
                m.kpis.overdueOpen ? `${m.kpis.overdueOpen} vencidas` : "Ninguna vencida",
                m.kpis.inReview ? `${m.kpis.inReview} por revisar` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          </div>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] [&>*]:min-w-0">
            {/* Descripciones automáticas */}
            <section className="rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-semibold">Resumen</h2>
              <p className="mb-3 text-xs text-slate-500">Lo más importante de {periodTxt === "todo" ? "todo el historial" : `los últimos ${periodTxt}`}.</p>
              <ul className="space-y-2.5">
                {m.insights.map((i, k) => (
                  <li key={k} className="flex gap-2.5 text-sm leading-snug">
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${TONE_STYLE[i.tone].dot}`} aria-hidden />
                    <span>
                      <span className="sr-only">{TONE_STYLE[i.tone].label}: </span>
                      {i.text}
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <ChartCard
              title="Creadas vs completadas"
              description={`Tareas nuevas y terminadas por ${granularityTxt}. Si las completadas quedan por debajo de las creadas, el trabajo pendiente está creciendo.`}
              legend={
                <Legend
                  items={[
                    { name: "Creadas", color: SERIES[0] },
                    { name: "Completadas", color: SERIES[1] },
                  ]}
                />
              }
              table={{
                columns: ["Periodo", "Creadas", "Completadas"],
                rows: m.series.map((s) => [s.label, s.created, s.completed]),
              }}
            >
              <ColumnChart
                data={m.series.map((s) => ({ label: s.label, values: [s.created, s.completed] }))}
                series={[
                  { name: "Creadas", color: SERIES[0] },
                  { name: "Completadas", color: SERIES[1] },
                ]}
              />
            </ChartCard>
          </div>

          {/* Rendimiento por persona */}
          {!personal && (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <header className="px-4 pt-4">
              <h2 className="text-sm font-semibold">Rendimiento por persona</h2>
              <p className="text-xs text-slate-500">
                Completadas en el periodo, puntualidad y tiempo típico de cada persona. Las abiertas y vencidas son de hoy.
              </p>
            </header>
            <div className="overflow-x-auto">
              <table className="mt-3 w-full min-w-[900px] text-sm">
                <thead className="bg-slate-50 text-left text-xs text-slate-500">
                  <tr>
                    <th className="px-4 py-2 font-medium">Persona</th>
                    <th className="w-[30%] px-2 py-2 font-medium">Completadas</th>
                    <th className="px-2 py-2 text-right font-medium" title="Puntos de tamaño; en tareas compartidas se reparten entre los responsables">Puntos</th>
                    <th className="px-2 py-2 text-right font-medium">A tiempo</th>
                    <th className="px-2 py-2 text-right font-medium" title="Rechazos / revisiones del líder">Rechazos</th>
                    <th className="px-2 py-2 text-right font-medium">Tiempo de ciclo</th>
                    <th className="px-2 py-2 text-right font-medium" title="Horas registradas con el cronómetro en el periodo">Horas</th>
                    <th className="px-2 py-2 text-right font-medium">Abiertas</th>
                    <th className="px-4 py-2 text-right font-medium">Vencidas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {(() => {
                    const maxDone = Math.max(1, ...m.people.map((p) => p.completed));
                    return m.people.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-2.5">
                          <span className="flex items-center gap-2">
                            <Avatar user={{ ...p, email: "", role: "MEMBER" }} size={24} />
                            {p.name}
                          </span>
                        </td>
                        <td className="px-2 py-2.5">
                          <span className="flex items-center gap-2">
                            <span className="h-2.5 flex-1 overflow-hidden rounded-r bg-transparent">
                              <span
                                className="block h-full rounded-r"
                                style={{ width: `${(p.completed / maxDone) * 100}%`, background: SERIES[0] }}
                              />
                            </span>
                            <span className="w-7 text-right">{p.completed}</span>
                          </span>
                        </td>
                        <td className="px-2 py-2.5 text-right">{p.points || "—"}</td>
                        <td className="px-2 py-2.5 text-right">
                          {fmtPct(p.onTimeRate)}
                          {p.withDue > 0 && <span className="ml-1 text-xs text-slate-400">({p.withDue})</span>}
                        </td>
                        <td
                          className={`px-2 py-2.5 text-right ${p.rejectionRate !== null && p.rejectionRate >= 0.3 ? "font-medium text-[var(--bad-text)]" : ""}`}
                        >
                          {p.approved + p.rejected ? `${fmtPct(p.rejectionRate)}` : "—"}
                          {p.approved + p.rejected > 0 && (
                            <span className="ml-1 text-xs font-normal text-slate-400">
                              ({p.rejected}/{p.approved + p.rejected})
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-right">{fmtHours(p.medianCycleHours)}</td>
                        <td className="px-2 py-2.5 text-right">{p.loggedHours ? fmtDuration(p.loggedHours) : "—"}</td>
                        <td className="px-2 py-2.5 text-right">
                          {p.open}
                          {p.inProgress > 0 && <span className="ml-1 text-xs text-slate-400">({p.inProgress} en curso)</span>}
                        </td>
                        <td className={`px-4 py-2.5 text-right ${p.overdue ? "font-medium text-[var(--bad-text)]" : ""}`}>
                          {p.overdue}
                        </td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </div>
          </section>
          )}

          <div className="grid gap-5 lg:grid-cols-2 [&>*]:min-w-0">
            <ChartCard
              title="¿Dónde se va el tiempo?"
              description="Promedio de tiempo que las tareas completadas pasaron en cada etapa. Una barra larga en «En revisión» indica que el cuello de botella está en revisar."
              legend={<Legend items={STAGE_SERIES.map((s) => ({ name: s.name, color: s.color }))} />}
              table={{
                columns: ["", ...STAGE_SERIES.map((s) => s.name), "Total"],
                rows: [
                  ...(userId || personal ? [] : [{ name: "Equipo", stages: m.teamStages }]),
                  ...m.people.filter((p) => p.completed > 0),
                ].map((p) => [
                  p.name,
                  ...STAGE_SERIES.map((s) => fmtHours(p.stages[s.key])),
                  fmtHours(STAGE_SERIES.reduce((a, s) => a + (p.stages[s.key] ?? 0), 0)),
                ]),
              }}
            >
              {m.kpis.completed === 0 ? (
                <Empty />
              ) : (
                <HBarChart
                  rows={[
                    ...(userId || personal ? [] : [{ name: "Equipo (promedio)", stages: m.teamStages }]),
                    ...m.people.filter((p) => p.completed > 0),
                  ].map((p) => ({ label: p.name, values: STAGE_SERIES.map((s) => p.stages[s.key] ?? 0) }))}
                  series={STAGE_SERIES.map((s) => ({ name: s.name, color: s.color }))}
                  format={fmtHours}
                />
              )}
            </ChartCard>

            <ChartCard
              title="¿Cuánto tardan las tareas?"
              description="Cuántas tareas completadas cayeron en cada rango de tiempo de ciclo (desde que se empiezan hasta que se terminan)."
              table={{ columns: ["Tiempo de ciclo", "Tareas"], rows: m.cycleBuckets.map((b) => [b.label, b.count]) }}
            >
              {m.kpis.completed === 0 ? (
                <Empty />
              ) : (
                <ColumnChart
                  height={200}
                  data={m.cycleBuckets.map((b) => ({ label: b.label, values: [b.count] }))}
                  series={[{ name: "Tareas", color: SERIES[0] }]}
                />
              )}
            </ChartCard>

            <ChartCard
              title="Tiempo de ciclo por prioridad"
              description="Mediana por prioridad. Lo esperable es que lo urgente se resuelva más rápido."
              table={{
                columns: ["Prioridad", "Completadas", "Mediana"],
                rows: m.byPriority.map((p) => [PRIORITY_LABELS[p.priority], p.completed, fmtHours(p.medianCycleHours)]),
              }}
              className="lg:col-span-2"
            >
              {m.kpis.completed === 0 ? (
                <Empty />
              ) : (
                <HBarChart
                  rows={[...m.byPriority]
                    .reverse()
                    .map((p) => ({ label: PRIORITY_LABELS[p.priority], values: [p.medianCycleHours ?? 0] }))}
                  series={[{ name: "Mediana", color: SERIES[0] }]}
                  format={fmtHours}
                  totalLabel={(r) => {
                    const p = m.byPriority.find((x) => PRIORITY_LABELS[x.priority] === r.label)!;
                    return p.completed ? `${fmtHours(p.medianCycleHours)} · ${p.completed}` : "sin datos";
                  }}
                />
              )}
            </ChartCard>
          </div>

          {!personal && (
            <div className="grid gap-5 lg:grid-cols-2 [&>*]:min-w-0">
              <BurndownCard key={`b-${projectId}`} projectId={projectId || undefined} />
              {!userId && <CapacityCard key={`c-${projectId}`} projectId={projectId || undefined} />}
            </div>
          )}

          <p className="text-xs text-slate-400">
            Cómo se calcula: <strong>tiempo de ciclo</strong> = desde que la tarea pasa a «En curso» hasta que se marca «Hecho»;
            <strong> a tiempo</strong> = completada en o antes de su fecha límite. Las tareas se atribuyen a sus responsables actuales; en tareas compartidas cuentan para cada persona y los puntos se reparten.
          </p>
        </div>
      )}
    </main>
  );
}

function Empty() {
  return <p className="py-10 text-center text-sm text-slate-400">Sin tareas completadas en este periodo.</p>;
}
