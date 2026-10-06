"use client";

import { useRef, useState } from "react";
import { Markdown } from "./Markdown";

type Action = { label: string; title: string; run: (sel: string) => { text: string; cursorOffset?: number }; line?: boolean };

const ACTIONS: Action[] = [
  { label: "H", title: "Título", line: true, run: (s) => ({ text: `## ${s || "Título"}` }) },
  { label: "B", title: "Negrita", run: (s) => ({ text: `**${s || "texto"}**` }) },
  { label: "I", title: "Cursiva", run: (s) => ({ text: `_${s || "texto"}_` }) },
  { label: "•", title: "Lista", line: true, run: (s) => ({ text: prefixLines(s || "elemento", "- ") }) },
  { label: "1.", title: "Lista numerada", line: true, run: (s) => ({ text: numberLines(s || "paso") }) },
  { label: "☐", title: "Checklist", line: true, run: (s) => ({ text: prefixLines(s || "pendiente", "- [ ] ") }) },
  { label: "</>", title: "Código", run: (s) => ({ text: s.includes("\n") ? `\`\`\`\n${s}\n\`\`\`` : `\`${s || "código"}\`` }) },
  { label: "🔗", title: "Enlace", run: (s) => ({ text: `[${s || "texto"}](https://)` }) },
];

function prefixLines(s: string, prefix: string) {
  return s
    .split("\n")
    .map((l) => prefix + l)
    .join("\n");
}
function numberLines(s: string) {
  return s
    .split("\n")
    .map((l, i) => `${i + 1}. ${l}`)
    .join("\n");
}

export const DESCRIPTION_TEMPLATE = `## Objetivo
¿Qué hay que lograr y por qué?

## Pasos
1.
2.

## Criterios de aceptación
- [ ]

## Recursos
- `;

export function MarkdownEditor({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [tab, setTab] = useState<"write" | "preview">("write");
  const ref = useRef<HTMLTextAreaElement>(null);

  function apply(action: Action) {
    const el = ref.current;
    if (!el) return;
    const { selectionStart: start, selectionEnd: end } = el;
    const selected = value.slice(start, end);
    const { text } = action.run(selected);
    // acciones de línea: asegurar que empiezan en línea nueva
    const needsNewline = action.line && start > 0 && value[start - 1] !== "\n";
    const insert = (needsNewline ? "\n" : "") + text;
    const next = value.slice(0, start) + insert + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + insert.length, start + insert.length);
    });
  }

  return (
    <div className="overflow-hidden rounded-md border border-slate-300 focus-within:border-indigo-500 focus-within:ring-1 focus-within:ring-indigo-500">
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50 px-2 py-1">
        <div className="mr-2 flex rounded bg-slate-200/70 p-0.5 text-xs">
          {(["write", "preview"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`rounded px-2 py-0.5 ${tab === t ? "bg-white font-medium shadow-sm" : "text-slate-500"}`}
            >
              {t === "write" ? "Escribir" : "Vista previa"}
            </button>
          ))}
        </div>
        {tab === "write" &&
          ACTIONS.map((a) => (
            <button
              key={a.title}
              type="button"
              title={a.title}
              onClick={() => apply(a)}
              className={`min-w-7 rounded px-1.5 py-0.5 text-xs text-slate-600 hover:bg-slate-200 ${
                a.label === "B" ? "font-bold" : a.label === "I" ? "italic" : ""
              }`}
            >
              {a.label}
            </button>
          ))}
        {tab === "write" && !value.trim() && (
          <button
            type="button"
            onClick={() => onChange(DESCRIPTION_TEMPLATE)}
            className="ml-auto rounded px-2 py-0.5 text-xs text-indigo-600 hover:bg-indigo-50"
          >
            Usar plantilla
          </button>
        )}
      </div>
      {tab === "write" ? (
        <textarea
          ref={ref}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Describe la tarea: objetivo, pasos, criterios de aceptación… (admite Markdown)"
          className="block min-h-48 w-full resize-y px-3 py-2 font-mono text-[13px] leading-relaxed focus:outline-none"
        />
      ) : (
        <div className="min-h-48 px-3 py-2">
          {value.trim() ? <Markdown>{value}</Markdown> : <p className="text-sm text-slate-400">Nada que mostrar.</p>}
        </div>
      )}
    </div>
  );
}
