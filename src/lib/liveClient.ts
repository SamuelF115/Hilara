"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Conexión en vivo (una por pestaña, compartida por todos los componentes).
 * Si se corta, el navegador se reconecta solo; mientras tanto los componentes
 * siguen refrescando cada cierto tiempo como respaldo.
 */
type Kind = "tasks" | "projects" | "notifications" | "ready";
type Handler = (data: Record<string, unknown>) => void;

const handlers = new Map<Kind, Set<Handler>>();
let source: EventSource | null = null;
let users = 0;
let retry: ReturnType<typeof setTimeout> | null = null;
let connected = false;
let everConnected = false;
const statusListeners = new Set<(c: boolean) => void>();
const setConnected = (c: boolean) => {
  connected = c;
  statusListeners.forEach((l) => l(c));
};

function open() {
  if (source || typeof window === "undefined") return;
  const es = new EventSource("/api/events");
  source = es;
  const dispatch = (kind: Kind) => (e: MessageEvent) => {
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(e.data || "{}");
    } catch {
      /* vacío */
    }
    handlers.get(kind)?.forEach((h) => h(data));
  };
  (["tasks", "projects", "notifications"] as Kind[]).forEach((k) => es.addEventListener(k, dispatch(k) as EventListener));
  es.addEventListener("ready", () => {
    // al (re)conectar, todos refrescan por si se perdieron cambios
    if (everConnected && !connected) handlers.get("ready")?.forEach((h) => h({}));
    everConnected = true;
    setConnected(true);
  });
  es.onerror = () => {
    setConnected(false);
    // cerrado del todo (p. ej. sesión vencida o servidor reiniciado): reintentar más tarde
    if (es.readyState === EventSource.CLOSED) {
      source = null;
      if (!retry && users > 0)
        retry = setTimeout(() => {
          retry = null;
          if (users > 0) open();
        }, 15_000);
    }
  };
}

function close() {
  source?.close();
  source = null;
  setConnected(false);
}

/** Escucha un tipo de cambio en vivo. */
export function useLive(kind: Kind, handler: Handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const h: Handler = (d) => ref.current(d);
    if (!handlers.has(kind)) handlers.set(kind, new Set());
    handlers.get(kind)!.add(h);
    users++;
    open();
    return () => {
      handlers.get(kind)!.delete(h);
      users--;
      if (users <= 0) {
        users = 0;
        close();
      }
    };
  }, [kind]);
}

/** ¿Conectado en vivo? (para mostrar el indicador) */
export function useLiveStatus() {
  const [c, setC] = useState(connected);
  useEffect(() => {
    statusListeners.add(setC);
    return () => {
      statusListeners.delete(setC);
    };
  }, []);
  return c;
}

/** Agrupa varios avisos seguidos en una sola recarga. */
export function debounce<T extends unknown[]>(fn: (...a: T) => void, ms = 400) {
  let t: ReturnType<typeof setTimeout> | null = null;
  return (...a: T) => {
    if (t) clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

/**
 * En el celular el navegador corta la conexión cuando la pestaña pasa a segundo plano o cambia la red.
 * Al volver (o al recuperar internet) se reconecta de inmediato y todos refrescan.
 */
function wake() {
  if (users <= 0 || document.visibilityState !== "visible") return;
  if (source && source.readyState === EventSource.OPEN && connected) return;
  if (retry) {
    clearTimeout(retry);
    retry = null;
  }
  source?.close();
  source = null;
  setConnected(false);
  open(); // al llegar «ready» se refresca todo
}
if (typeof window !== "undefined") {
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("online", wake);
}
