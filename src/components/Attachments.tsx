"use client";

import { isLeaderRole } from "@/lib/constants";
import { useEffect, useRef, useState } from "react";
import { ATTACHMENT_EXTENSIONS, ATTACHMENT_MAX_MB } from "@/lib/constants";
import { timeAgo } from "@/lib/client";
import type { Attachment, TaskDetail, User } from "@/lib/types";
import { Avatar } from "./Avatar";

const ACCEPT = ATTACHMENT_EXTENSIONS.map((e) => `.${e}`).join(",");
const extOf = (n: string) => n.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
const isImage = (m: string) => m.startsWith("image/");

export function fmtSize(b: number) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

const ICONS: Record<string, [string, string]> = {
  pdf: ["PDF", "bg-red-50 text-red-700"],
  doc: ["DOC", "bg-blue-50 text-blue-700"],
  docx: ["DOC", "bg-blue-50 text-blue-700"],
  xls: ["XLS", "bg-emerald-50 text-emerald-700"],
  xlsx: ["XLS", "bg-emerald-50 text-emerald-700"],
  csv: ["CSV", "bg-emerald-50 text-emerald-700"],
  ppt: ["PPT", "bg-orange-50 text-orange-700"],
  pptx: ["PPT", "bg-orange-50 text-orange-700"],
  zip: ["ZIP", "bg-slate-100 text-slate-700"],
};

function FileIcon({ a }: { a: Attachment }) {
  if (isImage(a.mimeType)) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`/api/attachments/${a.id}`}
        alt=""
        loading="lazy"
        className="h-10 w-10 shrink-0 rounded border border-slate-200 object-cover"
      />
    );
  }
  const [label, cls] = ICONS[extOf(a.fileName)] ?? ["TXT", "bg-slate-100 text-slate-600"];
  return (
    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded text-[10px] font-bold ${cls}`}>{label}</span>
  );
}

/** Sube con XMLHttpRequest para poder mostrar el progreso. */
function upload(taskId: string, files: File[], subtaskId: string | null, onProgress: (pct: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const fd = new FormData();
    files.forEach((f) => fd.append("files", f));
    if (subtaskId) fd.append("subtaskId", subtaskId);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/tasks/${taskId}/attachments`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      if (xhr.status === 401) {
        window.location.href = "/login";
        return reject(new Error("Sesión expirada"));
      }
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let msg = `Error ${xhr.status}`;
      try {
        msg = JSON.parse(xhr.responseText).error ?? msg;
      } catch {}
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error("No se pudo subir el archivo (conexión)"));
    xhr.send(fd);
  });
}

/** Validación rápida en el navegador (el servidor valida de nuevo). */
function precheck(files: File[]) {
  for (const f of files) {
    if (!(ATTACHMENT_EXTENSIONS as readonly string[]).includes(extOf(f.name)))
      return `«${f.name}»: tipo no permitido. Se aceptan ${ATTACHMENT_EXTENSIONS.join(", ")}.`;
    if (f.size > ATTACHMENT_MAX_MB * 1024 * 1024) return `«${f.name}» supera ${ATTACHMENT_MAX_MB} MB.`;
  }
  if (files.length > 5) return "Máximo 5 archivos a la vez.";
  return null;
}

export function AttachmentList({
  task,
  subtaskId,
  me,
  canUpload,
  onChanged,
  onError,
  pasteTarget = false,
}: {
  task: TaskDetail;
  /** null = adjuntos de la tarea */
  subtaskId: string | null;
  me: User | null;
  canUpload: boolean;
  onChanged: () => Promise<void> | void;
  onError: (m: string) => void;
  /** escucha Ctrl+V para pegar capturas de pantalla */
  pasteTarget?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const files = task.attachments.filter((a) => a.subtaskId === subtaskId);
  const inSubtasks = subtaskId === null ? task.attachments.length - files.length : 0;
  const leader = isLeaderRole(me?.role);
  const locked = !leader && task.status === "DONE";

  async function send(list: File[]) {
    if (!list.length || progress !== null) return;
    const err = precheck(list);
    if (err) return onError(err);
    setProgress(0);
    try {
      await upload(task.id, list, subtaskId, setProgress);
      await onChanged();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setProgress(null);
      if (input.current) input.current.value = "";
    }
  }

  // Pegar una captura con Ctrl+V (si no se está escribiendo en un campo)
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => {
    if (!pasteTarget || !canUpload) return;
    const onPaste = (e: ClipboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      const pasted = Array.from(e.clipboardData?.files ?? []);
      if (!pasted.length) return;
      e.preventDefault();
      const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-");
      sendRef.current(
        pasted.map((f, i) =>
          f.name && f.name !== "image.png" ? f : new File([f], `captura-${stamp}${i ? `-${i}` : ""}.png`, { type: f.type }),
        ),
      );
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [pasteTarget, canUpload]);

  async function remove(a: Attachment) {
    if (!window.confirm(`¿Eliminar «${a.fileName}»?`)) return;
    setBusy(a.id);
    try {
      const res = await fetch(`/api/attachments/${a.id}`, { method: "DELETE", credentials: "same-origin" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Error ${res.status}`);
      await onChanged();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const canDelete = (a: Attachment) => !locked && (leader || (!!me && a.uploaderId === me.id));

  return (
    <div
      onDragOver={(e) => {
        if (!canUpload) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!canUpload) return;
        e.preventDefault();
        setOver(false);
        send(Array.from(e.dataTransfer.files));
      }}
      className={`rounded-lg transition ${over ? "bg-indigo-50 ring-2 ring-indigo-300" : ""}`}
    >
      {files.length > 0 && (
        <ul className="mb-2 grid gap-1.5 sm:grid-cols-2">
          {files.map((a) => (
            <li
              key={a.id}
              className={`flex min-w-0 items-center gap-2.5 rounded-md border border-slate-200 bg-white p-1.5 ${busy === a.id ? "opacity-50" : ""}`}
            >
              <a href={`/api/attachments/${a.id}`} target="_blank" rel="noopener" title="Abrir">
                <FileIcon a={a} />
              </a>
              <div className="min-w-0 flex-1">
                <a
                  href={`/api/attachments/${a.id}`}
                  target="_blank"
                  rel="noopener"
                  className="block truncate text-sm font-medium hover:text-indigo-700 hover:underline"
                  title={a.fileName}
                >
                  {a.fileName}
                </a>
                <p className="flex items-center gap-1 truncate text-[11px] text-slate-500">
                  {fmtSize(a.size)} · <Avatar user={a.uploader} size={14} /> {a.uploader?.name.split(" ")[0] ?? "—"} ·{" "}
                  {timeAgo(a.createdAt)}
                </p>
              </div>
              <a
                href={`/api/attachments/${a.id}?download=1`}
                className="shrink-0 rounded px-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                title="Descargar"
                aria-label={`Descargar ${a.fileName}`}
              >
                ↓
              </a>
              {canDelete(a) && (
                <button
                  type="button"
                  onClick={() => remove(a)}
                  className="shrink-0 rounded px-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  aria-label={`Eliminar ${a.fileName}`}
                >
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {canUpload && !locked && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => send(Array.from(e.target.files ?? []))} />
          <button
            type="button"
            disabled={progress !== null}
            onClick={() => input.current?.click()}
            className="rounded-md border border-dashed border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-600 hover:border-indigo-400 hover:text-indigo-700 disabled:opacity-60"
          >
            {progress !== null ? `Subiendo… ${progress}%` : "📎 Adjuntar archivo"}
          </button>
          <span className="text-[11px] text-slate-400">
            Arrastra aquí{pasteTarget ? " o pega una captura (Ctrl+V)" : ""} · máx. {ATTACHMENT_MAX_MB} MB
          </span>
        </div>
      )}
      {files.length === 0 && !canUpload && <p className="text-xs text-slate-400">Sin archivos.</p>}
      {inSubtasks > 0 && (
        <p className="mt-1.5 text-[11px] text-slate-500">
          + {inSubtasks} {inSubtasks === 1 ? "archivo" : "archivos"} en subtareas (📎 en cada una)
        </p>
      )}
    </div>
  );
}
