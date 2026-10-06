import "dotenv/config";
import { count, eq, sql } from "drizzle-orm";
import { db, schema } from "./index";
import { hashPassword } from "../lib/password";
import { STATUS_LABELS, type Status } from "../lib/constants";

const { users, tasks, activities } = schema;
const DEMO_PASSWORD = "demo1234";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** PRNG determinista para que la demo sea reproducible. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

/**
 * Historial de ~90 días (tareas que pasaron por Por hacer → En curso → En revisión → Hecho)
 * para que el panel de Métricas tenga datos que mostrar.
 */
async function seedHistory(people: { ana: { id: string }; luis: { id: string }; sofia: { id: string } }) {
  const rand = rng(42);
  const between = (a: number, b: number) => a + rand() * (b - a);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
  // perfil de cada persona: velocidad (multiplicador de horas) y puntualidad
  const profiles = [
    { id: people.luis.id, speed: 0.7, slack: 1.4 },
    { id: people.sofia.id, speed: 1.3, slack: 0.9 },
    { id: people.ana.id, speed: 1.0, slack: 1.1 },
  ];
  const titles = [
    "Revisar contrato de proveedor", "Actualizar landing", "Corregir bug de exportación", "Preparar informe semanal",
    "Migrar base de datos", "Diseñar formulario de registro", "Optimizar consultas lentas", "Configurar alertas",
    "Entrevista a cliente", "Documentar proceso de soporte", "Revisar métricas de ventas", "Pruebas de regresión",
    "Integrar pasarela de pagos", "Ajustar permisos de usuarios", "Plan de contenido", "Actualizar dependencias",
  ];
  const now = Date.now();
  let n = 0;
  for (let i = 0; i < 48; i++) {
    const who = i % 7 === 6 ? profiles[2] : pick(profiles.slice(0, 2));
    const createdAt = now - between(3, 88) * DAY;
    const priority = pick(["LOW", "MEDIUM", "MEDIUM", "HIGH", "HIGH", "URGENT"] as const);
    const urgency = priority === "URGENT" ? 0.5 : priority === "HIGH" ? 0.8 : 1.2;
    const waitTodo = between(2, 60) * urgency * HOUR;
    const work = between(6, 110) * who.speed * HOUR;
    const review = (rand() < 0.3 ? between(30, 96) : between(2, 20)) * HOUR;
    const dueDays = Math.max(1, Math.round(((waitTodo + work + review) / DAY) * who.slack * between(0.8, 1.6)));
    const due = new Date(createdAt + dueDays * DAY).toISOString().slice(0, 10);

    const tStart = createdAt + waitTodo;
    const tReview = tStart + work;
    const tDone = tReview + review;
    const steps: [number, string, string][] = [];
    let status = "TODO";
    if (tStart < now) (steps.push([tStart, "TODO", "IN_PROGRESS"]), (status = "IN_PROGRESS"));
    if (tReview < now) (steps.push([tReview, "IN_PROGRESS", "REVIEW"]), (status = "REVIEW"));
    if (tDone < now) (steps.push([tDone, "REVIEW", "DONE"]), (status = "DONE"));

    const [t] = await db
      .insert(tasks)
      .values({
        title: pick(titles),
        status,
        priority,
        size: pick([null, "S", "M", "M", "L", "XL"] as const),
        dueDate: due,
        position: 100 + i,
        assigneeId: who.id,
        createdById: people.ana.id,
        createdAt: new Date(createdAt),
        updatedAt: new Date(steps.at(-1)?.[0] ?? createdAt),
        startedAt: steps[0] ? new Date(steps[0][0]) : null,
        completedAt: status === "DONE" ? new Date(tDone) : null,
      })
      .returning({ id: tasks.id });
    await db.insert(activities).values([
      { taskId: t.id, actorId: people.ana.id, type: "CREATED", message: "creó la tarea", toStatus: "TODO", createdAt: new Date(createdAt) },
      ...steps.map(([at, from, to]) => ({
        taskId: t.id,
        actorId: to === "DONE" ? people.ana.id : who.id,
        type: "MOVED",
        message: `movió de ${STATUS_LABELS[from as Status]} a ${STATUS_LABELS[to as Status]}`,
        fromStatus: from,
        toStatus: to,
        createdAt: new Date(at),
      })),
      // ~25% de las revisadas tuvo un rechazo previo (para la métrica de tasa de rechazo)
      ...(status === "DONE" && rand() < (who.id === people.sofia.id ? 0.4 : 0.15)
        ? [
            {
              taskId: t.id,
              actorId: people.ana.id,
              type: "REJECTED",
              message: "pidió cambios: ajustar detalles",
              createdAt: new Date(tReview + review * 0.4),
            },
          ]
        : []),
    ]);
    n++;
  }
  return n;
}

function isoDay(offsetDays: number) {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10);
}

async function main() {
  const [{ n }] = await db.select({ n: count() }).from(users);
  if (n > 0) {
    console.log("La base ya tiene datos, seed omitido.");
    return;
  }

  // Cuentas de DEMO (solo desarrollo). Cambia o borra estas cuentas antes de usar la app en serio.
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const [ana, luis, sofia] = await db
    .insert(users)
    .values([
      { name: "Ana Torres", email: "ana@equipo.dev", color: "#6366f1", role: "ADMIN", passwordHash },
      { name: "Luis Gómez", email: "luis@equipo.dev", color: "#ec4899", passwordHash },
      { name: "Sofía Ruiz", email: "sofia@equipo.dev", color: "#14b8a6", passwordHash },
    ])
    .returning();

  const seedTasks = [
    { title: "Definir alcance del MVP", status: "DONE", priority: "HIGH", assigneeId: ana.id, dueDate: isoDay(-3) },
    { title: "Diseñar modelo de datos", status: "REVIEW", priority: "MEDIUM", assigneeId: luis.id, dueDate: isoDay(1) },
    { title: "Configurar CI/CD", status: "IN_PROGRESS", priority: "URGENT", assigneeId: sofia.id, dueDate: isoDay(-1) },
    {
      title: "Pantalla de login",
      status: "TODO",
      priority: "MEDIUM",
      assigneeId: luis.id,
      dueDate: isoDay(5),
      description: [
        "## Objetivo",
        "Permitir que cada miembro entre con **email y contraseña**.",
        "",
        "## Pasos",
        "1. Formulario con validación",
        "2. Endpoint `POST /api/login`",
        "3. Redirigir al tablero",
        "",
        "## Criterios de aceptación",
        "- [ ] Error visible si la contraseña es incorrecta",
        "- [ ] Sesión persiste al recargar",
        "",
        "Referencia: [Auth.js](https://authjs.dev)",
      ].join("\n"),
    },
    { title: "Documentar API", status: "TODO", priority: "LOW", assigneeId: null, dueDate: null },
  ];

  const created = await db
    .insert(tasks)
    .values(seedTasks.map((t, i) => ({ description: "", ...t, position: i, createdById: ana.id })))
    .returning({ id: tasks.id });

  await db.insert(activities).values(
    created.map((t, i) => ({
      taskId: t.id,
      actorId: ana.id,
      type: "CREATED",
      message: "creó la tarea",
      toStatus: seedTasks[i].status,
    })),
  );
  // marcas de tiempo coherentes para las tareas ya avanzadas
  for (const [i, t] of created.entries()) {
    const st = seedTasks[i].status;
    if (st !== "TODO") {
      await db
        .update(tasks)
        .set({ startedAt: new Date(Date.now() - 2 * DAY), completedAt: st === "DONE" ? new Date(Date.now() - DAY) : null })
        .where(eq(tasks.id, t.id));
    }
  }

  // Subtareas de ejemplo (el estado de cada tarea es coherente con lo marcado)
  const subDemo: Record<string, [string, boolean][]> = {
    "Pantalla de login": [
      ["Escribir el formulario", false],
      ["Conectar con la base de datos", false],
      ["Esquema de seguridad (hash + sesión)", false],
      ["Pruebas de inicio de sesión", false],
    ],
    "Documentar API": [
      ["Listar endpoints", false],
      ["Ejemplos de uso", false],
    ],
    "Configurar CI/CD": [
      ["Pipeline de build", true],
      ["Tests automáticos", false],
      ["Deploy a staging", false],
    ],
    "Diseñar modelo de datos": [
      ["Diagrama entidad-relación", true],
      ["Revisar índices", true],
      ["Documentar decisiones", true],
    ],
  };
  for (const [i, t] of created.entries()) {
    const subs = subDemo[seedTasks[i].title];
    if (!subs) continue;
    await db.insert(schema.subtasks).values(
      subs.map(([title, done], k) => ({
        taskId: t.id,
        title,
        position: k,
        done,
        doneAt: done ? new Date(Date.now() - DAY) : null,
        doneById: done ? (seedTasks[i].assigneeId ?? null) : null,
      })),
    );
  }

  // Etiquetas y tamaños de ejemplo
  const demoTags = await db
    .insert(schema.tags)
    .values([
      { name: "Backend", color: "#2a78d6", targetDate: isoDay(12) },
      { name: "Frontend", color: "#eb6834" },
      { name: "Infraestructura", color: "#1baf7a" },
    ])
    .returning();
  const tagOf = (n: string) => demoTags.find((t) => t.name === n)!.id;
  const demoMeta: Record<string, { size: "S" | "M" | "L" | "XL"; tags: string[] }> = {
    "Pantalla de login": { size: "L", tags: ["Frontend", "Backend"] },
    "Configurar CI/CD": { size: "M", tags: ["Infraestructura"] },
    "Diseñar modelo de datos": { size: "M", tags: ["Backend"] },
    "Documentar API": { size: "S", tags: ["Backend"] },
  };
  for (const [i, t] of created.entries()) {
    const meta = demoMeta[seedTasks[i].title];
    if (!meta) continue;
    await db.update(tasks).set({ size: meta.size }).where(eq(tasks.id, t.id));
    await db.insert(schema.taskTags).values(meta.tags.map((n) => ({ taskId: t.id, tagId: tagOf(n) })));
  }

  const history = await seedHistory({ ana, luis, sofia });

  // «Backend» como proyecto con historia: tareas del historial de las últimas 5 semanas (para el burndown)
  const recent = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(sql`${tasks.createdAt} > ${Date.now() - 35 * DAY} and ${tasks.id} not in (select task_id from task_tags)`)
    .limit(14);
  if (recent.length) await db.insert(schema.taskTags).values(recent.map((t) => ({ taskId: t.id, tagId: tagOf("Backend") })));

  // Un líder (sin gestión de usuarios) y capacidad semanal de ejemplo
  await db.insert(users).values({ name: "Carlos Mejía", email: "carlos@equipo.dev", color: "#f59e0b", role: "LEADER", passwordHash });
  await db.update(users).set({ weeklyHours: 30 }).where(eq(users.id, sofia.id));

  // Responsables (tabla de varios por tarea). «Pantalla de login» es compartida: Luis + Sofía
  const all = await db.select({ id: tasks.id, assigneeId: tasks.assigneeId }).from(tasks);
  const pairs = all.filter((t) => t.assigneeId).map((t) => ({ taskId: t.id, userId: t.assigneeId! }));
  const login = created[seedTasks.findIndex((t) => t.title === "Pantalla de login")].id;
  const docs = created[seedTasks.findIndex((t) => t.title === "Documentar API")].id;
  pairs.push({ taskId: login, userId: sofia.id });
  if (pairs.length) await db.insert(schema.taskAssignees).values(pairs);
  // reparto de subtareas + estimaciones
  const loginSubs = await db.select().from(schema.subtasks).where(eq(schema.subtasks.taskId, login));
  const plan: Record<string, [string, number]> = {
    "Escribir el formulario": [luis.id, 3],
    "Conectar con la base de datos": [luis.id, 2],
    "Esquema de seguridad (hash + sesión)": [sofia.id, 4],
    "Pruebas de inicio de sesión": [sofia.id, 2],
  };
  for (const s of loginSubs) {
    const [who, h] = plan[s.title] ?? [null, null];
    await db.update(schema.subtasks).set({ assigneeId: who, estimateHours: h }).where(eq(schema.subtasks.id, s.id));
  }
  // «Documentar API» espera a que la pantalla de login esté hecha (sin responsable aún)
  await db.insert(schema.taskDependencies).values({ taskId: docs, dependsOnId: login });

  // Proyectos: «General» (historial) y «Portal de clientes» (las 5 tareas de ejemplo) con un sprint en curso
  const carlos = (await db.select({ id: users.id }).from(users).where(eq(users.email, "carlos@equipo.dev")))[0];
  const [general, portal] = await db
    .insert(schema.projects)
    .values([
      { name: "General", description: "Proyecto por defecto", color: "#64748b", createdById: ana.id },
      { name: "Portal de clientes", description: "Nueva web donde los clientes consultan sus pedidos.", color: "#4f46e5", targetDate: isoDay(30), createdById: ana.id },
    ])
    .returning();
  await db.insert(schema.appMeta).values({ key: "default_project", value: general.id }).onConflictDoNothing();
  await db.insert(schema.projectMembers).values([
    ...[ana, luis, sofia].map((u) => ({ projectId: general.id, userId: u.id })),
    ...[ana, carlos, luis, sofia].map((u) => ({ projectId: portal.id, userId: u.id })),
  ]);
  const [sprint1] = await db
    .insert(schema.sprints)
    .values([
      { projectId: portal.id, name: "Sprint 1", goal: "Login y base técnica listos", startDate: isoDay(-5), endDate: isoDay(8), status: "ACTIVE", startedAt: new Date(Date.now() - 5 * DAY) },
      { projectId: portal.id, name: "Sprint 2", goal: "", startDate: isoDay(9), endDate: isoDay(22) },
    ])
    .returning();
  await db.update(tasks).set({ projectId: general.id });
  for (const [i, t] of created.entries()) {
    // se crearon al planear el sprint (hace 6 días)
    await db
      .update(tasks)
      .set({ projectId: portal.id, sprintId: seedTasks[i].title === "Documentar API" ? null : sprint1.id, createdAt: new Date(Date.now() - 6 * DAY) })
      .where(eq(tasks.id, t.id));
    await db.update(activities).set({ createdAt: new Date(Date.now() - 6 * DAY) }).where(eq(activities.taskId, t.id));
  }
  // fechas de inicio y fin para el cronograma
  const plan2: Record<string, [number, number]> = {
    "Definir alcance del MVP": [-10, -3],
    "Diseñar modelo de datos": [-4, 1],
    "Configurar CI/CD": [-3, -1],
    "Pantalla de login": [0, 5],
    "Documentar API": [6, 9],
  };
  for (const [i, t] of created.entries()) {
    const d = plan2[seedTasks[i].title];
    if (d) await db.update(tasks).set({ startDate: isoDay(d[0]), dueDate: isoDay(d[1]) }).where(eq(tasks.id, t.id));
  }
  // un filtro compartido de ejemplo
  await db.insert(schema.savedFilters).values({
    userId: ana.id,
    name: "Urgentes y altas",
    shared: true,
    payload: JSON.stringify({ projectId: "", sprint: "all", filters: { assigneeId: "", priority: "URGENT", q: "", mine: false, tagId: "", due: "" } }),
  });

  // Plantilla y tarea recurrente de ejemplo
  await db.insert(schema.taskTemplates).values({
    name: "Nueva funcionalidad",
    createdById: ana.id,
    payload: JSON.stringify({
      title: "",
      description: "## Objetivo\n\n## Criterios de aceptación\n- [ ] ",
      priority: "MEDIUM",
      size: "M",
      assigneeIds: [],
      tagIds: [],
      subtasks: [
        { title: "Diseño / alcance", description: "", assigneeId: null, estimateHours: 2 },
        { title: "Implementación", description: "", assigneeId: null, estimateHours: 6 },
        { title: "Pruebas", description: "", assigneeId: null, estimateHours: 2 },
        { title: "Documentación", description: "", assigneeId: null, estimateHours: 1 },
      ],
    }),
  });
  const nextMonday = new Date();
  nextMonday.setHours(0, 0, 0, 0);
  nextMonday.setDate(nextMonday.getDate() + (((1 - nextMonday.getDay() + 7) % 7) || 7));
  await db.insert(schema.recurringRules).values({
    name: "Reporte semanal",
    frequency: "WEEKLY",
    weekday: 1,
    dueInDays: 2,
    nextRunAt: nextMonday,
    createdById: ana.id,
    payload: JSON.stringify({
      title: "Reporte semanal",
      projectId: portal.id,
      description: "Resumen de avances, bloqueos y próximos pasos.",
      priority: "MEDIUM",
      size: "S",
      assigneeIds: [luis.id, sofia.id],
      tagIds: [],
      subtasks: [
        { title: "Avances de backend", description: "", assigneeId: luis.id, estimateHours: 0.5 },
        { title: "Avances de infraestructura", description: "", assigneeId: sofia.id, estimateHours: 0.5 },
      ],
    }),
  });

  console.log(`Seed listo: 4 usuarios, ${5 + history} tareas (incluye ${history} de historial para Métricas).`);
  console.log(`Cuentas demo (contraseña "${DEMO_PASSWORD}"):`);
  console.log("  Admin:   ana@equipo.dev");
  console.log("  Líder:   carlos@equipo.dev (solo ve «Portal de clientes»)");
  console.log("  Miembro: luis@equipo.dev, sofia@equipo.dev");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
