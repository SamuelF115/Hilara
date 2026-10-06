import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { db, schema } from "@/db";

const { users, sessions } = schema;

export { hashPassword, verifyPassword, generateTempPassword, PASSWORD_MIN } from "./password";

// ─── Sesiones ────────────────────────────────────────────────────────────────

export const SESSION_COOKIE = "tt_session";
const SESSION_DAYS = 7;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Crea la sesión y pone la cookie. Solo en Route Handlers / Server Actions. */
export async function createSession(userId: string, meta: { userAgent?: string | null; ip?: string | null } = {}) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_MS);
  await db.insert(sessions).values({
    id: hashToken(token),
    userId,
    expiresAt,
    userAgent: meta.userAgent?.slice(0, 300) ?? null,
    ip: meta.ip ?? null,
    lastSeenAt: new Date(),
  });
  // limpieza oportunista de sesiones caducadas
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));

  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.id, hashToken(token)));
  jar.delete(SESSION_COOKIE);
}

/** Id (hash) de la sesión de esta petición, o null. */
export async function currentSessionId() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? hashToken(token) : null;
}

/** Cierra todas las sesiones de un usuario (opcionalmente menos la actual). */
export async function destroyUserSessions(userId: string, exceptCurrent = false) {
  if (!exceptCurrent) {
    await db.delete(sessions).where(eq(sessions.userId, userId));
    return;
  }
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const current = token ? hashToken(token) : "";
  const all = await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, userId));
  for (const s of all) if (s.id !== current) await db.delete(sessions).where(eq(sessions.id, s.id));
}

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  color: string;
  role: "ADMIN" | "LEADER" | "MEMBER";
  mustChangePassword: boolean;
  avatarUpdatedAt: string | null;
  onboardedAt: string | null;
};

/** Usuario de la sesión actual (o null). Válido en Server Components y Route Handlers. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const row = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      color: users.color,
      avatarUpdatedAt: users.avatarUpdatedAt,
      onboardedAt: users.onboardedAt,
      sessionId: sessions.id,
      lastSeenAt: sessions.lastSeenAt,
      role: users.role,
      mustChangePassword: users.mustChangePassword,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.id, hashToken(token)), gt(sessions.expiresAt, new Date()), isNull(users.disabledAt)))
    .get();
  if (!row) return null;
  // última actividad de la sesión (como mucho una escritura cada 5 minutos)
  if (!row.lastSeenAt || Date.now() - row.lastSeenAt.getTime() > 5 * 60_000) {
    await db.update(sessions).set({ lastSeenAt: new Date() }).where(eq(sessions.id, row.sessionId)).catch(() => {});
  }
  const { sessionId: _s, lastSeenAt: _l, ...user } = row;
  return {
    ...user,
    role: user.role === "ADMIN" ? "ADMIN" : user.role === "LEADER" ? "LEADER" : "MEMBER",
    avatarUpdatedAt: user.avatarUpdatedAt?.toISOString() ?? null,
    onboardedAt: user.onboardedAt?.toISOString() ?? null,
  };
}

/** ¿Ya existe alguna cuenta con contraseña? Si no, la app muestra /setup. */
export async function hasAnyAccount() {
  const row = await db.query.users.findFirst({
    where: (u, { isNotNull }) => isNotNull(u.passwordHash),
    columns: { id: true },
  });
  return !!row;
}

// ─── Límite de intentos de login (en memoria, por IP + email) ────────────────

const attempts = new Map<string, { count: number; first: number }>();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_IP_EMAIL = 5;
/** Tope por email sin importar la IP (evita saltarse el límite rotando IPs / cabeceras). */
const MAX_PER_EMAIL = 10;

function over(key: string, max: number) {
  const a = attempts.get(key);
  if (!a) return false;
  if (Date.now() - a.first > WINDOW_MS) {
    attempts.delete(key);
    return false;
  }
  return a.count >= max;
}

function bump(key: string) {
  const a = attempts.get(key);
  if (!a || Date.now() - a.first > WINDOW_MS) attempts.set(key, { count: 1, first: Date.now() });
  else a.count++;
}

export function loginRateLimited(ip: string, email: string) {
  return over(`${ip}|${email}`, MAX_PER_IP_EMAIL) || over(`*|${email}`, MAX_PER_EMAIL);
}

export function registerFailedLogin(ip: string, email: string) {
  bump(`${ip}|${email}`);
  bump(`*|${email}`);
}

export function clearFailedLogins(ip: string, email: string) {
  attempts.delete(`${ip}|${email}`);
  attempts.delete(`*|${email}`);
}
