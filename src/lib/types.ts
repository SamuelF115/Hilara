import type { Priority, Role, Size, Status } from "./constants";

export type User = {
  id: string;
  name: string;
  email: string;
  color: string;
  role: Role;
  mustChangePassword?: boolean;
  hasPassword?: boolean;
  lastLoginAt?: string | null;
  disabledAt?: string | null;
  /** si tiene foto de perfil: cuándo se subió */
  avatarUpdatedAt?: string | null;
  onboardedAt?: string | null;
  /** horas por semana (null = 40) */
  weeklyHours?: number | null;
  createdAt?: string;
  _count?: { assignedTasks: number };
};

export type Task = {
  id: string;
  title: string;
  description: string;
  status: Status;
  priority: Priority;
  dueDate: string | null;
  startDate: string | null;
  position: number;
  createdAt: string;
  updatedAt: string;
  assigneeId: string | null;
  assignee: User | null;
  createdBy: User | null;
  reviewNote: string | null;
  size: Size | null;
  tags: Tag[];
  startedAt?: string | null;
  completedAt?: string | null;
  /** responsables (puede haber varios) */
  assignees: User[];
  dependsOn: { id: string; title: string; status: Status }[];
  /** depende de alguna tarea que aún no está Hecha */
  blocked: boolean;
  projectId: string | null;
  sprintId: string | null;
  project: { id: string; name: string; color: string } | null;
  sprint: { id: string; name: string; status: SprintStatus; startDate: string; endDate: string } | null;
  hours: { estimate: number; logged: number };
  _count: {
    comments: number;
    attachments: number;
    subtasks: number;
    subtasksDone: number;
    /** subtareas por persona ("_" = sin dueño) */
    byAssignee: Record<string, { n: number; done: number }>;
  };
};

export type Subtask = {
  id: string;
  taskId: string;
  title: string;
  description: string;
  dueDate: string | null;
  position: number;
  done: boolean;
  doneAt: string | null;
  doneBy: User | null;
  assigneeId: string | null;
  assignee: User | null;
  estimateHours: number | null;
  loggedHours?: number;
};

/** Subtarea en borrador (formulario de nueva tarea) */
export type SubtaskDraft = {
  key: string;
  title: string;
  description: string;
  dueDate: string;
  assigneeId: string;
  estimateHours: string;
};

export type Comment = { id: string; body: string; createdAt: string; author: User | null };
export type Activity = { id: string; type: string; message: string; createdAt: string; actor: User | null };
export type TaskDetail = Task & {
  subtasks: Subtask[];
  comments: Comment[];
  activities: Activity[];
  loggedWithoutSubtask: number;
  attachments: Attachment[];
  /** quien consulta puede editarla (administrador o líder del proyecto) */
  canManage: boolean;
};

export type Attachment = {
  id: string;
  taskId: string;
  subtaskId: string | null;
  uploaderId: string | null;
  uploader: User | null;
  fileName: string;
  mimeType: string;
  size: number;
  createdAt: string;
};

/** Datos de una tarea guardados como plantilla */
export type TemplatePayload = {
  title: string;
  description: string;
  priority: Priority;
  size: Size | null;
  assigneeIds: string[];
  tagIds: string[];
  subtasks: { title: string; description: string; assigneeId: string | null; estimateHours: number | null }[];
};
export type Template = { id: string; name: string; task: TemplatePayload };

export type RunningTimer = {
  id: string;
  taskId: string;
  subtaskId: string | null;
  startedAt: string;
  taskTitle: string;
  subtaskTitle: string | null;
} | null;

export type RecurringRule = {
  id: string;
  name: string;
  frequency: "DAILY" | "WEEKLY" | "MONTHLY";
  weekday: number | null;
  monthDay: number | null;
  dueInDays: number | null;
  active: boolean;
  nextRunAt: string;
  lastRunAt: string | null;
  summary: string;
  assignees: string[];
  subtasks: number;
};

export type Tag = { id: string; name: string; color: string; targetDate?: string | null };

// ─── Proyectos y sprints ────────────────────────────────────────────────────

export type SprintStatus = "PLANNED" | "ACTIVE" | "CLOSED";

export type SprintReport = {
  closedAt: string;
  plannedEnd: string;
  closedLate: boolean;
  total: number;
  done: number;
  pointsTotal: number;
  pointsDone: number;
  doneTasks: { id: string; title: string; points: number }[];
  movedTasks: { id: string; title: string; status: string; points: number }[];
  movedTo: { kind: "backlog" } | { kind: "sprint"; id: string; name: string };
};

export type Sprint = {
  id: string;
  name: string;
  goal: string;
  status: SprintStatus;
  startDate: string;
  endDate: string;
  startedAt: string | null;
  closedAt: string | null;
  stats: { total: number; done: number; points: number; pointsDone: number } | null;
  report: SprintReport | null;
};

export type Project = {
  id: string;
  name: string;
  color: string;
  description: string;
  targetDate: string | null;
  archivedAt: string | null;
  createdAt: string;
  isDefault: boolean;
  isMember: boolean;
  canManage: boolean;
  members: User[];
  counts: { total: number; done: number; open: number };
  sprints: Sprint[];
};
