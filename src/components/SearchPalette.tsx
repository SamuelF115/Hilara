"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { STATUS_LABELS, type Status } from "@/lib/constants";
import { openTask } from "@/lib/openTask";
import { saveView } from "@/lib/projectsClient";
import type { User } from "@/lib/types";
import { Avatar } from "./Avatar";

type Results = {
  q: string;
  tasks: { id: string; title: string; status: Status; project: { name: string; color: string } | null; snippet: string | null }[];
  subtasks: { id: string; title: string; done: boolean; taskId: string; taskTitle: string }[];
  comments: { id: string; snippet: string; author: string | null; taskId: string; taskTitle: string }[];
  files: { id: string; fileName: string; taskId: string; taskTitle: string }[];
  projects: { id: string; name: string; color: string; archivedAt: string | null }[];
  people: User[];
};
type Item = { key: string; group: string; label: React.ReactNode; sub?: React.ReactNode; icon: React.ReactNode; run: () => void };

/** Atajo global Ctrl+K / ⌘K */
export function useSearchShortcut(open: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}

/** Resalta la coincidencia */
function Hl({ text, q }: { text: string; q: string }) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (!q || i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded bg-amber-100 px-0.5 text-inherit">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

export function SearchPalette({ me, onClose }: { me: User; onClose: () => void }) {
  const router = useRouter();
  const leader = me.role === "ADMIN" || me.role === "LEADER";
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Results | null>(null);
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setRes(null);
      return;
    }
    setBusy(true);
    const ctrl = { cancel: false };
    const t = setTimeout(() => {
      api<Results>(`/api/search?q=${encodeURIComponent(term)}`)
        .then((r) => !ctrl.cancel && (setRes(r), setSel(0)))
        .catch(() => {})
        .finally(() => !ctrl.cancel && setBusy(false));
    }, 180);
    return () => {
      ctrl.cancel = true;
      clearTimeout(t);
    };
  }, [q]);

  const go = (taskId: string) => {
    onClose();
    openTask(taskId, me.role, router.push);
  };

  const items: Item[] = useMemo(() => {
    if (!res) return [];
    const term = res.q;
    const out: Item[] = [];
    for (const t of res.tasks)
      out.push({
        key: `t${t.id}`,
        group: "Tareas",
        icon: <span className={t.status === "DONE" ? "text-emerald-600" : "text-slate-400"}>{t.status === "DONE" ? "✓" : "○"}</span>,
        label: <Hl text={t.title} q={term} />,
        sub: (
          <>
            {t.project && (
              <span className="mr-1 inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: t.project.color }} />
                {t.project.name} ·
              </span>
            )}
            {STATUS_LABELS[t.status]}
            {t.snippet && (
              <>
                {" · "}
                <Hl text={t.snippet} q={term} />
              </>
            )}
          </>
        ),
        run: () => go(t.id),
      });
    for (const s of res.subtasks)
      out.push({
        key: `s${s.id}`,
        group: "Subtareas",
        icon: <span className="text-slate-400">{s.done ? "☑" : "☐"}</span>,
        label: <Hl text={s.title} q={term} />,
        sub: <>en «{s.taskTitle}»</>,
        run: () => go(s.taskId),
      });
    for (const c of res.comments)
      out.push({
        key: `c${c.id}`,
        group: "Comentarios",
        icon: <span>💬</span>,
        label: <Hl text={c.snippet} q={term} />,
        sub: (
          <>
            {c.author ?? "Alguien"} en «{c.taskTitle}»
          </>
        ),
        run: () => go(c.taskId),
      });
    for (const f of res.files)
      out.push({
        key: `f${f.id}`,
        group: "Archivos",
        icon: <span>📎</span>,
        label: <Hl text={f.fileName} q={term} />,
        sub: <>en «{f.taskTitle}»</>,
        run: () => go(f.taskId),
      });
    for (const p of res.projects)
      out.push({
        key: `p${p.id}`,
        group: "Proyectos",
        icon: <span className="inline-block h-2.5 w-2.5 rounded" style={{ background: p.color }} />,
        label: <Hl text={p.name} q={term} />,
        sub: p.archivedAt ? "archivado" : leader ? "Abrir en el tablero" : undefined,
        run: () => {
          onClose();
          if (leader) {
            saveView({ projectId: p.id, sprint: "all" });
            window.location.href = "/";
          } else router.push("/mis-tareas");
        },
      });
    for (const u of res.people)
      out.push({
        key: `u${u.id}`,
        group: "Personas",
        icon: <Avatar user={u} size={20} />,
        label: <Hl text={u.name} q={term} />,
        sub: <>Ver sus tareas en el tablero · {u.email}</>,
        run: () => {
          onClose();
          window.location.href = `/?persona=${u.id}`;
        },
      });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [res]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((s) => Math.min(items.length - 1, s + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => Math.max(0, s - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      items[sel]?.run();
    } else if (e.key === "Escape") onClose();
  }

  let lastGroup = "";
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 p-4 pt-[10vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label="Buscar" className="w-full max-w-xl overflow-hidden rounded-xl bg-white shadow-2xl">
        <div className="flex items-center gap-2 border-b border-slate-200 px-4">
          <span className="text-slate-400" aria-hidden>
            ⌕
          </span>
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            placeholder={leader ? "Buscar tareas, comentarios, archivos, proyectos, personas…" : "Buscar en mis tareas, comentarios y archivos…"}
            className="h-12 flex-1 bg-transparent text-sm outline-none"
            role="combobox"
            aria-expanded={items.length > 0}
            aria-controls="search-results"
            aria-activedescendant={items[sel] ? `sr-${items[sel].key}` : undefined}
          />
          {busy && <span className="text-xs text-slate-400">Buscando…</span>}
          <kbd className="rounded border border-slate-300 px-1.5 font-mono text-[10px] text-slate-500">Esc</kbd>
        </div>
        <ul id="search-results" ref={listRef} role="listbox" className="max-h-[60vh] overflow-y-auto py-1">
          {q.trim().length < 2 && <li className="px-4 py-6 text-center text-sm text-slate-400">Escribe al menos 2 letras.</li>}
          {res && !items.length && !busy && <li className="px-4 py-6 text-center text-sm text-slate-500">Sin resultados para «{res.q}».</li>}
          {items.map((it, i) => {
            const header = it.group !== lastGroup;
            lastGroup = it.group;
            return (
              <li key={it.key} role="presentation">
                {header && <p className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{it.group}</p>}
                <button
                  id={`sr-${it.key}`}
                  data-i={i}
                  role="option"
                  aria-selected={i === sel}
                  onMouseMove={() => setSel(i)}
                  onClick={it.run}
                  className={`flex w-full items-start gap-3 px-4 py-2 text-left ${i === sel ? "bg-indigo-50" : ""}`}
                >
                  <span className="mt-0.5 flex w-5 shrink-0 justify-center text-sm">{it.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{it.label}</span>
                    {it.sub && <span className="block truncate text-xs text-slate-500">{it.sub}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <p className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400">↑ ↓ para moverte · Enter para abrir · Ctrl+K desde cualquier página</p>
      </div>
    </div>,
    document.body,
  );
}
