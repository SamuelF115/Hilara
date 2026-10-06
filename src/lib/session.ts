import "server-only";
import { redirect } from "next/navigation";
import { isAdminRole, isLeaderRole } from "./constants";
import { getSessionUser, hasAnyAccount, type SessionUser } from "./auth";

export const homeFor = (u: Pick<SessionUser, "role">) => (isLeaderRole(u.role) ? "/" : "/mis-tareas");

/** Para páginas: exige sesión (y rol) o redirige. */
export async function requirePageUser(
  opts: { role?: "LEADER" | "ADMIN"; allowPendingPassword?: boolean } = {},
): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect((await hasAnyAccount()) ? "/login" : "/setup");
  if (user.mustChangePassword && !opts.allowPendingPassword) redirect("/cambiar-clave");
  if (opts.role === "LEADER" && !isLeaderRole(user.role)) redirect("/mis-tareas");
  if (opts.role === "ADMIN" && !isAdminRole(user.role)) redirect(homeFor(user));
  return user;
}
