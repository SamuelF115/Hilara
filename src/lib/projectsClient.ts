"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "./client";
import type { Project, Sprint } from "./types";

/** Lista de proyectos visibles (se recarga con `reload`). */
export function useProjects(opts: { archived?: boolean } = {}) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setProjects(await api<Project[]>(`/api/projects${opts.archived ? "?archived=1" : ""}`));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [opts.archived]);
  useEffect(() => {
    reload();
  }, [reload]);
  return { projects, error, reload };
}

export const activeSprint = (p: Project | null | undefined): Sprint | null => p?.sprints.find((s) => s.status === "ACTIVE") ?? null;

const parseDay = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const short = (s: string) => parseDay(s).toLocaleDateString("es-CO", { day: "numeric", month: "short" });

/** «10 oct – 24 oct» */
export const fmtRange = (a: string, b: string) => `${short(a)} – ${short(b)}`;

/** Días que faltan para la fecha (negativo = ya pasó). */
export function daysUntil(day: string) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((parseDay(day).getTime() - today.getTime()) / 86_400_000);
}

export function daysLeftLabel(end: string) {
  const d = daysUntil(end);
  if (d < 0) return `terminó hace ${-d} ${d === -1 ? "día" : "días"}`;
  if (d === 0) return "termina hoy";
  return `quedan ${d} ${d === 1 ? "día" : "días"}`;
}

/** Vista del tablero guardada en este navegador. */
const VIEW_KEY = "tt.board.view";
export type BoardView = { projectId: string; sprint: string };
export function loadView(): BoardView | null {
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? "null");
    return v && typeof v.projectId === "string" && typeof v.sprint === "string" ? v : null;
  } catch {
    return null;
  }
}
export function saveView(v: BoardView) {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(v));
  } catch {
    /* sin almacenamiento: no pasa nada */
  }
}
