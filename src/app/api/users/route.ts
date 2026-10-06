import { NextResponse } from "next/server";
import { and, asc, count, eq, isNull, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, isLeader, requireActor, requireAdmin, userSchema } from "@/lib/api";
import { generateTempPassword, hashPassword } from "@/lib/auth";
import { ROLE_LABELS, USER_COLORS, type Role } from "@/lib/constants";
import { audit } from "@/lib/audit";
import { defaultProjectId, ensureProjectMembers } from "@/lib/projects";
import { mailConfig } from "@/lib/mail";
import { sendInviteEmail } from "@/lib/resets";

const { users, tasks } = schema;

export async function GET(req: Request) {
  try {
    const actor = await requireActor(req);
    const [list, active] = await Promise.all([
      db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          color: users.color,
          avatarUpdatedAt: users.avatarUpdatedAt,
          role: users.role,
          weeklyHours: users.weeklyHours,
          mustChangePassword: users.mustChangePassword,
          lastLoginAt: users.lastLoginAt,
          disabledAt: users.disabledAt,
          // solo un booleano: el hash nunca sale del servidor
          hasPassword: sql<number>`${users.passwordHash} is not null`.mapWith(Boolean),
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(asc(users.name)),
      db
        .select({ assigneeId: schema.taskAssignees.userId, n: count() })
        .from(schema.taskAssignees)
        .innerJoin(tasks, eq(tasks.id, schema.taskAssignees.taskId))
        .where(and(ne(tasks.status, "DONE"), isNull(tasks.deletedAt)))
        .groupBy(schema.taskAssignees.userId),
    ]);
    const map = new Map(active.map((a) => [a.assigneeId, a.n]));

    // Miembros: solo datos básicos (nombre/color para avatares)
    if (!isLeader(actor)) {
      return NextResponse.json(
        list.map(({ id, name, color, role, disabledAt, avatarUpdatedAt }) => ({ id, name, color, role, disabledAt, avatarUpdatedAt, email: "" })),
      );
    }
    return NextResponse.json(list.map((u) => ({ ...u, _count: { assignedTasks: map.get(u.id) ?? 0 } })));
  } catch (err) {
    return handleError(err);
  }
}

/** Alta de usuario por un líder: se genera una contraseña temporal que se muestra UNA vez. */
export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    requireAdmin(actor);
    const data = userSchema.parse(await req.json());
    const [{ n }] = await db.select({ n: count() }).from(users);
    const tempPassword = generateTempPassword();
    const [user] = await db
      .insert(users)
      .values({
        ...data,
        color: data.color ?? USER_COLORS[n % USER_COLORS.length],
        role: data.role ?? "MEMBER",
        passwordHash: await hashPassword(tempPassword),
        mustChangePassword: true,
      })
      .returning({ id: users.id, name: users.name, email: users.email, role: users.role, color: users.color });
    // todo el equipo está en «General»
    await ensureProjectMembers(db, await defaultProjectId(), [user.id]);
    // con correo configurado: invitación con enlace para crear su contraseña
    const invited = mailConfig().enabled;
    if (invited) await sendInviteEmail(db, user, actor.name);
    await audit({
      actor,
      action: "USER_CREATED",
      target: { type: "user", id: user.id },
      req,
      summary: `agregó a ${user.name} (${user.email}) como ${ROLE_LABELS[user.role as Role] ?? user.role}`,
    });
    return NextResponse.json({ user, tempPassword, invited }, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}
