import { NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema, type Tx } from "@/db";
import { PRIORITIES, ROLES, SIZES, STATUSES, isAdminRole, isLeaderRole } from "./constants";
import { getSessionUser, type SessionUser } from "./auth";
import { logError } from "./errors";
import { PASSWORD_MAX, PASSWORD_MIN, checkPassword, type PasswordContext } from "./passwordPolicy";

export type Actor = SessionUser;

/**
 * Protección CSRF: en peticiones que modifican datos, el Origin debe ser el mismo host.
 * (La cookie además es SameSite=Lax.)
 */
export function assertSameOrigin(req: Request) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  const origin = req.headers.get("origin");
  if (!origin) throw new HttpError(403, "Origen no permitido");
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new HttpError(403, "Origen no permitido");
  }
  // Detrás de un túnel o proxy (Tailscale Funnel, nginx) el Host puede llegar como localhost:
  // también se acepta la dirección pública configurada en APP_URL.
  const allowed = new Set([req.headers.get("x-forwarded-host"), req.headers.get("host"), publicHost()].filter(Boolean));
  if (!allowed.has(originHost)) throw new HttpError(403, "Origen no permitido");
}

function publicHost() {
  try {
    return process.env.APP_URL ? new URL(process.env.APP_URL).host : null;
  } catch {
    return null;
  }
}

/** Usuario autenticado de la petición. 401 si no hay sesión; 403 si debe cambiar la clave primero. */
export async function requireActor(req: Request, opts: { allowPendingPassword?: boolean } = {}): Promise<Actor> {
  assertSameOrigin(req);
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Sesión expirada. Vuelve a iniciar sesión.");
  if (user.mustChangePassword && !opts.allowPendingPassword)
    throw new HttpError(403, "Debes cambiar tu contraseña temporal antes de continuar");
  return user;
}

export const isLeader = (a: Actor | null) => isLeaderRole(a?.role);
export const isAdmin = (a: Actor | null) => isAdminRole(a?.role);

/** Solo líderes. Lanza 403 si no. */
export function requireLeader(a: Actor): void {
  if (!isLeader(a)) throw new HttpError(403, "Solo un líder puede hacer esto");
}
export function requireAdmin(a: Actor): void {
  if (!isAdmin(a)) throw new HttpError(403, "Solo un administrador puede hacer esto");
}

/** Columnas públicas de un usuario (nunca exponer passwordHash). */
export const publicUserColumns = { id: true, name: true, email: true, color: true, role: true, avatarUpdatedAt: true } as const;
export const publicUser = { columns: publicUserColumns } as const;

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (message = "No encontrado") => new HttpError(404, message);

export function handleError(err: unknown) {
  if (err instanceof ZodError) {
    return NextResponse.json({ error: err.issues[0]?.message ?? "Datos inválidos", issues: err.issues }, { status: 400 });
  }
  if (err instanceof HttpError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  const msg = String((err as { message?: string })?.message ?? "") + String((err as { cause?: unknown })?.cause ?? "");
  if (msg.includes("UNIQUE constraint failed")) {
    return NextResponse.json({ error: "Ya existe (valor duplicado)" }, { status: 409 });
  }
  if (msg.includes("no such column") || msg.includes("no such table")) {
    console.error("⚠ Base de datos desactualizada: ejecuta `npm run db:push`\n", msg);
    return NextResponse.json(
      { error: "La base de datos está desactualizada. Detén la app y ejecuta: npm run db:push" },
      { status: 500 },
    );
  }
  if (msg.includes("FOREIGN KEY constraint failed")) {
    return NextResponse.json({ error: "Referencia inválida" }, { status: 400 });
  }
  console.error(err);
  void logError("server", err);
  return NextResponse.json({ error: "Error interno" }, { status: 500 });
}

/** Fecha sin hora "YYYY-MM-DD" (acepta ISO completo y lo recorta) o null */
const dateField = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}/), z.null()])
  .transform((v) => (v ? v.slice(0, 10) : null));

const hoursField = z.number().min(0).max(1000).nullable();

export const subtaskInputSchema = z.object({
  title: z.string().trim().min(1, "La subtarea necesita un título").max(200),
  description: z.string().max(5000).optional().default(""),
  dueDate: dateField.optional(),
  /** debe ser uno de los responsables de la tarea (null = cualquiera) */
  assigneeId: z.string().nullable().optional(),
  estimateHours: hoursField.optional(),
});

export const repeatSchema = z
  .object({
    frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY"]),
    weekday: z.number().int().min(0).max(6).nullable().optional(),
    monthDay: z.number().int().min(1).max(28).nullable().optional(),
    dueInDays: z.number().int().min(0).max(365).nullable().optional(),
  })
  .refine((v) => v.frequency !== "WEEKLY" || v.weekday != null, "Elige el día de la semana")
  .refine((v) => v.frequency !== "MONTHLY" || v.monthDay != null, "Elige el día del mes");

/** El estado NO se envía: se calcula a partir de las subtareas. */
export const taskCreateSchema = z.object({
  title: z.string().trim().min(1, "Título requerido").max(200),
  description: z.string().max(20000).optional().default(""),
  priority: z.enum(PRIORITIES).optional().default("MEDIUM"),
  dueDate: dateField.optional(),
  startDate: dateField.optional(),
  /** compatibilidad: un solo responsable */
  assigneeId: z.string().nullable().optional(),
  assigneeIds: z.array(z.string()).max(20).optional(),
  size: z.enum(SIZES).nullable().optional(),
  tagIds: z.array(z.string()).max(20).optional().default([]),
  dependsOn: z.array(z.string()).max(50).optional().default([]),
  subtasks: z.array(subtaskInputSchema).max(100).optional().default([]),
  /** si viene, además se crea una regla recurrente con esta tarea como modelo */
  repeat: repeatSchema.nullable().optional(),
  /** proyecto (si no viene: «General») y sprint opcional */
  projectId: z.string().nullable().optional(),
  sprintId: z.string().nullable().optional(),
});

export const taskUpdateSchema = z.object({
  projectId: z.string().optional(),
  sprintId: z.string().nullable().optional(),
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(20000).optional(),
  priority: z.enum(PRIORITIES).optional(),
  dueDate: dateField.optional(),
  startDate: dateField.optional(),
  assigneeId: z.string().nullable().optional(),
  assigneeIds: z.array(z.string()).max(20).optional(),
  size: z.enum(SIZES).nullable().optional(),
  tagIds: z.array(z.string()).max(20).optional(),
  dependsOn: z.array(z.string()).max(50).optional(),
});

export const tagSchema = z.object({
  name: z.string().trim().min(1, "La etiqueta necesita un nombre").max(30),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  /** fecha meta para el burndown (YYYY-MM-DD o null) */
  targetDate: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.null()]).optional(),
});

/** Solo reordenar dentro de la misma columna (el estado es automático). */
export const moveSchema = z.object({
  status: z.enum(STATUSES),
  /** índice destino dentro de la columna */
  index: z.number().int().min(0),
});

export const subtaskUpdateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(5000).optional(),
  dueDate: dateField.optional(),
  done: z.boolean().optional(),
  position: z.number().optional(),
  assigneeId: z.string().nullable().optional(),
  estimateHours: hoursField.optional(),
});

export const reviewSchema = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("approve") }),
  z.object({
    decision: z.literal("reject"),
    reason: z.string().trim().min(3, "Explica qué hay que corregir").max(2000),
    /** subtareas a desmarcar para que se rehagan */
    reopen: z.array(z.string()).max(100).default([]),
  }),
]);

export const userSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().toLowerCase().email(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  role: z.enum(ROLES).optional(),
});

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, `La contraseña debe tener al menos ${PASSWORD_MIN} caracteres`)
  .max(PASSWORD_MAX, "Contraseña demasiado larga");

/** Aplica la política de contraseñas (400 con el motivo). */
export function assertPasswordPolicy(pw: string, ctx: PasswordContext) {
  const r = checkPassword(pw, ctx);
  if (!r.ok) throw new HttpError(400, r.error!);
}

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Email inválido"),
  password: z.string().min(1).max(128),
});

export const setupSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().toLowerCase().email("Email inválido"),
  password: passwordSchema,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Escribe tu contraseña actual").max(128),
  newPassword: passwordSchema,
});

export const commentSchema = z.object({
  body: z.string().trim().min(1).max(5000),
});

/** Relaciones que devuelve la API para cada tarea del tablero */
export const taskWith = {
  assignee: publicUser,
  createdBy: publicUser,
  project: { columns: { id: true, name: true, color: true } },
  sprint: { columns: { id: true, name: true, status: true, startDate: true, endDate: true } },
} as const;

export type Counts = {
  comments: number;
  attachments: number;
  subtasks: number;
  subtasksDone: number;
  /** subtareas por responsable: { [userId | "_"]: { n, done } } ("_" = sin dueño) */
  byAssignee: Record<string, { n: number; done: number }>;
};
export type PublicUserLite = { id: string; name: string; email: string; color: string; role: string; avatarUpdatedAt: Date | null };
export type Enrichment = {
  _count: Counts;
  tags: TagLite[];
  assignees: PublicUserLite[];
  dependsOn: { id: string; title: string; status: string }[];
  blocked: boolean;
  hours: { estimate: number; logged: number };
};
export type TagLite = { id: string; name: string; color: string };

/** Añade `_count` (comentarios y subtareas hechas/total), la forma que consume el frontend. */
export async function withCommentCounts<T extends { id: string }>(rows: T[], conn: typeof db | Tx = db) {
  if (rows.length === 0) return [] as (T & Enrichment)[];
  const ids = rows.map((r) => r.id);
  const S = schema;
  const [comments, subs, tagRows, people, deps, est, logged, files] = await Promise.all([
    conn
      .select({ taskId: S.comments.taskId, n: sql<number>`count(*)` })
      .from(S.comments)
      .where(inArray(S.comments.taskId, ids))
      .groupBy(S.comments.taskId),
    conn
      .select({
        taskId: S.subtasks.taskId,
        assigneeId: S.subtasks.assigneeId,
        n: sql<number>`count(*)`,
        done: sql<number>`sum(case when ${S.subtasks.done} then 1 else 0 end)`,
      })
      .from(S.subtasks)
      .where(inArray(S.subtasks.taskId, ids))
      .groupBy(S.subtasks.taskId, S.subtasks.assigneeId),
    conn
      .select({ taskId: S.taskTags.taskId, id: S.tags.id, name: S.tags.name, color: S.tags.color })
      .from(S.taskTags)
      .innerJoin(S.tags, eq(S.tags.id, S.taskTags.tagId))
      .where(inArray(S.taskTags.taskId, ids))
      .orderBy(S.tags.name),
    conn
      .select({
        taskId: S.taskAssignees.taskId,
        id: S.users.id,
        name: S.users.name,
        email: S.users.email,
        color: S.users.color,
        avatarUpdatedAt: S.users.avatarUpdatedAt,
        role: S.users.role,
      })
      .from(S.taskAssignees)
      .innerJoin(S.users, eq(S.users.id, S.taskAssignees.userId))
      .where(inArray(S.taskAssignees.taskId, ids))
      .orderBy(S.users.name),
    conn
      .select({ taskId: S.taskDependencies.taskId, id: S.tasks.id, title: S.tasks.title, status: S.tasks.status })
      .from(S.taskDependencies)
      .innerJoin(S.tasks, eq(S.tasks.id, S.taskDependencies.dependsOnId))
      .where(and(inArray(S.taskDependencies.taskId, ids), isNull(S.tasks.deletedAt))),
    conn
      .select({ taskId: S.subtasks.taskId, h: sql<number>`coalesce(sum(${S.subtasks.estimateHours}), 0)` })
      .from(S.subtasks)
      .where(inArray(S.subtasks.taskId, ids))
      .groupBy(S.subtasks.taskId),
    conn
      .select({
        taskId: S.timeEntries.taskId,
        ms: sql<number>`sum(coalesce(${S.timeEntries.endedAt}, ${Date.now()}) - ${S.timeEntries.startedAt})`,
      })
      .from(S.timeEntries)
      .where(inArray(S.timeEntries.taskId, ids))
      .groupBy(S.timeEntries.taskId),
    conn
      .select({ taskId: S.attachments.taskId, n: sql<number>`count(*)` })
      .from(S.attachments)
      .where(inArray(S.attachments.taskId, ids))
      .groupBy(S.attachments.taskId),
  ]);
  const group = <R extends { taskId: string }, V>(list: R[], map: (r: R) => V) => {
    const m = new Map<string, V[]>();
    for (const r of list) m.set(r.taskId, [...(m.get(r.taskId) ?? []), map(r)]);
    return m;
  };
  const tm = group(tagRows, (t) => ({ id: t.id, name: t.name, color: t.color }));
  const pm = group(people, ({ taskId: _t, ...u }) => u);
  const dm = group(deps, ({ taskId: _t, ...d }) => d);
  const cm = new Map(comments.map((c) => [c.taskId, Number(c.n)]));
  const fm = new Map(files.map((c) => [c.taskId, Number(c.n)]));
  const em = new Map(est.map((e) => [e.taskId, Number(e.h)]));
  const lm = new Map(logged.map((e) => [e.taskId, Number(e.ms) / 3_600_000]));
  const sm = new Map<string, Counts>();
  for (const x of subs) {
    const c = sm.get(x.taskId) ?? { comments: 0, attachments: 0, subtasks: 0, subtasksDone: 0, byAssignee: {} };
    c.subtasks += Number(x.n);
    c.subtasksDone += Number(x.done);
    c.byAssignee[x.assigneeId ?? "_"] = { n: Number(x.n), done: Number(x.done) };
    sm.set(x.taskId, c);
  }
  return rows.map((r) => {
    const c = sm.get(r.id) ?? { comments: 0, attachments: 0, subtasks: 0, subtasksDone: 0, byAssignee: {} };
    const dependsOn = dm.get(r.id) ?? [];
    return {
      ...r,
      _count: { ...c, comments: cm.get(r.id) ?? 0, attachments: fm.get(r.id) ?? 0 },
      tags: tm.get(r.id) ?? [],
      assignees: pm.get(r.id) ?? [],
      dependsOn,
      blocked: dependsOn.some((d) => d.status !== "DONE"),
      hours: { estimate: em.get(r.id) ?? 0, logged: Math.round((lm.get(r.id) ?? 0) * 100) / 100 },
    };
  });
}

/** Reemplaza las etiquetas de una tarea (ignora ids inexistentes). */
export async function setTaskTags(conn: typeof db | Tx, taskId: string, tagIds: string[]) {
  await conn.delete(schema.taskTags).where(eq(schema.taskTags.taskId, taskId));
  const unique = [...new Set(tagIds)];
  if (!unique.length) return;
  const valid = await conn.select({ id: schema.tags.id }).from(schema.tags).where(inArray(schema.tags.id, unique));
  if (valid.length) await conn.insert(schema.taskTags).values(valid.map((t) => ({ taskId, tagId: t.id })));
}

/** Verifica que el responsable exista y esté activo. Devuelve su nombre. */
export async function assertAssignable(conn: typeof db | Tx, userId: string) {
  const u = await conn.query.users.findFirst({
    where: eq(schema.users.id, userId),
    columns: { name: true, disabledAt: true },
  });
  if (!u) throw new HttpError(400, "Responsable no existe");
  if (u.disabledAt) throw new HttpError(400, `${u.name} está desactivado y no puede recibir tareas`);
  return u.name;
}

/** Carga una tarea con relaciones + contador, o lanza 404. */
export async function loadTask(id: string, conn: typeof db | Tx = db) {
  const task = await conn.query.tasks.findFirst({
    where: and(eq(schema.tasks.id, id), isNull(schema.tasks.deletedAt)),
    with: taskWith,
  });
  if (!task) throw notFound("Tarea no encontrada");
  return (await withCommentCounts([task], conn))[0];
}

/** Campos de tiempo a actualizar cuando una tarea cambia de estado. */
export function statusTimestamps(
  prev: { startedAt: Date | null; completedAt: Date | null },
  to: string,
  now = new Date(),
): { startedAt?: Date; completedAt: Date | null } {
  const out: { startedAt?: Date; completedAt: Date | null } = { completedAt: to === "DONE" ? now : null };
  // si salta directo a Revisión/Hecho sin pasar por "En curso", el ciclo empieza ahí
  if (!prev.startedAt && to !== "TODO") out.startedAt = now;
  return out;
}

/** Siguiente posición libre al final de una columna. */
export async function nextPosition(status: string, conn: typeof db | Tx = db) {
  const [row] = await conn
    .select({ max: sql<number | null>`max(${schema.tasks.position})` })
    .from(schema.tasks)
    .where(eq(schema.tasks.status, status));
  return (row?.max ?? -1) + 1;
}

// ─── Proyectos y sprints ────────────────────────────────────────────────────

const ymdField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida");

export const projectSchema = z.object({
  name: z.string().trim().min(1, "El proyecto necesita un nombre").max(60),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  description: z.string().max(2000).optional(),
  targetDate: z.union([ymdField, z.null()]).optional(),
  memberIds: z.array(z.string()).max(200).optional(),
});
export const projectUpdateSchema = projectSchema.partial().extend({ archived: z.boolean().optional() });

export const sprintSchema = z.object({
  name: z.string().trim().max(60).optional(),
  goal: z.string().max(1000).optional(),
  startDate: ymdField,
  endDate: ymdField,
});
export const sprintUpdateSchema = sprintSchema.partial();
export const sprintCloseSchema = z.object({ moveTo: z.string().min(1).default("backlog") });
