"use client";

import { useState } from "react";
import { api } from "@/lib/client";
import { ROLES, ROLE_LABELS, type Role } from "@/lib/constants";
import type { User } from "@/lib/types";
import { Avatar } from "./Avatar";
import { Modal, inputCls } from "./Modal";

export function UsersModal({
  users,
  onClose,
  onChanged,
}: {
  users: User[];
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>(users.length === 0 ? "LEADER" : "MEMBER");
  const [error, setError] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api("/api/users", { method: "POST", body: JSON.stringify({ name, email, role }) });
      setName("");
      setEmail("");
      await onChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function changeRole(u: User, next: Role) {
    setError(null);
    try {
      await api(`/api/users/${u.id}`, { method: "PATCH", body: JSON.stringify({ role: next }) });
      await onChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function remove(u: User) {
    if (!window.confirm(`¿Eliminar a ${u.name}? Sus tareas quedarán sin asignar.`)) return;
    try {
      await api(`/api/users/${u.id}`, { method: "DELETE" });
      await onChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Modal title="Equipo" onClose={onClose}>
      <ul className="mb-4 divide-y divide-slate-100">
        {users.length === 0 && <li className="py-2 text-sm text-slate-500">Aún no hay miembros.</li>}
        {users.map((u) => (
          <li key={u.id} className="flex items-center gap-3 py-2">
            <Avatar user={u} size={28} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{u.name}</p>
              <p className="truncate text-xs text-slate-500">
                {u.email} · {u._count?.assignedTasks ?? 0} activas
              </p>
            </div>
            <select
              value={u.role}
              onChange={(e) => changeRole(u, e.target.value as Role)}
              className="rounded-md border border-slate-300 bg-white px-1.5 py-1 text-xs"
              aria-label={`Rol de ${u.name}`}
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
            <button onClick={() => remove(u)} className="text-xs text-red-600 hover:underline">
              Quitar
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="space-y-2 border-t border-slate-200 pt-4">
        <p className="text-xs font-medium text-slate-600">Añadir miembro</p>
        <input className={inputCls} placeholder="Nombre" value={name} onChange={(e) => setName(e.target.value)} required />
        <input
          className={inputCls}
          type="email"
          placeholder="email@empresa.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <select className={inputCls} value={role} onChange={(e) => setRole(e.target.value as Role)}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]} {r === "LEADER" ? "— crea y asigna tareas" : "— ve y mueve sus tareas"}
            </option>
          ))}
        </select>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="w-full rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700">
          Añadir
        </button>
      </form>
    </Modal>
  );
}
