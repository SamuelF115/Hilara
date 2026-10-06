import "server-only";
import { and, eq, isNotNull, isNull, lte, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { appUrl, enqueueMail, parsePrefs } from "./mail";
import { esc, fmtDay, h2, layout, p, plain, taskList } from "./emailTemplates";
import { addDaysYmd } from "./clock";
import { publish } from "./live";
import { isAdminRole, isLeaderRole } from "./constants";

const T = schema.tasks;
const U = schema.users;
const TA = schema.taskAssignees;

const homeOf = (role: string) => (isLeaderRole(role) ? "/" : "/mis-tareas");
const taskUrl = (role: string, id: string) => appUrl(`${homeOf(role)}?task=${encodeURIComponent(id)}`);

async function activeUsers() {
  return db
    .select({ id: U.id, name: U.name, email: U.email, role: U.role, emailPrefs: U.emailPrefs })
    .from(U)
    .where(isNull(U.disabledAt));
}

// ─── Recordatorio diario de vencimientos ─────────────────────────────────────

/**
 * 7 a. m.: a cada persona, sus tareas que vencen mañana, hoy y las que se vencieron ayer.
 * Campana: «vence hoy» / «vence mañana». Correo: uno solo con todo junto (si lo tiene activado).
 */
export async function runDueReminders(today: string) {
  const tomorrow = addDaysYmd(today, 1);
  const yesterday = addDaysYmd(today, -1);
  const rows = await db
    .select({ userId: TA.userId, id: T.id, title: T.title, dueDate: T.dueDate, project: schema.projects.name })
    .from(TA)
    .innerJoin(T, eq(T.id, TA.taskId))
    .leftJoin(schema.projects, eq(schema.projects.id, T.projectId))
    .where(and(isNull(T.deletedAt), ne(T.status, "DONE"), isNotNull(T.dueDate), lte(T.dueDate, tomorrow)));
  const people = new Map((await activeUsers()).map((u) => [u.id, u]));
  const byUser = new Map<string, typeof rows>();
  for (const r of rows) if (people.has(r.userId)) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);

  let notified = 0;
  let emails = 0;
  for (const [userId, list] of byUser) {
    const u = people.get(userId)!;
    const dueTomorrow = list.filter((t) => t.dueDate === tomorrow);
    const dueToday = list.filter((t) => t.dueDate === today);
    const newlyOverdue = list.filter((t) => t.dueDate === yesterday);
    const olderOverdue = list.filter((t) => t.dueDate! < yesterday);

    const bell = [
      ...dueToday.map((t) => ({ userId, taskId: t.id, type: "DUE", actorId: null, message: `«${t.title}» vence hoy` })),
      ...dueTomorrow.map((t) => ({ userId, taskId: t.id, type: "DUE", actorId: null, message: `«${t.title}» vence mañana` })),
      ...newlyOverdue.map((t) => ({ userId, taskId: t.id, type: "DUE", actorId: null, message: `«${t.title}» se venció ayer` })),
    ];
    if (bell.length) {
      await db.insert(schema.notifications).values(bell);
      publish({ kind: "notifications", userIds: [userId] });
      notified += bell.length;
    }

    if (!parsePrefs(u.emailPrefs).reminders) continue;
    if (!dueToday.length && !dueTomorrow.length && !newlyOverdue.length) continue;
    const item = (t: (typeof list)[number], meta: string, tone?: "bad" | "warn") => ({
      title: t.title,
      url: taskUrl(u.role, t.id),
      meta: t.project ? `${meta} · ${t.project}` : meta,
      tone,
    });
    const parts: string[] = [];
    const txt: string[] = [];
    if (dueToday.length) {
      parts.push(h2(`Vencen hoy (${dueToday.length})`), taskList(dueToday.map((t) => item(t, "hoy", "warn"))));
      txt.push("VENCEN HOY:", ...dueToday.map((t) => `- ${t.title}`), "");
    }
    if (dueTomorrow.length) {
      parts.push(h2(`Vencen mañana (${dueTomorrow.length})`), taskList(dueTomorrow.map((t) => item(t, "mañana"))));
      txt.push("VENCEN MAÑANA:", ...dueTomorrow.map((t) => `- ${t.title}`), "");
    }
    if (newlyOverdue.length) {
      parts.push(h2(`Se vencieron ayer (${newlyOverdue.length})`), taskList(newlyOverdue.map((t) => item(t, `venció ${fmtDay(t.dueDate!)}`, "bad"))));
      txt.push("SE VENCIERON AYER:", ...newlyOverdue.map((t) => `- ${t.title}`), "");
    }
    if (olderOverdue.length) {
      const msg = `Además tienes ${olderOverdue.length} ${olderOverdue.length === 1 ? "tarea vencida" : "tareas vencidas"} desde antes.`;
      parts.push(p(`<span style="color:#b91c1c">${esc(msg)}</span>`));
      txt.push(msg);
    }
    const n = dueToday.length + dueTomorrow.length;
    const subject = dueToday.length
      ? `Hoy vence${dueToday.length > 1 ? "n" : ""} ${dueToday.length === 1 ? `«${dueToday[0].title}»` : `${dueToday.length} tareas`}`
      : n
        ? `Mañana vence${dueTomorrow.length > 1 ? "n" : ""} ${dueTomorrow.length === 1 ? `«${dueTomorrow[0].title}»` : `${dueTomorrow.length} tareas`}`
        : `Se venció ${newlyOverdue.length === 1 ? `«${newlyOverdue[0].title}»` : `${newlyOverdue.length} tareas`}`;
    const url = appUrl(homeOf(u.role));
    await enqueueMail(db, {
      to: u.email,
      toUserId: u.id,
      kind: "reminders",
      subject: subject.slice(0, 180),
      html: layout({ title: `Buenos días, ${u.name.split(" ")[0]}`, intro: "Esto es lo que tienes con fecha cerca:", body: parts.join(""), cta: { label: "Ver mis tareas", url } }),
      text: plain([`Buenos días, ${u.name.split(" ")[0]}.`, "", ...txt, "", `Ver mis tareas: ${url}`]),
    });
    emails++;
  }
  return { notified, emails };
}

// ─── Resumen semanal (lunes) ────────────────────────────────────────────────

export async function runWeeklySummary(today: string) {
  const since = new Date(Date.now() - 7 * 86_400_000);
  const weekEnd = addDaysYmd(today, 6);
  const people = (await activeUsers()).filter((u) => parsePrefs(u.emailPrefs).weekly);
  if (!people.length) return { emails: 0 };

  const projects = await db.select().from(schema.projects).where(isNull(schema.projects.archivedAt));
  const members = await db.select().from(schema.projectMembers);
  const tasks = await db
    .select({ id: T.id, title: T.title, status: T.status, dueDate: T.dueDate, projectId: T.projectId, sprintId: T.sprintId, createdAt: T.createdAt, completedAt: T.completedAt })
    .from(T)
    .where(isNull(T.deletedAt));
  const assignees = await db.select().from(TA);
  const sprints = await db.select().from(schema.sprints).where(eq(schema.sprints.status, "ACTIVE"));
  const mine = (uid: string) => new Set(assignees.filter((a) => a.userId === uid).map((a) => a.taskId));

  let emails = 0;
  for (const u of people) {
    const url = appUrl(homeOf(u.role));
    const parts: string[] = [];
    const txt: string[] = [];
    let anything = false;

    if (isLeaderRole(u.role)) {
      const visible = isAdminRole(u.role)
        ? projects
        : projects.filter((pr) => members.some((m) => m.projectId === pr.id && m.userId === u.id));
      for (const pr of visible) {
        const list = tasks.filter((t) => t.projectId === pr.id);
        const done = list.filter((t) => t.completedAt && t.completedAt >= since);
        const created = list.filter((t) => t.createdAt >= since);
        const open = list.filter((t) => t.status !== "DONE");
        const overdue = open.filter((t) => t.dueDate && t.dueDate < today);
        const review = open.filter((t) => t.status === "REVIEW");
        if (!done.length && !created.length && !open.length) continue;
        anything = true;
        const sp = sprints.find((s) => s.projectId === pr.id);
        const spTasks = sp ? list.filter((t) => t.sprintId === sp.id) : [];
        const pl = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
        const facts = [
          pl(done.length, "completada", "completadas"),
          pl(created.length, "nueva", "nuevas"),
          pl(open.length, "abierta", "abiertas"),
          overdue.length ? pl(overdue.length, "vencida", "vencidas") : null,
          review.length ? `${review.length} por revisar` : null,
        ].filter(Boolean);
        parts.push(
          h2(pr.name),
          p(esc(facts.join(" · "))),
          sp
            ? p(
                `<span style="color:#4338ca">▶ ${esc(sp.name)}: ${spTasks.filter((t) => t.status === "DONE").length} de ${spTasks.length} hechas · termina el ${esc(fmtDay(sp.endDate))}</span>`,
              )
            : "",
          done.length ? taskList(done.slice(0, 6).map((t) => ({ title: t.title, url: taskUrl(u.role, t.id), meta: "✓ hecha", tone: "ok" as const }))) : "",
          overdue.length
            ? taskList(overdue.slice(0, 5).map((t) => ({ title: t.title, url: taskUrl(u.role, t.id), meta: `venció ${fmtDay(t.dueDate!)}`, tone: "bad" as const })))
            : "",
        );
        txt.push(`== ${pr.name} ==`, facts.join(" · "), sp ? `Sprint en curso: ${sp.name}` : "", "");
      }
    }

    // lo personal (todos)
    const own = mine(u.id);
    const ownTasks = tasks.filter((t) => own.has(t.id));
    const doneMine = ownTasks.filter((t) => t.completedAt && t.completedAt >= since);
    const dueWeek = ownTasks.filter((t) => t.status !== "DONE" && t.dueDate && t.dueDate >= today && t.dueDate <= weekEnd);
    const overdueMine = ownTasks.filter((t) => t.status !== "DONE" && t.dueDate && t.dueDate < today);
    const waiting = ownTasks.filter((t) => t.status === "REVIEW");
    if (doneMine.length || dueWeek.length || overdueMine.length || waiting.length) {
      anything = true;
      parts.push(h2(isLeaderRole(u.role) ? "Tus tareas" : "Tu semana"));
      if (doneMine.length) parts.push(p(`✓ La semana pasada completaste <strong>${doneMine.length}</strong> ${doneMine.length === 1 ? "tarea" : "tareas"}.`));
      if (dueWeek.length)
        parts.push(p("Vencen esta semana:"), taskList(dueWeek.map((t) => ({ title: t.title, url: taskUrl(u.role, t.id), meta: fmtDay(t.dueDate!) }))));
      if (overdueMine.length)
        parts.push(
          p("Vencidas:"),
          taskList(overdueMine.slice(0, 8).map((t) => ({ title: t.title, url: taskUrl(u.role, t.id), meta: `venció ${fmtDay(t.dueDate!)}`, tone: "bad" as const }))),
        );
      if (waiting.length) parts.push(p(`${waiting.length} ${waiting.length === 1 ? "tarea espera" : "tareas esperan"} la revisión del líder.`));
      txt.push(
        `Completaste ${doneMine.length} la semana pasada.`,
        ...(dueWeek.length ? ["Vencen esta semana:", ...dueWeek.map((t) => `- ${t.title} (${fmtDay(t.dueDate!)})`)] : []),
        ...(overdueMine.length ? ["Vencidas:", ...overdueMine.map((t) => `- ${t.title}`)] : []),
      );
    }
    if (!anything) continue;

    await enqueueMail(db, {
      to: u.email,
      toUserId: u.id,
      kind: "weekly",
      subject: `Resumen semanal · ${fmtDay(addDaysYmd(today, -7))} – ${fmtDay(addDaysYmd(today, -1))}`,
      html: layout({ title: `Resumen de la semana`, intro: `Hola ${esc(u.name.split(" ")[0])}, así va el trabajo:`, body: parts.join(""), cta: { label: "Abrir Team Tasks", url } }),
      text: plain([`Hola ${u.name.split(" ")[0]}, así va el trabajo:`, "", ...txt, "", `Abrir Team Tasks: ${url}`]),
    });
    emails++;
  }
  return { emails };
}

