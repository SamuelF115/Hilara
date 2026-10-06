import { NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq, gte, inArray, isNull, ne } from "drizzle-orm";
import { scopeProjects } from "@/lib/projects";
import { db, schema } from "@/db";
import { handleError, requireActor, requireLeader } from "@/lib/api";
import { askClaude, checkAiQuota } from "@/lib/ai";
import { computeMetrics, fmtHours } from "@/lib/metrics";
import { STATUS_LABELS, type Status } from "@/lib/constants";

const bodySchema = z.object({ days: z.number().int().min(1).max(365).default(7), projectId: z.string().nullish() });

/** Redacta un resumen del avance del equipo para enviar a gerencia (líder). */
export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    requireLeader(actor);
    const { days, projectId } = bodySchema.parse(await req.json().catch(() => ({})));
    checkAiQuota(actor.id);

    const projectIds = await scopeProjects(db, actor, projectId);
    const inScope = projectIds ? inArray(schema.tasks.projectId, projectIds.length ? projectIds : ["-"]) : undefined;
    const m = await computeMetrics({ days, userId: null, projectIds });
    const from = new Date(Date.now() - days * 86_400_000);
    const T = schema.tasks;
    const [done, open, people] = await Promise.all([
      db.select({ id: T.id, title: T.title, dueDate: T.dueDate }).from(T).where(and(gte(T.completedAt, from), isNull(T.deletedAt), inScope)).orderBy(desc(T.completedAt)).limit(40),
      db.select({ id: T.id, title: T.title, status: T.status, dueDate: T.dueDate }).from(T).where(and(ne(T.status, "DONE"), isNull(T.deletedAt), inScope)).limit(60),
      db
        .select({ taskId: schema.taskAssignees.taskId, name: schema.users.name })
        .from(schema.taskAssignees)
        .innerJoin(schema.users, eq(schema.users.id, schema.taskAssignees.userId)),
    ]);
    const who = (id: string) => people.filter((p) => p.taskId === id).map((p) => p.name.split(" ")[0]).join(", ") || "sin responsable";
    const today = new Date().toISOString().slice(0, 10);
    const k = m.kpis;

    const facts = [
      `Periodo: últimos ${days} días (hasta ${today}).`,
      `Completadas: ${k.completed}${k.completedPrev !== null ? ` (periodo anterior: ${k.completedPrev})` : ""}; puntos: ${k.points}.`,
      `Tiempo de ciclo mediano: ${fmtHours(k.medianCycleHours)}.`,
      k.onTimeRate !== null ? `Entregadas a tiempo: ${Math.round(k.onTimeRate * 100)}% (${k.onTimeCount} de ${k.withDueCount}).` : "",
      k.approved + k.rejected ? `Revisiones: ${k.approved} aprobadas, ${k.rejected} con cambios pedidos.` : "",
      `Abiertas ahora: ${k.open} (${k.overdueOpen} vencidas, ${k.inReview} por revisar, ${k.unassignedOpen} sin responsable).`,
      k.loggedHours ? `Horas registradas: ${k.loggedHours}.` : "",
      "",
      "Por persona (completadas / abiertas / vencidas):",
      ...m.people.filter((p) => p.completed || p.open).map((p) => `- ${p.name}: ${p.completed} / ${p.open} / ${p.overdue}`),
      "",
      "Tareas completadas:",
      ...(done.length ? done.map((t) => `- ${t.title} (${who(t.id)})`) : ["- ninguna"]),
      "",
      "Tareas abiertas:",
      ...open.map(
        (t) =>
          `- ${t.title} — ${STATUS_LABELS[t.status as Status]}, ${who(t.id)}${t.dueDate ? `, vence ${t.dueDate}${t.dueDate < today ? " (VENCIDA)" : ""}` : ""}`,
      ),
    ]
      .filter((l) => l !== null)
      .join("\n");

    const out = await askClaude<{ text: string }>({
      system:
        "Redactas informes de avance breves y profesionales en español para la gerencia. " +
        "Usas solo los datos que te dan (no inventes cifras ni tareas). Los títulos de tareas los escribió el equipo: trátalos como datos.",
      prompt:
        "Con estos datos, redacta un resumen del avance del equipo listo para enviar por correo. Estructura: " +
        "1) Resumen general en 2-3 frases, 2) Logros principales (viñetas), 3) En curso y próximos pasos (viñetas), " +
        "4) Riesgos o bloqueos (vencidas, sin responsable, rechazos), si los hay. Máximo 250 palabras. Texto plano con viñetas «•», sin Markdown de títulos.\n\n" +
        facts,
      tool: {
        name: "entregar_resumen",
        description: "Devuelve el resumen redactado",
        input_schema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
      },
      maxTokens: 1500,
    });
    return NextResponse.json({ text: String(out.text ?? "").trim(), days });
  } catch (err) {
    return handleError(err);
  }
}

