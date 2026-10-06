"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "./client";
import type { RunningTimer } from "./types";

/** Estado global del cronómetro del usuario (uno a la vez), compartido por header y tareas. */
let state: RunningTimer = null;
let loaded = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

function set(t: RunningTimer) {
  state = t;
  loaded = true;
  emit();
}

export const timer = {
  refresh: () => api<RunningTimer>("/api/timer").then(set),
  start: (taskId: string, subtaskId: string | null = null) =>
    api<RunningTimer>("/api/timer", { method: "POST", body: JSON.stringify({ action: "start", taskId, subtaskId }) }).then(set),
  stop: () => api<RunningTimer>("/api/timer", { method: "POST", body: JSON.stringify({ action: "stop" }) }).then(set),
};

export function useTimer() {
  const t = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => state,
    () => null,
  );
  useEffect(() => {
    if (!loaded) timer.refresh().catch(() => {});
  }, []);
  return t;
}

/** Re-render cada segundo mientras haya un cronómetro activo. */
export function useTick(active: boolean) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setN((x) => x + 1), 1000);
    return () => clearInterval(id);
  }, [active]);
  return n;
}

export function fmtClock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${m}:${String(ss).padStart(2, "0")}`;
}

/** Horas → "1 h 30 min" / "45 min" */
export function fmtDuration(h: number | null | undefined) {
  if (!h) return "0 min";
  const mins = Math.round(h * 60);
  if (mins < 60) return `${mins} min`;
  const hh = Math.floor(mins / 60);
  const mm = mins % 60;
  return mm ? `${hh} h ${mm} min` : `${hh} h`;
}
