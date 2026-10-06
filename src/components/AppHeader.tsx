"use client";

import { isLeaderRole } from "@/lib/constants";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ROLE_LABELS } from "@/lib/constants";
import { api } from "@/lib/client";
import type { User } from "@/lib/types";
import { Avatar } from "./Avatar";
import { RunningTimerPill } from "./Timer";
import { NotificationBell, Onboarding, ShortcutsHelp, useHelpShortcut } from "./HeaderExtras";
import { useTheme, type ThemePref } from "@/lib/theme";
import { SearchPalette, useSearchShortcut } from "./SearchPalette";
import { useLiveStatus } from "@/lib/liveClient";

export function AppHeader({ user }: { user: User }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const leader = isLeaderRole(user.role);
  const theme = useTheme();
  const [help, setHelp] = useState(false);
  const [guide, setGuide] = useState(!user.onboardedAt);
  const openHelp = useCallback(() => setHelp(true), []);
  useHelpShortcut(openHelp);
  const [search, setSearch] = useState(false);
  useSearchShortcut(useCallback(() => setSearch(true), []));

  function finishGuide() {
    setGuide(false);
    if (!user.onboardedAt) api("/api/me", { method: "PATCH", body: JSON.stringify({ onboarded: true }) }).catch(() => {});
  }

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const links = leader
    ? [
        { href: "/", label: "Tablero" },
        { href: "/proyectos", label: "Proyectos" },
        { href: "/mis-tareas", label: "Mis tareas" },
        { href: "/metricas", label: "Métricas" },
        { href: "/admin", label: "Administración" },
      ]
    : [
        { href: "/mis-tareas", label: "Mis tareas" },
        { href: "/mi-rendimiento", label: "Mi rendimiento" },
      ];

  async function logout() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-3 px-4 sm:gap-6">
        <Link href={leader ? "/" : "/mis-tareas"} className="text-lg font-bold tracking-tight">
          Team<span className="text-indigo-600">Tasks</span>
        </Link>
        <nav className="flex h-full min-w-0 items-center gap-1 overflow-x-auto whitespace-nowrap text-sm">
          {links.map((l) => {
            const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                className={`flex h-full items-center border-b-2 px-3 ${
                  active ? "border-indigo-600 font-medium text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex min-w-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setSearch(true)}
            className="flex items-center gap-2 rounded-md border border-slate-200 px-2 py-1 text-sm text-slate-500 hover:border-slate-300 hover:text-slate-700"
            aria-label="Buscar (Ctrl+K)"
          >
            <span aria-hidden>⌕</span>
            <span className="hidden lg:inline">Buscar</span>
            <kbd className="hidden rounded border border-slate-300 px-1 font-mono text-[10px] lg:inline">Ctrl K</kbd>
          </button>
          <RunningTimerPill href={leader ? "/" : "/mis-tareas"} />
          <NotificationBell user={user} />
          <LiveDot />
        </div>
        <div ref={menuRef} className="relative">
          <button
            onClick={() => setOpen((o) => !o)}
            className="flex items-center gap-2 rounded-full py-1 pl-1 pr-3 hover:bg-slate-100"
            aria-haspopup="menu"
            aria-expanded={open}
          >
            <Avatar user={user} size={28} />
            <span className="hidden text-left leading-tight sm:block">
              <span className="block text-sm font-medium">{user.name}</span>
              <span className="block text-[11px] text-slate-500">{ROLE_LABELS[user.role]}</span>
            </span>
          </button>
          {open && (
            <div role="menu" className="absolute right-0 mt-1 w-56 rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
              <p className="truncate px-3 py-2 text-xs text-slate-500">{user.email}</p>
              <Link
                href="/perfil"
                role="menuitem"
                onClick={() => setOpen(false)}
                className="block px-3 py-2 text-sm hover:bg-slate-50"
              >
                Mi perfil
              </Link>
              <div className="border-t border-slate-100 px-3 py-2" role="group" aria-label="Tema">
                <p className="mb-1.5 text-xs text-slate-500">Tema</p>
                <div className="flex gap-1 rounded-md bg-slate-100 p-0.5 text-xs">
                  {(
                    [
                      ["auto", "Auto"],
                      ["light", "Claro"],
                      ["dark", "Oscuro"],
                    ] as [ThemePref, string][]
                  ).map(([v, l]) => (
                    <button
                      key={v}
                      role="menuitemradio"
                      aria-checked={theme.pref === v}
                      onClick={() => theme.set(v)}
                      className={`flex-1 rounded px-2 py-1 ${theme.pref === v ? "bg-white font-medium shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </div>
              <button
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  setGuide(true);
                }}
                className="block w-full border-t border-slate-100 px-3 py-2 text-left text-sm hover:bg-slate-50"
              >
                Guía rápida
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  setHelp(true);
                }}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50"
              >
                Atajos de teclado <kbd className="rounded border border-slate-300 px-1.5 font-mono text-[10px] text-slate-500">?</kbd>
              </button>
              <button role="menuitem" onClick={logout} className="block w-full px-3 py-2 text-left text-sm text-red-600 hover:bg-slate-50">
                Cerrar sesión
              </button>
            </div>
          )}
        </div>
      </div>
      {search && <SearchPalette me={user} onClose={() => setSearch(false)} />}
      {help && <ShortcutsHelp leader={leader} onClose={() => setHelp(false)} />}
      {guide && !help && <Onboarding role={user.role} onDone={finishGuide} />}
    </header>
  );
}

/** Punto verde = conectado en vivo (los cambios llegan al instante) */
function LiveDot() {
  const live = useLiveStatus();
  return (
    <span
      className={`ml-0.5 h-2 w-2 rounded-full ${live ? "bg-emerald-500" : "bg-slate-300"}`}
      title={live ? "En vivo: los cambios de tu equipo aparecen al instante" : "Reconectando… (mientras tanto se actualiza cada 15 s)"}
      aria-label={live ? "Conectado en vivo" : "Sin conexión en vivo"}
    />
  );
}
