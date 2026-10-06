"use client";

import { useEffect } from "react";

const EVENT = "tt:open-task";

/** Ruta donde se abren las tareas según el rol. */
export const taskHome = (role: string) => (role === "ADMIN" || role === "LEADER" ? "/" : "/mis-tareas");

/**
 * Abre una tarea: si ya estamos en la página correcta, avisa al tablero/lista;
 * si no, navega con ?task=<id>.
 */
export function openTask(id: string, role: string, push: (url: string) => void) {
  const home = taskHome(role);
  if (window.location.pathname === home) window.dispatchEvent(new CustomEvent(EVENT, { detail: id }));
  else push(`${home}?task=${encodeURIComponent(id)}`);
}

/** En Board / MyTasks: abre la tarea indicada en la URL o por la campana. */
export function useOpenTaskRequests(open: (id: string) => void) {
  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get("task");
    if (id) {
      open(id);
      url.searchParams.delete("task");
      window.history.replaceState(null, "", url.pathname + url.search);
    }
    const onEvent = (e: Event) => open((e as CustomEvent<string>).detail);
    window.addEventListener(EVENT, onEvent);
    return () => window.removeEventListener(EVENT, onEvent);
  }, [open]);
}

/** ¿El usuario está escribiendo en un campo? (para no disparar atajos) */
export function isTyping(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
}
