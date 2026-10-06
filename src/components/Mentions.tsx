"use client";

import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { User } from "@/lib/types";
import { Avatar } from "./Avatar";
import { inputCls } from "./Modal";

const TOKEN = /@\[([^\]\n]{1,80})\]\(([0-9a-f-]{36})\)/g;
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Muestra un comentario con las menciones como etiquetas. */
export function CommentBody({ body, meId }: { body: string; meId?: string }) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const m of body.matchAll(TOKEN)) {
    parts.push(body.slice(last, m.index));
    parts.push(
      <span
        key={m.index}
        className={`rounded px-1 font-medium ${m[2] === meId ? "bg-amber-100 text-amber-900" : "bg-indigo-50 text-indigo-700"}`}
      >
        @{m[1]}
      </span>,
    );
    last = m.index! + m[0].length;
  }
  parts.push(body.slice(last));
  return (
    <p className="whitespace-pre-wrap break-words text-sm">
      {parts.map((p, i) => (
        <Fragment key={i}>{p}</Fragment>
      ))}
    </p>
  );
}

/** Caja de comentario con @menciones (autocompletado) y Ctrl+Enter para enviar. */
export function MentionInput({
  people,
  placeholder,
  onSubmit,
}: {
  /** a quién se puede mencionar (quienes ven la tarea) */
  people: User[];
  placeholder: string;
  onSubmit: (body: string) => Promise<boolean>;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [query, setQuery] = useState<{ q: string; start: number } | null>(null);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  // posición del cursor a aplicar después de insertar una mención
  const caretRef = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (caretRef.current !== null && ref.current) {
      ref.current.focus();
      ref.current.setSelectionRange(caretRef.current, caretRef.current);
      caretRef.current = null;
    }
  }, [text]);

  const matches = useMemo(() => {
    if (!query) return [];
    const q = norm(query.q);
    return people.filter((u) => norm(u.name).split(/\s+/).some((w) => w.startsWith(q)) || norm(u.name).startsWith(q)).slice(0, 6);
  }, [query, people]);

  function detect(value: string, caret: number) {
    const before = value.slice(0, caret);
    const m = before.match(/(^|\s)@([^\s@]{0,20})$/);
    if (m) {
      setQuery({ q: m[2], start: caret - m[2].length - 1 });
      setActive(0);
    } else setQuery(null);
  }

  function choose(u: User) {
    if (!query || !ref.current) return;
    const caret = ref.current.selectionStart;
    const next = `${text.slice(0, query.start)}@${u.name} ${text.slice(caret)}`;
    setText(next);
    setPicked((p) => ({ ...p, [u.name]: u.id }));
    setQuery(null);
    caretRef.current = query.start + u.name.length + 2;
  }

  /** "@Luis Gómez" → "@[Luis Gómez](id)" solo para las personas elegidas de la lista. */
  function encode(value: string) {
    let out = value;
    for (const name of Object.keys(picked).sort((a, b) => b.length - a.length)) {
      const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      out = out.replace(new RegExp(`@${esc}(?![\\p{L}\\d])`, "gu"), `@[${name}](${picked[name]})`);
    }
    return out;
  }

  async function send() {
    if (!text.trim() || busy) return;
    setBusy(true);
    const ok = await onSubmit(encode(text.trim()));
    setBusy(false);
    if (ok) {
      setText("");
      setPicked({});
    }
  }

  return (
    <form
      className="relative mt-3 space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <textarea
        ref={ref}
        className={`${inputCls} min-h-16`}
        placeholder={placeholder}
        value={text}
        aria-label="Comentario"
        onChange={(e) => {
          setText(e.target.value);
          detect(e.target.value, e.target.selectionStart);
        }}
        onClick={(e) => detect(text, e.currentTarget.selectionStart)}
        onBlur={() => setTimeout(() => setQuery(null), 150)}
        onKeyDown={(e) => {
          if (query && matches.length) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => (a + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
              return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              choose(matches[active]);
              return;
            }
            if (e.key === "Escape") {
              e.stopPropagation();
              e.nativeEvent.stopImmediatePropagation();
              setQuery(null);
              return;
            }
          }
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            send();
          }
        }}
      />
      {query && matches.length > 0 && (
        <ul
          role="listbox"
          className="absolute bottom-full left-0 z-10 mb-1 w-full overflow-hidden rounded-md border border-slate-200 bg-white py-1 shadow-lg"
        >
          {matches.map((u, i) => (
            <li key={u.id} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(u);
                }}
                className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm ${i === active ? "bg-indigo-50" : "hover:bg-slate-50"}`}
              >
                <Avatar user={u} size={20} />
                {u.name}
                {u.role !== "MEMBER" && <span className="ml-auto text-[10px] text-slate-400">{u.role === "ADMIN" ? "Admin" : "Líder"}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-400">@ para mencionar · Ctrl+Enter para enviar</span>
        <button
          disabled={!text.trim() || busy}
          className="rounded-md bg-slate-800 px-3 py-1.5 text-sm text-white hover:bg-slate-900 disabled:opacity-40"
        >
          Comentar
        </button>
      </div>
    </form>
  );
}
