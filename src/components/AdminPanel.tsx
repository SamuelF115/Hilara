"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ROLES, ROLE_HELP, ROLE_LABELS, isAdminRole, type Role } from "@/lib/constants";
import { api, isOverdue, timeAgo } from "@/lib/client";
import type { Task, User } from "@/lib/types";
import { Avatar } from "./Avatar";
import { Modal, inputCls, labelCls } from "./Modal";
import { MailAdmin } from "./MailAdmin";
import { BackupAdmin } from "./BackupAdmin";
import { AuditLog, ErrorMonitor, RecurringManager, TagManager, TemplateManager, TrashManager } from "./AdminExtras";

type Editing = { mode: "new" } | { mode: "edit"; user: User };
type Secret = { title: string; name: string; email: string; password: string; invited?: boolean };

export function AdminPanel({ me }: { me: User }) {
  const admin = isAdminRole(me.role);
  const [users, setUsers] = useState<User[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [secret, setSecret] = useState<Secret | null>(null);

  const load = useCallback(async () => {
    try {
      const [u, t] = await Promise.all([api<User[]>("/api/users"), api<Task[]>("/api/tasks")]);
      setUsers(u);
      setTasks(t);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const open = tasks.filter((t) => t.status !== "DONE");
  const summary = {
    open: open.length,
    overdue: open.filter((t) => isOverdue(t.dueDate, t.status)).length,
    unassigned: open.filter((t) => !t.assignees.length).length,
    review: tasks.filter((t) => t.status === "REVIEW").length,
  };

  const workload = useMemo(() => {
    const rows = users.filter((u) => !u.disabledAt).map((u) => {
      const mine = open.filter((t) => t.assignees.some((a) => a.id === u.id));
      return {
        user: u,
        open: mine.length,
        overdue: mine.filter((t) => isOverdue(t.dueDate, t.status)).length,
        inProgress: mine.filter((t) => t.status === "IN_PROGRESS").length,
      };
    });
    return rows.sort((a, b) => b.open - a.open);
  }, [users, tasks]);
  const maxOpen = Math.max(1, ...workload.map((w) => w.open));

  async function changeRole(u: User, role: Role) {
    setError(null);
    try {
      await api(`/api/users/${u.id}`, { method: "PATCH", body: JSON.stringify({ role }) });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function resetPassword(u: User) {
    if (!window.confirm(`¿Generar una nueva contraseña temporal para ${u.name}? Se cerrarán sus sesiones abiertas.`)) return;
    setError(null);
    try {
      const { tempPassword } = await api<{ tempPassword: string }>(`/api/users/${u.id}/reset-password`, { method: "POST" });
      setSecret({ title: "Contraseña restablecida", name: u.name, email: u.email, password: tempPassword });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function setActive(u: User, active: boolean) {
    if (
      !active &&
      !window.confirm(
        `¿Desactivar a ${u.name}? No podrá entrar y se cerrarán sus sesiones. Su historial y métricas se conservan; puedes reactivarlo cuando quieras.`,
      )
    )
      return;
    setError(null);
    try {
      await api(`/api/users/${u.id}`, { method: "PATCH", body: JSON.stringify({ active }) });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function setCapacity(u: User, value: string) {
    const h = value.trim() === "" ? null : Number(value.replace(",", "."));
    if (h !== null && (isNaN(h) || h < 0 || h > 80)) return setError("La capacidad debe estar entre 0 y 80 horas por semana");
    if (h === (u.weeklyHours ?? null)) return;
    setError(null);
    try {
      await api(`/api/users/${u.id}`, { method: "PATCH", body: JSON.stringify({ weeklyHours: h }) });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function closeSessions(u: User) {
    if (!window.confirm(`¿Cerrar todas las sesiones de ${u.name}? Tendrá que volver a ingresar en todos sus dispositivos.`)) return;
    setError(null);
    try {
      const r = await api<{ closed: number }>(`/api/users/${u.id}/sessions`, { method: "DELETE" });
      window.alert(`Se cerraron ${r.closed} sesiones de ${u.name}.`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function remove(u: User) {
    if (!window.confirm(`¿Eliminar a ${u.name}? Sus tareas quedarán sin asignar. Esta acción no se puede deshacer.`)) return;
    setError(null);
    try {
      await api(`/api/users/${u.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Administración</h1>
          <p className="text-sm text-slate-500">
            {admin ? "Gestiona el equipo, los roles y el acceso." : "Equipo, capacidad, plantillas, tareas recurrentes y papelera."}
          </p>
        </div>
        {admin && (
        <button
          onClick={() => setEditing({ mode: "new" })}
          className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700"
        >
          + Agregar persona
        </button>
        )}
      </div>

      {error && (
        <div className="mb-4 flex items-center justify-between rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
          <button onClick={() => setError(null)}>✕</button>
        </div>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Tareas abiertas", value: summary.open, tone: "text-slate-900" },
          { label: "Vencidas", value: summary.overdue, tone: summary.overdue ? "text-red-600" : "text-slate-900" },
          { label: "Sin asignar", value: summary.unassigned, tone: summary.unassigned ? "text-amber-700" : "text-slate-900" },
          { label: "Por revisar", value: summary.review, tone: summary.review ? "text-indigo-700" : "text-slate-900" },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
            <p className="text-xs text-slate-500">{s.label}</p>
            <p className={`text-2xl font-semibold ${s.tone}`}>{loading ? "—" : s.value}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        {/* ─── Equipo ─── */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <header className="flex items-baseline justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="font-semibold">Equipo</h2>
            <span className="text-xs text-slate-500">{users.length} personas</span>
          </header>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-2 font-medium">Persona</th>
                  <th className="px-2 py-2 font-medium">Rol</th>
                  <th className="px-2 py-2 font-medium">Acceso</th>
                  <th className="px-2 py-2 font-medium">Último ingreso</th>
                  <th className="px-2 py-2 font-medium" title="Horas disponibles por semana (para Carga vs. capacidad)">h/sem</th>
                  {admin && <th className="px-4 py-2 text-right font-medium">Acciones</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => {
                  const isMe = u.id === me.id;
                  return (
                    <tr key={u.id} className={`hover:bg-slate-50/60 ${u.disabledAt ? "opacity-60" : ""}`}>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-3">
                          <Avatar user={u} size={30} />
                          <div className="min-w-0">
                            <p className="truncate font-medium">
                              {u.name} {isMe && <span className="text-xs font-normal text-slate-400">(tú)</span>}
                            </p>
                            <p className="truncate text-xs text-slate-500">{u.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-2.5">
                        {admin && !isMe ? (
                          <select
                            value={u.role}
                            onChange={(e) => changeRole(u, e.target.value as Role)}
                            className="rounded-md border border-slate-300 bg-white px-1.5 py-1 text-xs"
                            aria-label={`Rol de ${u.name}`}
                            title={ROLE_HELP[u.role]}
                          >
                            {ROLES.map((r) => (
                              <option key={r} value={r}>
                                {ROLE_LABELS[r]}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-xs" title={ROLE_HELP[u.role]}>
                            {ROLE_LABELS[u.role]}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2.5">
                        {u.disabledAt ? (
                          <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs text-slate-700">Desactivado</span>
                        ) : !u.hasPassword ? (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Sin acceso</span>
                        ) : u.mustChangePassword ? (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-800">Clave temporal</span>
                        ) : u.lastLoginAt ? (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">Activo</span>
                        ) : (
                          <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs text-sky-700">Aún no entra</span>
                        )}
                      </td>
                      <td className="px-2 py-2.5 text-xs text-slate-500">{u.lastLoginAt ? timeAgo(u.lastLoginAt) : "Nunca"}</td>
                      <td className="px-2 py-2.5">
                        <input
                          key={`${u.id}-${u.weeklyHours ?? ""}`}
                          defaultValue={u.weeklyHours ?? ""}
                          placeholder="40"
                          inputMode="decimal"
                          onBlur={(e) => setCapacity(u, e.target.value)}
                          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                          className="w-14 rounded border border-slate-200 bg-transparent px-1.5 py-0.5 text-xs tabular-nums hover:border-slate-300 focus:border-indigo-500 focus:outline-none"
                          aria-label={`Horas por semana de ${u.name}`}
                        />
                      </td>
                      {admin && (
                      <td className="px-4 py-2.5">
                        <div className="flex justify-end gap-3 text-xs">
                          <button onClick={() => setEditing({ mode: "edit", user: u })} className="text-slate-600 hover:underline">
                            Editar
                          </button>
                          <button onClick={() => resetPassword(u)} className="text-indigo-600 hover:underline">
                            {u.hasPassword ? "Restablecer clave" : "Dar acceso"}
                          </button>
                          {!isMe && (
                            <button onClick={() => setActive(u, !!u.disabledAt)} className="text-slate-600 hover:underline">
                              {u.disabledAt ? "Reactivar" : "Desactivar"}
                            </button>
                          )}
                          {!isMe && (
                            <button onClick={() => closeSessions(u)} className="text-slate-600 hover:underline" title="Cerrar sus sesiones abiertas en todos los dispositivos">
                              Cerrar sesiones
                            </button>
                          )}
                          {!isMe && (
                            <button onClick={() => remove(u)} className="text-red-600 hover:underline">
                              Eliminar
                            </button>
                          )}
                        </div>
                      </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* ─── Carga de trabajo ─── */}
        <section className="rounded-xl border border-slate-200 bg-white">
          <header className="border-b border-slate-100 px-4 py-3">
            <h2 className="font-semibold">Carga de trabajo</h2>
            <p className="text-xs text-slate-500">Tareas abiertas por persona</p>
          </header>
          <ul className="space-y-3 p-4">
            {workload.map((w) => (
              <li key={w.user.id}>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2">
                    <Avatar user={w.user} size={20} />
                    {w.user.name.split(" ")[0]}
                  </span>
                  <span className="text-xs text-slate-500">
                    {w.open} abiertas
                    {w.overdue > 0 && <span className="ml-1 font-medium text-red-600">· {w.overdue} vencidas</span>}
                  </span>
                </div>
                <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full bg-indigo-500"
                    style={{ width: `${((w.open - w.overdue) / maxOpen) * 100}%` }}
                    title={`${w.open - w.overdue} al día`}
                  />
                  <div
                    className="h-full bg-red-500"
                    style={{ width: `${(w.overdue / maxOpen) * 100}%` }}
                    title={`${w.overdue} vencidas`}
                  />
                </div>
              </li>
            ))}
            {summary.unassigned > 0 && (
              <li className="pt-1 text-xs text-amber-700">{summary.unassigned} {summary.unassigned === 1 ? "tarea abierta" : "tareas abiertas"} sin responsable.</li>
            )}
          </ul>
        </section>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <RecurringManager />
        <TemplateManager />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[360px_1fr]">
        <TagManager />
        <TrashManager admin={admin} />
      </div>

      {admin && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_1fr]">
          <AuditLog />
          <ErrorMonitor />
        </div>
      )}
      {admin && (
        <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_420px]">
          <MailAdmin />
          <BackupAdmin />
        </div>
      )}

      {editing && (
        <UserFormModal
          editing={editing}
          onClose={() => setEditing(null)}
          onSaved={async (result) => {
            setEditing(null);
            if (result) setSecret(result);
            await load();
          }}
        />
      )}

      {secret && <SecretModal secret={secret} onClose={() => setSecret(null)} />}
    </main>
  );
}

function UserFormModal({
  editing,
  onClose,
  onSaved,
}: {
  editing: Editing;
  onClose: () => void;
  onSaved: (secret: Secret | null) => void;
}) {
  const initial = editing.mode === "edit" ? editing.user : null;
  const [name, setName] = useState(initial?.name ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");
  const [role, setRole] = useState<Role>(initial?.role ?? "MEMBER");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (editing.mode === "new") {
        const res = await api<{ user: User; tempPassword: string; invited: boolean }>("/api/users", {
          method: "POST",
          body: JSON.stringify({ name, email, role }),
        });
        onSaved({ title: "Persona agregada", name: res.user.name, email: res.user.email, password: res.tempPassword, invited: res.invited });
      } else {
        await api(`/api/users/${editing.user.id}`, { method: "PATCH", body: JSON.stringify({ name, email, role }) });
        onSaved(null);
      }
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal title={editing.mode === "new" ? "Agregar persona" : "Editar persona"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className={labelCls}>Nombre</label>
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
        </div>
        <div>
          <label className={labelCls}>Email (será su usuario)</label>
          <input className={inputCls} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div>
          <label className={labelCls}>Rol</label>
          <select className={inputCls} value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]} — {ROLE_HELP[r]}
              </option>
            ))}
          </select>
        </div>
        {editing.mode === "new" && (
          <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
            Se generará una contraseña temporal. La persona deberá cambiarla en su primer ingreso.
          </p>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm hover:bg-slate-100">
            Cancelar
          </button>
          <button
            disabled={busy}
            className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {editing.mode === "new" ? "Agregar" : "Guardar"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function SecretModal({ secret, onClose }: { secret: Secret; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const message = `Hola ${secret.name.split(" ")[0]}, ya tienes acceso a Team Tasks.\nUsuario: ${secret.email}\nContraseña temporal: ${secret.password}\nAl entrar te pedirá crear una nueva.`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Modal title={secret.title} onClose={onClose}>
      <p className="text-sm text-slate-600">
        Comparte estos datos con <strong>{secret.name}</strong> por un canal privado. <strong>No se volverán a mostrar.</strong>
      </p>
      {secret.invited && (
        <p className="mt-2 rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          ✉ También le enviamos una invitación a <strong>{secret.email}</strong> con un enlace para crear su propia contraseña (vale 72 horas). Puede usar
          cualquiera de las dos opciones.
        </p>
      )}
      <dl className="mt-4 space-y-2 rounded-lg bg-slate-50 p-3 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-slate-500">Usuario</dt>
          <dd className="font-medium">{secret.email}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-slate-500">Contraseña temporal</dt>
          <dd className="select-all font-mono font-semibold tracking-wide" data-testid="temp-password">
            {secret.password}
          </dd>
        </div>
      </dl>
      <div className="mt-4 flex justify-end gap-2">
        <button onClick={copy} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
          {copied ? "¡Copiado!" : "Copiar mensaje"}
        </button>
        <button onClick={onClose} className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700">
          Listo
        </button>
      </div>
    </Modal>
  );
}
