"use client";

import { useCallback, useEffect, useState } from "react";
import { api, timeAgo } from "@/lib/client";
import { Modal } from "./Modal";

type MailRow = {
  id: string;
  toEmail: string;
  kind: string;
  subject: string;
  status: "PENDING" | "SENT" | "FAILED" | "LOGGED";
  attempts: number;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
};
type Data = {
  config: { enabled: boolean; host: string | null; port: number; secure: boolean; user: string | null; from: string; appUrl: string; timezone: string; reminderHour: number };
  counts: { pending: number; failed: number; sent24h: number };
  recent: MailRow[];
};

const KIND: Record<string, string> = {
  assigned: "Asignación",
  review: "Revisión",
  decision: "Aprobada / cambios",
  mention: "Mención",
  reminders: "Recordatorio",
  weekly: "Resumen semanal",
  reset: "Contraseña / invitación",
  test: "Prueba",
};
const STATUS: Record<MailRow["status"], [string, string]> = {
  SENT: ["Enviado", "bg-emerald-50 text-emerald-700"],
  PENDING: ["En cola", "bg-slate-100 text-slate-600"],
  FAILED: ["Falló", "bg-red-50 text-red-700"],
  LOGGED: ["Sin enviar", "bg-amber-50 text-amber-800"],
};

/** Administración → Correo: estado, prueba, ejecutar ahora y últimos correos con vista previa. */
export function MailAdmin() {
  const [data, setData] = useState<Data | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<MailRow | null>(null);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  useEffect(() => {
    setPreviewHtml(null);
    if (!preview) return;
    fetch(`/api/admin/mail/${preview.id}`, { credentials: "same-origin" })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`Error ${r.status}`))))
      .then(setPreviewHtml)
      .catch((e) => setPreviewHtml(`<p style="font-family:sans-serif;color:#b91c1c">${String(e.message)}</p>`));
  }, [preview]);

  const load = useCallback(() => api<Data>("/api/admin/mail").then(setData).catch((e) => setMsg({ ok: false, text: e.message })), []);
  useEffect(() => {
    load();
  }, [load]);

  async function run(action: string) {
    setBusy(action);
    setMsg(null);
    try {
      const r = await api<{ message: string }>("/api/admin/mail", { method: "POST", body: JSON.stringify({ action }) });
      setMsg({ ok: true, text: r.message });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
      load();
    }
  }

  const c = data?.config;
  const btn = "rounded-md border border-slate-300 bg-white px-2.5 py-1 text-sm hover:bg-slate-50 disabled:opacity-50";
  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white">
      <header className="border-b border-slate-100 px-4 py-3">
        <h2 className="font-semibold">Correo</h2>
        <p className="text-xs text-slate-500">Avisos, recordatorios, resumen semanal, invitaciones y recuperación de contraseña.</p>
      </header>
      <div className="space-y-3 px-4 py-3 text-sm">
        {c &&
          (c.enabled ? (
            <p className="rounded-md bg-emerald-50 px-3 py-2 text-emerald-800">
              ✓ Configurado: <strong>{c.host}</strong>:{c.port} {c.secure ? "(SSL)" : "(STARTTLS)"} · remitente <strong>{c.from}</strong>
            </p>
          ) : (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-amber-900">
              Sin configurar: los correos se preparan pero <strong>no se envían</strong> (puedes verlos abajo). Para activarlo, agrega <code>SMTP_HOST</code>,{" "}
              <code>SMTP_USER</code>, <code>SMTP_PASS</code> y <code>MAIL_FROM</code> al archivo <code>.env</code> y reinicia la app (ver README).
            </p>
          ))}
        {c && (
          <p className="text-xs text-slate-500">
            Enlaces de los correos: <strong>{c.appUrl}</strong> · recordatorios a las {c.reminderHour}:00 y resumen los lunes ({c.timezone})
          </p>
        )}
        {data && (
          <p className="text-xs text-slate-600">
            Últimas 24 h: <strong>{data.counts.sent24h}</strong> enviados · en cola <strong>{data.counts.pending}</strong> · fallidos{" "}
            <strong className={data.counts.failed ? "text-red-600" : ""}>{data.counts.failed}</strong>
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button className={btn} disabled={!!busy} onClick={() => run("test")}>
            {busy === "test" ? "Enviando…" : "Enviarme un correo de prueba"}
          </button>
          <button className={btn} disabled={!!busy} onClick={() => run("reminders")} title="Genera ahora el recordatorio de vencimientos (normalmente sale a las 7 a. m.)">
            Recordatorios ahora
          </button>
          <button className={btn} disabled={!!busy} onClick={() => run("weekly")} title="Genera ahora el resumen semanal (normalmente sale los lunes)">
            Resumen semanal ahora
          </button>
          {!!data?.counts.failed && (
            <button className={btn} disabled={!!busy} onClick={() => run("retry")}>
              Reintentar fallidos
            </button>
          )}
        </div>
        {msg && <p className={`rounded-md px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}
      </div>
      <div className="max-h-80 overflow-y-auto border-t border-slate-100">
        <table className="w-full text-sm">
          <tbody className="divide-y divide-slate-100">
            {data?.recent.map((m) => {
              const [label, tone] = STATUS[m.status];
              return (
                <tr key={m.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2">
                    <button onClick={() => setPreview(m)} className="block max-w-full truncate text-left hover:underline" title={m.subject}>
                      {m.subject}
                    </button>
                    <span className="text-xs text-slate-500">
                      {m.toEmail} · {KIND[m.kind] ?? m.kind} · {timeAgo(m.createdAt)}
                    </span>
                    {m.lastError && m.status !== "SENT" && <span className="block truncate text-xs text-red-600" title={m.lastError}>{m.lastError}</span>}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 text-right">
                    <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${tone}`}>{label}</span>
                  </td>
                </tr>
              );
            })}
            {data && !data.recent.length && (
              <tr>
                <td className="px-4 py-6 text-center text-sm text-slate-500">Aún no se ha preparado ningún correo.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {preview && (
        <Modal title={preview.subject} onClose={() => setPreview(null)} size="xl">
          <p className="mb-2 text-xs text-slate-500">
            Para {preview.toEmail} · {STATUS[preview.status][0]}
          </p>
          {/* sandbox vacío: el HTML se muestra sin scripts ni formularios */}
          <iframe title="Vista previa del correo" srcDoc={previewHtml ?? ""} sandbox="" className="h-[65vh] w-full rounded-lg border border-slate-200 bg-white" />
        </Modal>
      )}
    </section>
  );
}
