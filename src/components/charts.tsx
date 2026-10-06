"use client";

/**
 * Gráficos SVG ligeros (sin dependencias).
 * Reglas: marcas finas (≤24px, punta redondeada 4px), separación de 2px, rejilla hairline,
 * leyenda con ≥2 series, tooltip en hover/foco y vista de tabla en cada gráfico.
 */

import { useEffect, useRef, useState } from "react";

// Paleta categórica validada (orden fijo, nunca ciclar) — ver globals.css
export const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)"] as const;

// ─── Utilidades ──────────────────────────────────────────────────────────────

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Ticks "redondos" para el eje Y. */
function niceTicks(max: number, count = 4, integer = false) {
  if (max <= 0) return [0, 1];
  const raw = integer ? Math.max(1, max / count) : max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw && (!integer || Number.isInteger(s))) ?? raw;
  const top = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = 0; v <= top + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

/** Rectángulo con punta redondeada (4px) y base recta. */
function barPath(x: number, y: number, w: number, h: number, dir: "up" | "right") {
  const r = Math.min(4, dir === "up" ? h : w, (dir === "up" ? w : h) / 2);
  if (h <= 0 || w <= 0) return "";
  if (dir === "up")
    return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
  return `M${x},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h - r} Q${x + w},${y + h} ${x + w - r},${y + h} H${x} Z`;
}

type Tip = { x: number; y: number; title: string; rows: { color: string; name: string; value: string }[] } | null;

function Tooltip({ tip }: { tip: Tip }) {
  if (!tip) return null;
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-10 min-w-36 -translate-x-1/2 -translate-y-full rounded-lg border border-[var(--viz-border)] bg-white px-3 py-2 text-xs shadow-lg"
      style={{ left: tip.x, top: tip.y - 8 }}
    >
      <p className="mb-1 text-[var(--ink-2)]">{tip.title}</p>
      {tip.rows.map((r) => (
        <p key={r.name} className="flex items-center gap-2">
          <span className="inline-block h-0.5 w-3 rounded" style={{ background: r.color }} />
          <span className="font-semibold text-[var(--ink-1)] tabular-nums">{r.value}</span>
          <span className="text-[var(--ink-2)]">{r.name}</span>
        </p>
      ))}
    </div>
  );
}

export function Legend({ items, shape = "rect" }: { items: { name: string; color: string }[]; shape?: "rect" | "line" }) {
  if (items.length < 2) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--ink-2)]">
      {items.map((i) => (
        <li key={i.name} className="flex items-center gap-1.5">
          <span
            className={shape === "rect" ? "inline-block h-2.5 w-2.5 rounded-sm" : "inline-block h-0.5 w-3 rounded"}
            style={{ background: i.color }}
          />
          {i.name}
        </li>
      ))}
    </ul>
  );
}

// ─── Contenedor con vista de tabla ───────────────────────────────────────────

export type TableView = { columns: string[]; rows: (string | number)[][] };

export function ChartCard({
  title,
  description,
  table,
  legend,
  children,
  className = "",
}: {
  title: string;
  description?: React.ReactNode;
  table?: TableView;
  legend?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <figure className={`flex min-w-0 break-inside-avoid flex-col rounded-xl border border-slate-200 bg-white p-4 ${className}`}>
      <figcaption className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--ink-1)]">{title}</h2>
          {description && <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-2)]">{description}</p>}
        </div>
        {table && (
          <button
            onClick={() => setAsTable((v) => !v)}
            className="shrink-0 rounded-md px-2 py-1 text-xs text-[var(--ink-2)] hover:bg-slate-100 print:hidden"
            aria-pressed={asTable}
          >
            {asTable ? "Ver gráfico" : "Ver tabla"}
          </button>
        )}
      </figcaption>
      {legend && !asTable && <div className="mb-2">{legend}</div>}
      {asTable && table ? (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-left text-[var(--ink-2)]">
                {table.columns.map((c, i) => (
                  <th key={c} className={`py-1.5 pr-3 font-medium ${i > 0 ? "text-right" : ""}`}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {table.rows.map((r, i) => (
                <tr key={i} className="border-b border-slate-100 last:border-0">
                  {r.map((c, j) => (
                    <td key={j} className={`py-1.5 pr-3 ${j > 0 ? "text-right" : ""}`}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        children
      )}
    </figure>
  );
}

// ─── Columnas (agrupadas) ────────────────────────────────────────────────────

export function ColumnChart({
  data,
  series,
  height = 220,
  format = (v) => String(v),
}: {
  data: { label: string; values: number[] }[];
  series: { name: string; color: string }[];
  height?: number;
  format?: (v: number) => string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip>(null);
  const [hover, setHover] = useState<number | null>(null);

  const pad = { top: 8, right: 4, bottom: 24, left: 32 };
  const plotW = Math.max(0, width - pad.left - pad.right);
  const plotH = height - pad.top - pad.bottom;
  const max = Math.max(0, ...data.flatMap((d) => d.values));
  const ticks = niceTicks(max, 4, data.every((d) => d.values.every(Number.isInteger)));
  const top = ticks[ticks.length - 1] || 1;
  const band = data.length ? plotW / data.length : 0;
  const gap = 2;
  const barW = Math.max(2, Math.min(24, (band * 0.7 - gap * (series.length - 1)) / series.length));
  const groupW = barW * series.length + gap * (series.length - 1);
  const y = (v: number) => pad.top + plotH - (v / top) * plotH;
  // mostrar como máximo ~10 etiquetas en X
  const every = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 56))));

  function show(i: number, cx: number) {
    setHover(i);
    const d = data[i];
    setTip({
      x: cx,
      y: y(Math.max(...d.values)),
      title: d.label,
      rows: series.map((s, k) => ({ color: s.color, name: s.name, value: format(d.values[k]) })),
    });
  }

  return (
    <div ref={ref} className="relative w-full" style={{ height }} onMouseLeave={() => (setTip(null), setHover(null))}>
      {width > 0 && (
        <svg width={width} height={height} className="absolute inset-0" role="img" aria-label={series.map((s) => s.name).join(" y ")}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke="var(--viz-grid)" strokeWidth={1} />
              <text x={pad.left - 6} y={y(t)} dy="0.32em" textAnchor="end" className="fill-[var(--ink-3)] text-[10px] tabular-nums">
                {format(t)}
              </text>
            </g>
          ))}
          <line
            x1={pad.left}
            x2={width - pad.right}
            y1={pad.top + plotH}
            y2={pad.top + plotH}
            stroke="var(--viz-axis)"
            strokeWidth={1}
          />
          {data.map((d, i) => {
            const gx = pad.left + band * i + (band - groupW) / 2;
            const cx = pad.left + band * i + band / 2;
            return (
              <g key={i}>
                {hover === i && (
                  <rect x={pad.left + band * i} y={pad.top} width={band} height={plotH} fill="var(--viz-hover)" />
                )}
                {d.values.map((v, k) => {
                  const h = (v / top) * plotH;
                  return <path key={k} d={barPath(gx + k * (barW + gap), y(v), barW, h, "up")} fill={series[k].color} />;
                })}
                {i % every === 0 && (
                  <text x={cx} y={height - 6} textAnchor="middle" className="fill-[var(--ink-3)] text-[10px]">
                    {d.label}
                  </text>
                )}
                {/* zona de hover = toda la banda */}
                <rect
                  x={pad.left + band * i}
                  y={pad.top}
                  width={band}
                  height={plotH}
                  fill="transparent"
                  tabIndex={0}
                  aria-label={`${d.label}: ${series.map((s, k) => `${s.name} ${format(d.values[k])}`).join(", ")}`}
                  onMouseMove={() => show(i, cx)}
                  onFocus={() => show(i, cx)}
                  onBlur={() => (setTip(null), setHover(null))}
                  className="outline-none"
                />
              </g>
            );
          })}
        </svg>
      )}
      <Tooltip tip={tip} />
    </div>
  );
}

// ─── Líneas (con línea ideal punteada opcional) ──────────────────────────────

export function LineChart({
  data,
  series,
  height = 240,
  format = (v) => String(v),
  marker,
}: {
  data: { label: string; values: (number | null)[] }[];
  series: { name: string; color: string; dashed?: boolean }[];
  height?: number;
  format?: (v: number) => string;
  /** línea vertical de referencia (p. ej. «Hoy») en ese índice */
  marker?: { index: number; label: string } | null;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip>(null);
  const [hover, setHover] = useState<number | null>(null);

  const pad = { top: 12, right: 12, bottom: 24, left: 36 };
  const plotW = Math.max(0, width - pad.left - pad.right);
  const plotH = height - pad.top - pad.bottom;
  const max = Math.max(0, ...data.flatMap((d) => d.values.filter((v): v is number => v !== null)));
  const ticks = niceTicks(max, 4, data.every((d) => d.values.every((v) => v === null || Number.isInteger(v))));
  const top = ticks[ticks.length - 1] || 1;
  const step = data.length > 1 ? plotW / (data.length - 1) : 0;
  const x = (i: number) => pad.left + (data.length > 1 ? step * i : plotW / 2);
  const y = (v: number) => pad.top + plotH - (v / top) * plotH;
  const every = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 64))));

  const pathOf = (k: number) => {
    let d = "";
    let pen = false;
    data.forEach((p, i) => {
      const v = p.values[k];
      if (v === null || v === undefined) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
      pen = true;
    });
    return d;
  };

  function show(i: number) {
    setHover(i);
    const vals = data[i].values.filter((v): v is number => v !== null);
    setTip({
      x: x(i),
      y: y(vals.length ? Math.max(...vals) : 0),
      title: data[i].label,
      rows: series
        .map((s, k) => ({ color: s.color, name: s.name, v: data[i].values[k] }))
        .filter((r) => r.v !== null && r.v !== undefined)
        .map((r) => ({ color: r.color, name: r.name, value: format(r.v as number) })),
    });
  }

  function onMove(e: React.MouseEvent<SVGRectElement>) {
    const box = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const i = Math.round((e.clientX - box.left) / (step || 1));
    show(Math.max(0, Math.min(data.length - 1, i)));
  }

  return (
    <div ref={ref} className="relative w-full" style={{ height }} onMouseLeave={() => (setTip(null), setHover(null))}>
      {width > 0 && data.length > 0 && (
        <svg width={width} height={height} className="absolute inset-0" role="img" aria-label={series.map((s) => s.name).join(" y ")}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke="var(--viz-grid)" strokeWidth={1} />
              <text x={pad.left - 6} y={y(t)} dy="0.32em" textAnchor="end" className="fill-[var(--ink-3)] text-[10px] tabular-nums">
                {format(t)}
              </text>
            </g>
          ))}
          <line x1={pad.left} x2={width - pad.right} y1={pad.top + plotH} y2={pad.top + plotH} stroke="var(--viz-axis)" strokeWidth={1} />
          {data.map((d, i) =>
            i % every === 0 ? (
              <text key={i} x={x(i)} y={height - 6} textAnchor="middle" className="fill-[var(--ink-3)] text-[10px]">
                {d.label}
              </text>
            ) : null,
          )}
          {marker && marker.index >= 0 && marker.index < data.length && (
            <g>
              <line x1={x(marker.index)} x2={x(marker.index)} y1={pad.top} y2={pad.top + plotH} stroke="var(--viz-axis)" strokeDasharray="2 3" />
              <text x={x(marker.index) + 4} y={pad.top + 8} className="fill-[var(--ink-3)] text-[10px]">
                {marker.label}
              </text>
            </g>
          )}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + plotH} stroke="var(--viz-axis)" strokeWidth={1} />}
          {series.map((s, k) => (
            <path
              key={s.name}
              d={pathOf(k)}
              fill="none"
              stroke={s.color}
              strokeWidth={s.dashed ? 1.5 : 2}
              strokeDasharray={s.dashed ? "5 4" : undefined}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          {hover !== null &&
            series.map((s, k) => {
              const v = data[hover].values[k];
              return v === null || v === undefined ? null : (
                <circle key={s.name} cx={x(hover)} cy={y(v)} r={3.5} fill={s.color} stroke="var(--surface, #fff)" strokeWidth={1.5} />
              );
            })}
          <rect
            x={pad.left}
            y={pad.top}
            width={plotW}
            height={plotH}
            fill="transparent"
            tabIndex={0}
            aria-label="Detalle por fecha (usa las flechas)"
            onMouseMove={onMove}
            onFocus={() => show(hover ?? data.length - 1)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") show(Math.min(data.length - 1, (hover ?? -1) + 1));
              if (e.key === "ArrowLeft") show(Math.max(0, (hover ?? 1) - 1));
            }}
            onBlur={() => (setTip(null), setHover(null))}
            className="outline-none"
          />
        </svg>
      )}
      <Tooltip tip={tip} />
    </div>
  );
}

// ─── Barras horizontales (simples o apiladas) ────────────────────────────────

export function HBarChart({
  rows,
  series,
  format = (v) => String(v),
  totalLabel,
  rowHeight = 30,
}: {
  rows: { label: string; values: number[]; lead?: React.ReactNode }[];
  series: { name: string; color: string }[];
  format?: (v: number) => string;
  /** texto al final de la barra (por defecto, el total formateado) */
  totalLabel?: (row: { label: string; values: number[] }) => string;
  rowHeight?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip>(null);
  const [hover, setHover] = useState<string | null>(null);
  const labelW = Math.min(140, Math.max(80, width * 0.28));
  const valueW = 76;
  const plotW = Math.max(0, width - labelW - valueW);
  const max = Math.max(0, ...rows.map((r) => r.values.reduce((a, b) => a + b, 0)));
  const barH = Math.min(16, rowHeight - 12);
  const height = rows.length * rowHeight;

  return (
    <div ref={ref} className="relative w-full" style={{ height }} onMouseLeave={() => (setTip(null), setHover(null))}>
      {width > 0 && (
        <svg width={width} height={height} className="absolute inset-0">
          {rows.map((r, i) => {
            const total = r.values.reduce((a, b) => a + b, 0);
            const y0 = i * rowHeight + (rowHeight - barH) / 2;
            let x = labelW;
            const segs = r.values.map((v, k) => {
              const w = max ? (v / max) * plotW : 0;
              const seg = { k, x, w, v };
              x += w;
              return seg;
            });
            const visible = segs.filter((s) => s.w > 0);
            const last = visible[visible.length - 1];
            return (
              <g key={r.label}>
                <text x={0} y={y0 + barH / 2} dy="0.32em" className="fill-[var(--ink-1)] text-[12px]">
                  {r.label.length > 18 ? r.label.slice(0, 17) + "…" : r.label}
                </text>
                {visible.map((s) => {
                  const id = `${r.label}-${s.k}`;
                  // separación de 2px entre segmentos (color de superficie)
                  const w = s === last ? s.w : Math.max(0, s.w - 2);
                  const show = () => {
                    setHover(id);
                    setTip({
                      x: s.x + s.w / 2,
                      y: y0,
                      title: r.label,
                      rows:
                        series.length > 1
                          ? series.map((ser, k) => ({ color: ser.color, name: ser.name, value: format(r.values[k]) }))
                          : [{ color: series[0].color, name: series[0].name, value: format(s.v) }],
                    });
                  };
                  return (
                    <path
                      key={s.k}
                      d={s === last ? barPath(s.x, y0, w, barH, "right") : `M${s.x},${y0} h${w} v${barH} h${-w} Z`}
                      fill={series[s.k].color}
                      opacity={hover && hover !== id ? 0.75 : 1}
                      tabIndex={0}
                      className="outline-none"
                      aria-label={`${r.label}, ${series[s.k].name}: ${format(s.v)}`}
                      onMouseMove={show}
                      onFocus={show}
                      onBlur={() => (setTip(null), setHover(null))}
                    />
                  );
                })}
                <text
                  x={labelW + (max ? (total / max) * plotW : 0) + 6}
                  y={y0 + barH / 2}
                  dy="0.32em"
                  className="fill-[var(--ink-2)] text-[11px] tabular-nums"
                >
                  {totalLabel ? totalLabel(r) : format(total)}
                </text>
              </g>
            );
          })}
        </svg>
      )}
      <Tooltip tip={tip} />
    </div>
  );
}

// ─── Stat tile ───────────────────────────────────────────────────────────────

export function StatTile({
  label,
  value,
  delta,
  hint,
}: {
  label: string;
  value: string;
  /** texto del cambio + si es una mejora */
  delta?: { text: string; good: boolean | null };
  hint?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <p className="text-xs text-[var(--ink-2)]">{label}</p>
      <p className="mt-0.5 text-2xl font-semibold text-[var(--ink-1)]">{value}</p>
      {delta && (
        <p
          className={`mt-0.5 text-xs ${
            delta.good === null ? "text-[var(--ink-2)]" : delta.good ? "text-[var(--good-text)]" : "text-[var(--bad-text)]"
          }`}
        >
          {delta.text}
        </p>
      )}
      {hint && <p className="mt-0.5 text-xs text-[var(--ink-3)]">{hint}</p>}
    </div>
  );
}
