export const STATUSES = ["TODO", "IN_PROGRESS", "REVIEW", "DONE"] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABELS: Record<Status, string> = {
  TODO: "Por hacer",
  IN_PROGRESS: "En curso",
  REVIEW: "En revisión",
  DONE: "Hecho",
};

export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const PRIORITY_LABELS: Record<Priority, string> = {
  LOW: "Baja",
  MEDIUM: "Media",
  HIGH: "Alta",
  URGENT: "Urgente",
};

export const PRIORITY_STYLES: Record<Priority, string> = {
  LOW: "bg-slate-100 text-slate-700",
  MEDIUM: "bg-blue-100 text-blue-700",
  HIGH: "bg-amber-100 text-amber-800",
  URGENT: "bg-red-100 text-red-700",
};

export const PRIORITY_RANK: Record<Priority, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

export const USER_COLORS = ["#6366f1", "#ec4899", "#14b8a6", "#f59e0b", "#8b5cf6", "#ef4444", "#22c55e", "#0ea5e9"];

export const ROLES = ["ADMIN", "LEADER", "MEMBER"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABELS: Record<Role, string> = { ADMIN: "Administrador", LEADER: "Líder", MEMBER: "Miembro" };
export const ROLE_HELP: Record<Role, string> = {
  ADMIN: "Todo lo del líder + gestiona el equipo, roles, accesos y auditoría",
  LEADER: "Crea, asigna y revisa tareas; ve métricas. No gestiona usuarios",
  MEMBER: "Ve y avanza solo sus tareas",
};
/** Líder o administrador: crea, asigna, revisa y ve métricas */
export const isLeaderRole = (r: string | null | undefined) => r === "ADMIN" || r === "LEADER";
/** Solo administrador: equipo, roles, accesos, auditoría */
export const isAdminRole = (r: string | null | undefined) => r === "ADMIN";

/** Cambia a true si quieres que los miembros puedan comentar en sus tareas. */
export const MEMBERS_CAN_COMMENT = true;

/** Tamaño estimado de una tarea y sus puntos (para medir carga real, no solo cantidad) */
export const SIZES = ["S", "M", "L", "XL"] as const;
export type Size = (typeof SIZES)[number];
export const SIZE_POINTS: Record<Size, number> = { S: 1, M: 2, L: 3, XL: 5 };
export const SIZE_LABELS: Record<Size, string> = { S: "S · pequeña", M: "M · mediana", L: "L · grande", XL: "XL · muy grande" };

/** Las tareas «Hecho» se archivan (ocultan del tablero) pasados estos días */
export const ARCHIVE_AFTER_DAYS = 14;

export const TAG_COLORS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#4a3aa7", "#e34948"];

/** Adjuntos: tipos aceptados y tamaño máximo (el servidor vuelve a validar todo) */
export const ATTACHMENT_EXTENSIONS = [
  "png", "jpg", "jpeg", "gif", "webp", "pdf",
  "doc", "docx", "xls", "xlsx", "ppt", "pptx",
  "txt", "csv", "md", "zip",
] as const;
export const ATTACHMENT_MAX_MB = 10;

/** Días que una tarea eliminada permanece en la papelera antes de borrarse definitivamente */
export const TRASH_DAYS = 30;
