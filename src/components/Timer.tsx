"use client";

import Link from "next/link";
import { useState } from "react";
import { fmtClock, timer, useTick, useTimer } from "@/lib/timerStore";

/** Botón ▶/■ para una tarea o subtarea. */
export function TimerButton({
  taskId,
  subtaskId = null,
  onChanged,
  onError,
  compact,
}: {
  taskId: string;
  subtaskId?: string | null;
  onChanged?: () => void;
  onError?: (m: string) => void;
  compact?: boolean;
}) {
  const t = useTimer();
  const running = !!t && t.taskId === taskId && (t.subtaskId ?? null) === subtaskId;
  useTick(running);
  const [busy, setBusy] = useState(false);

  async function click() {
    setBusy(true);
    try {
      await (running ? timer.stop() : timer.start(taskId, subtaskId));
      onChanged?.();
    } catch (e) {
      onError?.((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={click}
      disabled={busy}
      title={running ? "Detener cronómetro" : "Iniciar cronómetro"}
      aria-label={running ? "Detener cronómetro" : "Iniciar cronómetro"}
      className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs tabular-nums transition disabled:opacity-50 ${
        running
          ? "border-emerald-300 bg-emerald-50 font-medium text-emerald-700 hover:bg-emerald-100"
          : "border-slate-200 text-slate-500 hover:border-indigo-300 hover:text-indigo-700"
      }`}
    >
      {running ? (
        <>
          <span className="h-2 w-2 rounded-sm bg-emerald-600" aria-hidden />
          {fmtClock(Date.now() - new Date(t!.startedAt).getTime())}
        </>
      ) : (
        <>
          <span aria-hidden>▶</span>
          {!compact && "Cronómetro"}
        </>
      )}
    </button>
  );
}

/** Indicador global en la cabecera mientras corre un cronómetro. */
export function RunningTimerPill({ href }: { href: string }) {
  const t = useTimer();
  useTick(!!t);
  if (!t) return null;
  return (
    <span className="flex min-w-0 items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 py-0.5 pl-2 pr-1 text-xs text-emerald-800">
      <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-600" aria-hidden />
      <Link href={href} className="hidden max-w-48 truncate hover:underline md:inline" title={t.subtaskTitle ?? t.taskTitle}>
        {t.subtaskTitle ?? t.taskTitle}
      </Link>
      <span className="font-medium tabular-nums">{fmtClock(Date.now() - new Date(t.startedAt).getTime())}</span>
      <button
        type="button"
        onClick={() => timer.stop().catch(() => {})}
        className="rounded-full px-1.5 py-0.5 font-medium hover:bg-emerald-100"
        aria-label="Detener cronómetro"
      >
        ■
      </button>
    </span>
  );
}
