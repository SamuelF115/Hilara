"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLive } from "@/lib/liveClient";
import { useRouter } from "next/navigation";
import { api, timeAgo } from "@/lib/client";
import { isTyping, openTask } from "@/lib/openTask";
import type { User } from "@/lib/types";
import { Avatar } from "./Avatar";
import { Modal } from "./Modal";

// ─── Campana de notificaciones ──────────────────────────────────────────────

type Notification = {
  id: string;
  type: "MENTION" | "ASSIGNED" | "REVIEW" | "APPROVED" | "REJECTED" | "DUE";
  taskId: string | null;
  message: string;
  readAt: string | null;
  createdAt: string;
  actor: User | null;
};

const TYPE_ICON: Record<Notification["type"], string> = {
  MENTION: "@",
  ASSIGNED: "＋",
  REVIEW: "👀",
  APPROVED: "✓",
  REJECTED: "↺",
  DUE: "⏰",
};

export function NotificationBell({ user }: { user: User }) {
  const router = useRouter();
  const [data, setData] = useState<{ unread: number; items: Notification[] } | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const load = useCallback(() => api<{ unread: number; items: Notification[] }>("/api/notifications").then(setData).catch(() => {}), []);
  useEffect(() => {
    load();
    const t = setInterval(() => document.visibilityState === "visible" && load(), 60_000);
    return () => clearInterval(t);
  }, [load]);
  // en vivo: avisos nuevos al instante
  useLive("notifications", load);
  useLive("ready", load);
  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  // el título de la pestaña muestra los pendientes: "(3) Team Tasks"
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\)\s*/, "");
    document.title = data?.unread ? `(${data.unread}) ${base}` : base;
  }, [data?.unread]);

  async function markRead(body: object) {
    await api("/api/notifications", { method: "POST", body: JSON.stringify(body) }).catch(() => {});
    load();
  }

  function go(n: Notification) {
    setOpen(false);
    if (!n.readAt) markRead({ ids: [n.id] });
    if (n.taskId) openTask(n.taskId, user.role, router.push);
  }

  const unread = data?.unread ?? 0;
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((o) => !o);
          if (!open) load();
        }}
        className="relative flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-800"
        aria-label={unread ? `Notificaciones: ${unread} sin leer` : "Notificaciones"}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" strokeLinecap="round" />
        </svg>
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[10px] font-bold leading-[18px] text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Notificaciones"
          className="fixed inset-x-2 top-14 z-40 max-h-[70vh] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-1 sm:w-96"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
            <span className="text-sm font-semibold">Notificaciones</span>
            {unread > 0 && (
              <button onClick={() => markRead({ all: true })} className="text-xs text-indigo-600 hover:underline">
                Marcar todo como leído
              </button>
            )}
          </div>
          <ul className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto">
            {!data?.items.length && <li className="px-3 py-6 text-center text-sm text-slate-500">Sin notificaciones.</li>}
            {data?.items.map((n) => (
              <li key={n.id}>
                <button
                  onClick={() => go(n)}
                  className={`flex w-full gap-2.5 px-3 py-2.5 text-left hover:bg-slate-50 ${n.readAt ? "" : "bg-indigo-50/60"}`}
                >
                  <span className="relative shrink-0">
                    <Avatar user={n.actor} size={28} />
                    <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-white text-[9px] font-bold text-slate-700 shadow-sm">
                      {TYPE_ICON[n.type]}
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-sm">
                      {n.type !== "REVIEW" && n.type !== "DUE" && n.actor && <strong className="font-medium">{n.actor.name.split(" ")[0]} </strong>}
                      {n.message}
                    </span>
                    <span className="text-[11px] text-slate-500">{timeAgo(n.createdAt)}</span>
                  </span>
                  {!n.readAt && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-indigo-600" aria-label="Sin leer" />}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// ─── Atajos de teclado ──────────────────────────────────────────────────────

export const SHORTCUTS: [string, string, "leader" | "all"][] = [
  ["Ctrl + K", "Buscar en toda la app", "all"],
  ["N", "Nueva tarea (en el tablero)", "leader"],
  ["/", "Filtrar el tablero por texto", "leader"],
  ["T · C · L", "Ver como tablero, calendario o cronograma", "leader"],
  ["Esc", "Cerrar ventana", "all"],
  ["Ctrl + Enter", "Enviar comentario", "all"],
  ["?", "Ver estos atajos", "all"],
];

export function ShortcutsHelp({ leader, onClose }: { leader: boolean; onClose: () => void }) {
  return (
    <Modal title="Atajos de teclado" onClose={onClose}>
      <ul className="space-y-2 text-sm">
        {SHORTCUTS.filter(([, , who]) => leader || who === "all").map(([k, label]) => (
          <li key={k} className="flex items-center justify-between gap-4">
            <span>{label}</span>
            <kbd className="rounded border border-slate-300 bg-slate-50 px-2 py-0.5 font-mono text-xs text-slate-700">{k}</kbd>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

/** Escucha "?" en toda la app. */
export function useHelpShortcut(open: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "?" && !isTyping(e) && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}

// ─── Guía de bienvenida ─────────────────────────────────────────────────────

const STEPS = {
  LEADER: [
    ["👋", "Bienvenido a Team Tasks", "Aquí organizas el trabajo del equipo: creas tareas, las asignas y revisas lo que entregan."],
    ["📝", "Crea y reparte tareas", "«+ Nueva tarea»: escribe el objetivo, elige uno o varios responsables y divide el trabajo en subtareas por persona. Puedes usar plantillas, repetirla cada semana o marcar de qué otra tarea depende."],
    ["⚙️", "El estado avanza solo", "Cuando el equipo marca subtareas, la tarea pasa a «En curso»; con todas hechas, a «En revisión». Tú la apruebas o pides cambios con un motivo."],
    ["🔔", "Mantente al día", "La campana avisa cuando algo está listo para revisar o te mencionan (@nombre en comentarios). En Métricas ves el rendimiento y en Administración gestionas el equipo."],
  ],
  MEMBER: [
    ["👋", "Bienvenido a Team Tasks", "Aquí ves las tareas que te asignaron y avisas tu avance."],
    ["✅", "Marca tus subtareas", "En «Mis tareas» abre una tarea y marca tus subtareas al completarlas. Si la tarea es compartida, ves las de todos pero solo marcas las tuyas."],
    ["⏱", "Tiempo y evidencias", "Usa ▶ para medir cuánto te toma cada subtarea y 📎 para adjuntar capturas o documentos (puedes pegar una captura con Ctrl+V)."],
    ["🔔", "Revisión y avisos", "Con todo hecho, la tarea pasa a revisión del líder. Si pide cambios, verás el motivo y te llegará un aviso a la campana. Menciona a alguien con @nombre en los comentarios."],
  ],
} as const;

export function Onboarding({ role, onDone }: { role: "ADMIN" | "LEADER" | "MEMBER"; onDone: () => void }) {
  const steps = STEPS[role === "MEMBER" ? "MEMBER" : "LEADER"];
  const [i, setI] = useState(0);
  const [icon, title, text] = steps[i];
  const last = i === steps.length - 1;
  return (
    <Modal title="Guía rápida" onClose={onDone}>
      <div className="text-center">
        <div className="mb-3 text-4xl" aria-hidden>
          {icon}
        </div>
        <h3 className="text-lg font-semibold">{title}</h3>
        <p className="mx-auto mt-2 max-w-sm text-sm text-slate-600">{text}</p>
        <div className="mt-5 flex justify-center gap-1.5" aria-hidden>
          {steps.map((_, k) => (
            <span key={k} className={`h-1.5 rounded-full transition-all ${k === i ? "w-5 bg-indigo-600" : "w-1.5 bg-slate-300"}`} />
          ))}
        </div>
        <div className="mt-5 flex items-center justify-between">
          <button type="button" onClick={onDone} className="text-sm text-slate-500 hover:text-slate-800">
            Saltar
          </button>
          <div className="flex gap-2">
            {i > 0 && (
              <button type="button" onClick={() => setI(i - 1)} className="rounded-md px-3 py-1.5 text-sm hover:bg-slate-100">
                Atrás
              </button>
            )}
            <button
              type="button"
              autoFocus
              onClick={() => (last ? onDone() : setI(i + 1))}
              className="rounded-md bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-indigo-700"
            >
              {last ? "Empezar" : "Siguiente"}
            </button>
          </div>
        </div>
        <p className="mt-4 text-xs text-slate-400">
          Paso {i + 1} de {steps.length} · Puedes volver a verla en tu menú → «Guía rápida»
        </p>
      </div>
    </Modal>
  );
}
