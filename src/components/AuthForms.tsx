"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { inputCls, labelCls } from "./Modal";
import { checkPassword, PASSWORD_MIN, type PasswordContext } from "@/lib/passwordPolicy";

/** Reglas de la contraseña, en vivo (✓ / ·). */
export function PasswordRules({ password, ctx }: { password: string; ctx?: PasswordContext }) {
  const { rules } = checkPassword(password, ctx);
  return (
    <ul className="mt-1.5 grid grid-cols-1 gap-0.5 text-xs sm:grid-cols-2" aria-live="polite">
      {rules.map((r) => (
        <li key={r.id} className={r.ok ? "text-emerald-700" : password ? "text-slate-500" : "text-slate-400"}>
          {r.ok ? "✓" : "·"} {r.label}
        </li>
      ))}
    </ul>
  );
}

export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <p className="mb-6 text-center text-2xl font-bold tracking-tight">
          Team<span className="text-indigo-600">Tasks</span>
        </p>
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-lg font-semibold">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
          <div className="mt-5">{children}</div>
        </div>
      </div>
    </main>
  );
}

function SubmitButton({ busy, children }: { busy: boolean; children: React.ReactNode }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="w-full rounded-md bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
    >
      {busy ? "Un momento…" : children}
    </button>
  );
}

function PasswordInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input {...props} type={show ? "text" : "password"} className={`${inputCls} pr-16`} />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute inset-y-0 right-2 text-xs text-slate-500 hover:text-slate-800"
        tabIndex={-1}
      >
        {show ? "Ocultar" : "Mostrar"}
      </button>
    </div>
  );
}

// ─── Login ───────────────────────────────────────────────────────────────────

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ redirect: string }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      router.replace(res.redirect);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className={labelCls} htmlFor="email">
          Email
        </label>
        <input
          id="email"
          type="email"
          autoComplete="username"
          required
          autoFocus
          className={inputCls}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div>
        <label className={labelCls} htmlFor="password">
          Contraseña
        </label>
        <PasswordInput
          id="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <SubmitButton busy={busy}>Entrar</SubmitButton>
      <p className="text-center text-xs text-slate-500">
        <a href="/olvide-clave" className="font-medium text-indigo-600 hover:underline">
          ¿Olvidaste tu contraseña?
        </a>
      </p>
    </form>
  );
}

// ─── Configuración inicial ──────────────────────────────────────────────────

export function SetupForm() {
  const router = useRouter();
  const [form, setForm] = useState({ name: "", email: "", password: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (form.password !== form.confirm) return setError("Las contraseñas no coinciden");
    const pc = checkPassword(form.password, { name: form.name, email: form.email });
    if (!pc.ok) return setError(pc.error);
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/setup", {
        method: "POST",
        body: JSON.stringify({ name: form.name, email: form.email, password: form.password }),
      });
      router.replace("/");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className={labelCls}>Tu nombre</label>
        <input required className={inputCls} value={form.name} onChange={set("name")} autoFocus />
      </div>
      <div>
        <label className={labelCls}>Email</label>
        <input type="email" required autoComplete="username" className={inputCls} value={form.email} onChange={set("email")} />
        <p className="mt-1 text-xs text-slate-500">
          Si ya estás en el equipo, usa el mismo email: tu usuario pasará a ser líder.
        </p>
      </div>
      <div>
        <label className={labelCls}>Contraseña</label>
        <PasswordInput required minLength={PASSWORD_MIN} autoComplete="new-password" value={form.password} onChange={set("password")} />
        <PasswordRules password={form.password} ctx={{ name: form.name, email: form.email }} />
      </div>
      <div>
        <label className={labelCls}>Repite la contraseña</label>
        <PasswordInput required minLength={PASSWORD_MIN} autoComplete="new-password" value={form.confirm} onChange={set("confirm")} />
      </div>
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <SubmitButton busy={busy}>Crear cuenta de líder</SubmitButton>
    </form>
  );
}

// ─── Cambio de contraseña (obligatorio o desde el perfil) ───────────────────

export function ChangePasswordForm({ forced = false, user }: { forced?: boolean; user?: PasswordContext }) {
  const router = useRouter();
  const [form, setForm] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (form.newPassword !== form.confirm) return setError("Las contraseñas nuevas no coinciden");
    const pc = checkPassword(form.newPassword, user);
    if (!pc.ok) return setError(pc.error);
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ redirect: string }>("/api/me/password", {
        method: "POST",
        body: JSON.stringify({ currentPassword: form.currentPassword, newPassword: form.newPassword }),
      });
      if (forced) {
        router.replace(res.redirect);
        router.refresh();
      } else {
        setDone(true);
        setForm({ currentPassword: "", newPassword: "", confirm: "" });
        setBusy(false);
      }
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className={labelCls}>{forced ? "Contraseña temporal" : "Contraseña actual"}</label>
        <PasswordInput
          required
          autoComplete="current-password"
          value={form.currentPassword}
          onChange={set("currentPassword")}
          autoFocus={forced}
        />
      </div>
      <div>
        <label className={labelCls}>Nueva contraseña</label>
        <PasswordInput required minLength={PASSWORD_MIN} autoComplete="new-password" value={form.newPassword} onChange={set("newPassword")} />
        <PasswordRules password={form.newPassword} ctx={user} />
      </div>
      <div>
        <label className={labelCls}>Repite la nueva contraseña</label>
        <PasswordInput required minLength={PASSWORD_MIN} autoComplete="new-password" value={form.confirm} onChange={set("confirm")} />
      </div>
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {done && <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700">Contraseña actualizada.</p>}
      <SubmitButton busy={busy}>{forced ? "Guardar y continuar" : "Cambiar contraseña"}</SubmitButton>
    </form>
  );
}

export function LogoutLink() {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={async () => {
        await api("/api/auth/logout", { method: "POST" }).catch(() => {});
        router.replace("/login");
        router.refresh();
      }}
      className="mt-4 w-full text-center text-xs text-slate-500 hover:text-slate-800"
    >
      Cerrar sesión
    </button>
  );
}

// ─── Recuperar contraseña por correo ────────────────────────────────────────

export function ForgotPasswordForm({ mailEnabled }: { mailEnabled: boolean }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/forgot", { method: "POST", body: JSON.stringify({ email }) });
      setSent(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!mailEnabled)
    return (
      <div className="space-y-4 text-sm text-slate-600">
        <p>El envío de correos aún no está configurado en esta instalación. Pide a un administrador que restablezca tu contraseña desde Administración.</p>
        <a href="/login" className="block text-center text-xs font-medium text-indigo-600 hover:underline">
          Volver a iniciar sesión
        </a>
      </div>
    );
  if (sent)
    return (
      <div className="space-y-4 text-sm">
        <p className="rounded-md bg-emerald-50 px-3 py-2 text-emerald-800">
          Si <strong>{email}</strong> tiene una cuenta, te enviamos un enlace para crear una contraseña nueva. Revisa tu correo (y la carpeta de spam). El enlace vale 1
          hora.
        </p>
        <a href="/login" className="block text-center text-xs font-medium text-indigo-600 hover:underline">
          Volver a iniciar sesión
        </a>
      </div>
    );
  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className={labelCls} htmlFor="email">
          Email de tu cuenta
        </label>
        <input id="email" type="email" required autoFocus autoComplete="username" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <SubmitButton busy={busy}>Enviarme el enlace</SubmitButton>
      <a href="/login" className="block text-center text-xs text-slate-500 hover:text-slate-800">
        Volver a iniciar sesión
      </a>
    </form>
  );
}

export function ResetPasswordForm({ token, user }: { token: string; user: { name: string; email: string } }) {
  const router = useRouter();
  const [form, setForm] = useState({ password: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (form.password !== form.confirm) return setError("Las contraseñas no coinciden");
    const pc = checkPassword(form.password, user);
    if (!pc.ok) return setError(pc.error);
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ redirect: string }>("/api/auth/reset", { method: "POST", body: JSON.stringify({ token, password: form.password }) });
      router.replace(res.redirect);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className={labelCls}>Nueva contraseña</label>
        <PasswordInput
          required
          autoFocus
          minLength={PASSWORD_MIN}
          autoComplete="new-password"
          value={form.password}
          onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
        />
        <PasswordRules password={form.password} ctx={user} />
      </div>
      <div>
        <label className={labelCls}>Repite la contraseña</label>
        <PasswordInput
          required
          minLength={PASSWORD_MIN}
          autoComplete="new-password"
          value={form.confirm}
          onChange={(e) => setForm((f) => ({ ...f, confirm: e.target.value }))}
        />
      </div>
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <SubmitButton busy={busy}>Guardar y entrar</SubmitButton>
    </form>
  );
}
