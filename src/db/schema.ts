import { relations, sql } from "drizzle-orm";
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`)
    .$defaultFn(() => new Date()); // precisión en ms (orden del historial)

export const users = sqliteTable("users", {
  id: id(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  color: text("color").notNull().default("#6366f1"),
  /** LEADER crea/asigna/edita tareas y gestiona el equipo · MEMBER solo mueve sus tareas */
  role: text("role").notNull().default("MEMBER"),
  /** scrypt$N$r$p$salt$hash — null = cuenta sin contraseña (aún no puede entrar) */
  passwordHash: text("password_hash"),
  /** true tras crear la cuenta o resetear la clave: debe cambiarla al entrar */
  mustChangePassword: integer("must_change_password", { mode: "boolean" })
    .notNull()
    .default(sql`0`),
  lastLoginAt: integer("last_login_at", { mode: "timestamp_ms" }),
  /** Si tiene valor, la cuenta está desactivada: no puede entrar, pero se conserva su historial */
  disabledAt: integer("disabled_at", { mode: "timestamp_ms" }),
  /** foto de perfil (clave en el almacenamiento) y cuándo cambió (para refrescar la caché) */
  avatarKey: text("avatar_key"),
  avatarUpdatedAt: integer("avatar_updated_at", { mode: "timestamp_ms" }),
  /** cuándo vio la guía de bienvenida (null = mostrarla) */
  onboardedAt: integer("onboarded_at", { mode: "timestamp_ms" }),
  /** horas disponibles por semana (para Carga vs. capacidad); null = 40 */
  weeklyHours: real("weekly_hours"),
  /** JSON: qué correos quiere recibir (null = todos) */
  emailPrefs: text("email_prefs"),
  createdAt: createdAt(),
});

/** Sesiones de login. `id` es el SHA-256 del token de la cookie (el token nunca se guarda en claro). */
export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    /** navegador y red desde donde se abrió (para «Sesiones activas») */
    userAgent: text("user_agent"),
    ip: text("ip"),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/** Proyectos: agrupan tareas; sus miembros son quienes pueden verlas (además del administrador) */
export const projects = sqliteTable("projects", {
  id: id(),
  name: text("name").notNull(),
  color: text("color").notNull().default("#4f46e5"),
  description: text("description").notNull().default(""),
  /** fecha meta del proyecto (YYYY-MM-DD), para el burndown */
  targetDate: text("target_date"),
  archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
  createdById: text("created_by_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

export const projectMembers = sqliteTable(
  "project_members",
  {
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.userId] }), index("project_members_user_idx").on(t.userId)],
);

/** Sprints: ciclos de trabajo de un proyecto (PLANNED → ACTIVE → CLOSED) */
export const sprints = sqliteTable(
  "sprints",
  {
    id: id(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    goal: text("goal").notNull().default(""),
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    status: text("status").notNull().default("PLANNED"),
    startedAt: integer("started_at", { mode: "timestamp_ms" }),
    closedAt: integer("closed_at", { mode: "timestamp_ms" }),
    /** resumen guardado al cerrar (JSON): comprometido, completado, movidas… */
    report: text("report"),
    createdAt: createdAt(),
  },
  (t) => [index("sprints_project_idx").on(t.projectId)],
);

export const tasks = sqliteTable(
  "tasks",
  {
    id: id(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    // valores válidos en src/lib/constants.ts
    status: text("status").notNull().default("TODO"),
    priority: text("priority").notNull().default("MEDIUM"),
    /** Fecha sin hora: "YYYY-MM-DD" */
    dueDate: text("due_date"),
    /** Fecha de inicio planeada (para el cronograma), "YYYY-MM-DD" */
    startDate: text("start_date"),
    position: real("position").notNull().default(0),
    /** Primera vez que pasó a "En curso" (para medir tiempo de ciclo) */
    startedAt: integer("started_at", { mode: "timestamp_ms" }),
    /** Cuándo se marcó como "Hecho" (null si no está hecha) */
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
    /** Motivo del último rechazo del líder (se limpia al aprobar) */
    reviewNote: text("review_note"),
    /** Tamaño estimado: S | M | L | XL (ver SIZE_POINTS) */
    size: text("size"),
    assigneeId: text("assignee_id").references(() => users.id, { onDelete: "set null" }),
    createdById: text("created_by_id").references(() => users.id, { onDelete: "set null" }),
    projectId: text("project_id").references(() => projects.id, { onDelete: "set null" }),
    sprintId: text("sprint_id").references(() => sprints.id, { onDelete: "set null" }),
    /** Papelera: si tiene valor, la tarea está eliminada (se puede restaurar 30 días) */
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    deletedById: text("deleted_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`)
      .$onUpdateFn(() => new Date()),
  },
  (t) => [index("tasks_status_position_idx").on(t.status, t.position), index("tasks_assignee_idx").on(t.assigneeId)],
);

/**
 * Subtareas: checklist dentro de una tarea principal. Las crea el líder; el responsable las marca.
 * El estado de la tarea principal se calcula a partir de ellas (ver src/lib/workflow.ts).
 */
export const subtasks = sqliteTable(
  "subtasks",
  {
    id: id(),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    /** "YYYY-MM-DD" */
    dueDate: text("due_date"),
    position: real("position").notNull().default(0),
    done: integer("done", { mode: "boolean" }).notNull().default(sql`0`),
    doneAt: integer("done_at", { mode: "timestamp_ms" }),
    doneById: text("done_by_id").references(() => users.id, { onDelete: "set null" }),
    /** Quién de los responsables de la tarea hace esta subtarea (null = cualquiera de ellos) */
    assigneeId: text("assignee_id").references(() => users.id, { onDelete: "set null" }),
    /** Horas estimadas */
    estimateHours: real("estimate_hours"),
    createdAt: createdAt(),
  },
  (t) => [index("subtasks_task_idx").on(t.taskId, t.position)],
);

/** Responsables de una tarea (puede haber varios). tasks.assigneeId = el primero (compatibilidad). */
export const taskAssignees = sqliteTable(
  "task_assignees",
  {
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.userId] }), index("task_assignees_user_idx").on(t.userId)],
);

/** «taskId no puede empezar hasta que dependsOnId esté Hecha» */
export const taskDependencies = sqliteTable(
  "task_dependencies",
  {
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    dependsOnId: text("depends_on_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.dependsOnId] }), index("task_deps_on_idx").on(t.dependsOnId)],
);

/** Plantillas reutilizables (contenido en JSON: ver TemplatePayload en src/lib/templates.ts) */
export const taskTemplates = sqliteTable("task_templates", {
  id: id(),
  name: text("name").notNull(),
  payload: text("payload").notNull(),
  createdById: text("created_by_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

/** Tareas recurrentes: cada regla genera una tarea nueva en cada fecha que toca */
export const recurringRules = sqliteTable("recurring_rules", {
  id: id(),
  name: text("name").notNull(),
  /** DAILY | WEEKLY | MONTHLY */
  frequency: text("frequency").notNull(),
  /** 0=domingo … 6=sábado (WEEKLY) */
  weekday: integer("weekday"),
  /** 1–28 (MONTHLY) */
  monthDay: integer("month_day"),
  /** vencimiento de cada tarea generada: N días después de crearse (null = sin fecha) */
  dueInDays: integer("due_in_days"),
  payload: text("payload").notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(sql`1`),
  nextRunAt: integer("next_run_at", { mode: "timestamp_ms" }).notNull(),
  lastRunAt: integer("last_run_at", { mode: "timestamp_ms" }),
  createdById: text("created_by_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

/** Registro de tiempo (temporizador). endedAt null = corriendo */
export const timeEntries = sqliteTable(
  "time_entries",
  {
    id: id(),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    subtaskId: text("subtask_id").references(() => subtasks.id, { onDelete: "set null" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
    endedAt: integer("ended_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (t) => [index("time_entries_task_idx").on(t.taskId), index("time_entries_user_idx").on(t.userId, t.endedAt)],
);

/** Etiquetas de color (las gestiona el líder) */
/** Archivos adjuntos (el contenido vive en el almacenamiento: carpeta uploads/ en local) */
export const attachments = sqliteTable(
  "attachments",
  {
    id: id(),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    /** null = adjunto de la tarea; si no, de esa subtarea */
    subtaskId: text("subtask_id").references(() => subtasks.id, { onDelete: "set null" }),
    uploaderId: text("uploader_id").references(() => users.id, { onDelete: "set null" }),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    /** nombre interno en el almacenamiento (aleatorio, nunca el nombre del usuario) */
    storageKey: text("storage_key").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("attachments_task_idx").on(t.taskId)],
);

/** Avisos de la campana: menciones, asignaciones, revisiones… */
export const notifications = sqliteTable(
  "notifications",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** MENTION | ASSIGNED | REVIEW | APPROVED | REJECTED */
    type: text("type").notNull(),
    taskId: text("task_id").references(() => tasks.id, { onDelete: "cascade" }),
    actorId: text("actor_id").references(() => users.id, { onDelete: "set null" }),
    message: text("message").notNull(),
    readAt: integer("read_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.readAt)],
);

export const tags = sqliteTable("tags", {
  id: id(),
  name: text("name").notNull().unique(),
  color: text("color").notNull().default("#64748b"),
  /** fecha meta (YYYY-MM-DD) para el burndown de esta etiqueta */
  targetDate: text("target_date"),
  createdAt: createdAt(),
});

/** Registro de auditoría: quién hizo qué en la administración y la seguridad */
export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: id(),
    actorId: text("actor_id").references(() => users.id, { onDelete: "set null" }),
    /** nombre en el momento (por si luego se borra el usuario) */
    actorName: text("actor_name"),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    summary: text("summary").notNull(),
    details: text("details"),
    ip: text("ip"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_logs_created_idx").on(t.createdAt)],
);

/** Marcas de migraciones de datos ya aplicadas */
/** Cola y registro de correos (se envían en segundo plano) */
export const emailOutbox = sqliteTable(
  "email_outbox",
  {
    id: id(),
    toEmail: text("to_email").notNull(),
    toUserId: text("to_user_id").references(() => users.id, { onDelete: "set null" }),
    kind: text("kind").notNull(),
    subject: text("subject").notNull(),
    html: text("html").notNull(),
    text: text("text").notNull(),
    /** PENDING | SENT | FAILED | LOGGED (sin SMTP configurado: solo se guarda) */
    status: text("status").notNull().default("PENDING"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    sendAfter: integer("send_after", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    sentAt: integer("sent_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (t) => [index("email_outbox_status_idx").on(t.status, t.sendAfter), index("email_outbox_created_idx").on(t.createdAt)],
);

/** Enlaces para crear una contraseña nueva (se guarda solo el hash del token) */
export const passwordResets = sqliteTable(
  "password_resets",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    usedAt: integer("used_at", { mode: "timestamp_ms" }),
    ip: text("ip"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("password_resets_token_unique").on(t.tokenHash), index("password_resets_user_idx").on(t.userId)],
);

/** Filtros guardados del tablero (personales o compartidos con el equipo) */
export const savedFilters = sqliteTable(
  "saved_filters",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    shared: integer("shared", { mode: "boolean" }).notNull().default(false),
    /** JSON: { projectId, sprint, filters } */
    payload: text("payload").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("saved_filters_user_idx").on(t.userId)],
);

export const appMeta = sqliteTable("app_meta", {
  key: text("key").primaryKey(),
  value: text("value"),
});

export const taskTags = sqliteTable(
  "task_tags",
  {
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    tagId: text("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.tagId] }), index("task_tags_tag_idx").on(t.tagId)],
);

/** Errores de la app (servidor y navegador) para el panel de monitoreo */
export const errorLogs = sqliteTable(
  "error_logs",
  {
    id: id(),
    source: text("source").notNull(), // server | client
    message: text("message").notNull(),
    detail: text("detail").notNull().default(""),
    path: text("path"),
    userId: text("user_id"),
    createdAt: createdAt(),
  },
  (t) => [index("error_logs_created_idx").on(t.createdAt)],
);

export const comments = sqliteTable(
  "comments",
  {
    id: id(),
    body: text("body").notNull(),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    authorId: text("author_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("comments_task_idx").on(t.taskId)],
);

export const activities = sqliteTable(
  "activities",
  {
    id: id(),
    /** CREATED | UPDATED | MOVED | ASSIGNED | COMMENTED */
    type: text("type").notNull(),
    message: text("message").notNull(),
    /** Para CREATED / MOVED: estados estructurados (base de las métricas) */
    fromStatus: text("from_status"),
    toStatus: text("to_status"),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    actorId: text("actor_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("activities_task_idx").on(t.taskId), index("activities_type_created_idx").on(t.type, t.createdAt)],
);

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}));

export const usersRelations = relations(users, ({ many }) => ({
  assignedTasks: many(tasks, { relationName: "assignee" }),
  createdTasks: many(tasks, { relationName: "creator" }),
}));

export const tasksRelations = relations(tasks, ({ one, many }) => ({
  assignee: one(users, { fields: [tasks.assigneeId], references: [users.id], relationName: "assignee" }),
  createdBy: one(users, { fields: [tasks.createdById], references: [users.id], relationName: "creator" }),
  comments: many(comments),
  activities: many(activities),
  subtasks: many(subtasks),
  taskTags: many(taskTags),
  taskAssignees: many(taskAssignees),
  project: one(projects, { fields: [tasks.projectId], references: [projects.id] }),
  sprint: one(sprints, { fields: [tasks.sprintId], references: [sprints.id] }),
}));

export const taskAssigneesRelations = relations(taskAssignees, ({ one }) => ({
  task: one(tasks, { fields: [taskAssignees.taskId], references: [tasks.id] }),
  user: one(users, { fields: [taskAssignees.userId], references: [users.id] }),
}));

export const tagsRelations = relations(tags, ({ many }) => ({ taskTags: many(taskTags) }));

export const taskTagsRelations = relations(taskTags, ({ one }) => ({
  task: one(tasks, { fields: [taskTags.taskId], references: [tasks.id] }),
  tag: one(tags, { fields: [taskTags.tagId], references: [tags.id] }),
}));

export const subtasksRelations = relations(subtasks, ({ one }) => ({
  task: one(tasks, { fields: [subtasks.taskId], references: [tasks.id] }),
  doneBy: one(users, { fields: [subtasks.doneById], references: [users.id], relationName: "subtaskDoneBy" }),
  assignee: one(users, { fields: [subtasks.assigneeId], references: [users.id], relationName: "subtaskAssignee" }),
}));

export const attachmentsRelations = relations(attachments, ({ one }) => ({
  task: one(tasks, { fields: [attachments.taskId], references: [tasks.id] }),
  uploader: one(users, { fields: [attachments.uploaderId], references: [users.id] }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  actor: one(users, { fields: [notifications.actorId], references: [users.id] }),
  task: one(tasks, { fields: [notifications.taskId], references: [tasks.id] }),
}));

export const savedFiltersRelations = relations(savedFilters, ({ one }) => ({
  user: one(users, { fields: [savedFilters.userId], references: [users.id] }),
}));
export const projectsRelations = relations(projects, ({ many }) => ({
  members: many(projectMembers),
  sprints: many(sprints),
}));
export const projectMembersRelations = relations(projectMembers, ({ one }) => ({
  project: one(projects, { fields: [projectMembers.projectId], references: [projects.id] }),
  user: one(users, { fields: [projectMembers.userId], references: [users.id] }),
}));
export const sprintsRelations = relations(sprints, ({ one }) => ({
  project: one(projects, { fields: [sprints.projectId], references: [projects.id] }),
}));

export const commentsRelations = relations(comments, ({ one }) => ({
  task: one(tasks, { fields: [comments.taskId], references: [tasks.id] }),
  author: one(users, { fields: [comments.authorId], references: [users.id] }),
}));

export const activitiesRelations = relations(activities, ({ one }) => ({
  task: one(tasks, { fields: [activities.taskId], references: [tasks.id] }),
  actor: one(users, { fields: [activities.actorId], references: [users.id] }),
}));
