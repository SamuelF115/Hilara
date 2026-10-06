import { NextResponse } from "next/server";
import { and, asc, count, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, HttpError, projectSchema, publicUser, requireActor, requireLeader } from "@/lib/api";
import { projectsChanged } from "@/lib/live";
import { audit } from "@/lib/audit";
import { isAdminRole, isLeaderRole, USER_COLORS } from "@/lib/constants";
import { defaultProjectId, ensureProjectMembers, validUserIds } from "@/lib/projects";
import { sprintStats } from "@/lib/sprints";

const P = schema.projects;
const T = schema.tasks;

/**
 * Proyectos que ve quien consulta (administrador: todos; los demás: de los que es miembro).
 * ?archived=1 incluye los archivados.
 */
export async function GET(req: Request) {
  try {
    const actor = await requireActor(req);
    const def = await defaultProjectId();
    const withArchived = new URL(req.url).searchParams.get("archived") === "1";
    const admin = isAdminRole(actor.role);
    const mineIds = (
      await db.select({ id: schema.projectMembers.projectId }).from(schema.projectMembers).where(eq(schema.projectMembers.userId, actor.id))
    ).map((r) => r.id);
    const rows = await db.query.projects.findMany({
      where: and(admin ? undefined : inArray(P.id, mineIds.concat("-")), withArchived ? undefined : isNull(P.archivedAt)),
      with: {
        members: { with: { user: publicUser } },
        sprints: { orderBy: (s, { asc }) => [asc(s.startDate)] },
      },
      orderBy: [asc(P.name)],
    });
    const ids = rows.map((r) => r.id);
    const counts = ids.length
      ? await db
          .select({ projectId: T.projectId, status: T.status })
          .from(T)
          .where(and(inArray(T.projectId, ids), isNull(T.deletedAt)))
      : [];
    const stats = await sprintStats(
      db,
      rows.flatMap((r) => r.sprints.filter((s) => s.status !== "CLOSED").map((s) => s.id)),
    );
    const leader = isLeaderRole(actor.role);
    const out = rows.map((p) => {
      const mine = counts.filter((c) => c.projectId === p.id);
      const member = mineIds.includes(p.id);
      return {
        id: p.id,
        name: p.name,
        color: p.color,
        description: p.description,
        targetDate: p.targetDate,
        archivedAt: p.archivedAt,
        createdAt: p.createdAt,
        isDefault: p.id === def,
        isMember: member,
        canManage: admin || (leader && member),
        members: p.members.map((m) => m.user).sort((a, b) => a.name.localeCompare(b.name)),
        counts: {
          total: mine.length,
          done: mine.filter((c) => c.status === "DONE").length,
          open: mine.filter((c) => c.status !== "DONE").length,
        },
        sprints: p.sprints.map((s) => ({
          id: s.id,
          name: s.name,
          goal: s.goal,
          status: s.status,
          startDate: s.startDate,
          endDate: s.endDate,
          startedAt: s.startedAt,
          closedAt: s.closedAt,
          stats: stats.get(s.id) ?? null,
          report: s.report ? JSON.parse(s.report) : null,
        })),
      };
    });
    // «General» primero
    out.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
    return NextResponse.json(out);
  } catch (err) {
    return handleError(err);
  }
}

/** Crear proyecto (líder). Quien lo crea queda como miembro. */
export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    requireLeader(actor);
    const data = projectSchema.parse(await req.json());
    const project = await db.transaction(async (tx) => {
      const dup = await tx.select({ id: P.id }).from(P).where(and(eq(P.name, data.name), isNull(P.archivedAt))).get();
      if (dup) throw new HttpError(409, `Ya existe un proyecto llamado «${data.name}»`);
      const [{ n }] = await tx.select({ n: count() }).from(P);
      const [p] = await tx
        .insert(P)
        .values({
          name: data.name,
          color: data.color ?? USER_COLORS[n % USER_COLORS.length],
          description: data.description ?? "",
          targetDate: data.targetDate ?? null,
          createdById: actor.id,
        })
        .returning();
      const valid = await validUserIds(tx, data.memberIds ?? []);
      await ensureProjectMembers(tx, p.id, [actor.id, ...valid]);
      return p;
    });
    await audit({ actor, action: "PROJECT_CREATED", target: { type: "project", id: project.id }, req, summary: `creó el proyecto «${project.name}»` });
    projectsChanged(project.id, actor.id);
    return NextResponse.json(project, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}
