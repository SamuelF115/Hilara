"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import type { Tag } from "@/lib/types";

/** Chip de etiqueta: punto de color + nombre en tinta (el texto nunca lleva el color). */
export function TagChip({ tag, onRemove }: { tag: Tag; onRemove?: () => void }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-700">
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: tag.color }} aria-hidden />
      <span className="truncate">{tag.name}</span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="-mr-0.5 ml-0.5 text-slate-400 hover:text-slate-700"
          aria-label={`Quitar ${tag.name}`}
        >
          ×
        </button>
      )}
    </span>
  );
}

/** Selector de etiquetas con búsqueda y creación rápida (solo líder). */
export function TagPicker({
  value,
  onChange,
  allTags,
  onTagCreated,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  allTags: Tag[];
  onTagCreated: (t: Tag) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const selected = value.map((id) => allTags.find((t) => t.id === id)).filter((t): t is Tag => !!t);
  const query = q.trim().toLowerCase();
  const options = allTags.filter((t) => !value.includes(t.id) && t.name.toLowerCase().includes(query));
  const exact = allTags.some((t) => t.name.toLowerCase() === query);

  async function create() {
    setError(null);
    try {
      const tag = await api<Tag>("/api/tags", { method: "POST", body: JSON.stringify({ name: q.trim() }) });
      onTagCreated(tag);
      onChange([...value, tag.id]);
      setQ("");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div ref={ref} className="relative">
      <div
        className="flex min-h-[34px] flex-wrap items-center gap-1 rounded-md border border-slate-300 bg-white px-1.5 py-1"
        onClick={() => setOpen(true)}
      >
        {selected.map((t) => (
          <TagChip key={t.id} tag={t} onRemove={() => onChange(value.filter((x) => x !== t.id))} />
        ))}
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (options[0]) onChange([...value, options[0].id]);
              else if (query && !exact) create();
              setQ("");
            }
            if (e.key === "Backspace" && !q && value.length) onChange(value.slice(0, -1));
          }}
          placeholder={selected.length ? "" : "Añadir etiqueta…"}
          className="min-w-24 flex-1 bg-transparent px-1 text-sm outline-none"
          aria-label="Buscar o crear etiqueta"
        />
      </div>
      {open && (options.length > 0 || (query && !exact)) && (
        <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg">
          {options.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => {
                  onChange([...value, t.id]);
                  setQ("");
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-slate-50"
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: t.color }} />
                {t.name}
              </button>
            </li>
          ))}
          {query && !exact && (
            <li>
              <button type="button" onClick={create} className="w-full px-3 py-1.5 text-left text-indigo-600 hover:bg-indigo-50">
                + Crear etiqueta «{q.trim()}»
              </button>
            </li>
          )}
        </ul>
      )}
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
