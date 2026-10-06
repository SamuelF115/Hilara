import "server-only";
import { EventEmitter } from "node:events";

/**
 * Tiempo real: avisos internos del servidor → navegadores conectados (Server-Sent Events).
 * Solo viajan identificadores; cada navegador vuelve a pedir sus datos por la API normal
 * (que aplica los permisos), así nadie recibe información que no puede ver.
 */
export type LiveEvent =
  | { kind: "tasks"; taskIds: string[]; projectId?: string | null; actorId?: string | null }
  | { kind: "projects"; projectId?: string | null; actorId?: string | null }
  | { kind: "notifications"; userIds: string[] };

const G = globalThis as unknown as { __ttBus?: EventEmitter };
export const bus = G.__ttBus ?? (G.__ttBus = new EventEmitter().setMaxListeners(0));

/** Publica un cambio (se envía un instante después, cuando la transacción ya se guardó). */
export function publish(e: LiveEvent) {
  setTimeout(() => bus.emit("event", e), 150);
}

/** Atajo para cambios en tareas */
export const tasksChanged = (taskIds: (string | null | undefined)[], actorId?: string | null, projectId?: string | null) =>
  publish({ kind: "tasks", taskIds: taskIds.filter(Boolean) as string[], actorId, projectId });

export const projectsChanged = (projectId?: string | null, actorId?: string | null) => publish({ kind: "projects", projectId, actorId });
