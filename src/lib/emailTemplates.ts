import "server-only";
import { appUrl } from "./mail";

/** Escapa texto para HTML */
export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const INDIGO = "#b45309"; // dorado seda (color principal de Hilara)

/**
 * Plantilla base: tabla simple (compatible con Outlook y Gmail), colores fijos y texto alternativo.
 * `body` es HTML ya escapado.
 */
export function layout(opts: { title: string; intro?: string; body: string; cta?: { label: string; url: string }; footer?: string }) {
  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(opts.title)}</title></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1e293b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 4px 14px;font-size:20px;font-weight:700">Hilara<span style="color:${INDIGO}">.</span></td></tr>
<tr><td style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:24px">
<h1 style="margin:0 0 8px;font-size:18px;line-height:1.35">${esc(opts.title)}</h1>
${opts.intro ? `<p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#475569">${opts.intro}</p>` : ""}
${opts.body}
${
  opts.cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:20px"><tr><td style="background:${INDIGO};border-radius:8px">
<a href="${esc(opts.cta.url)}" style="display:inline-block;padding:10px 18px;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none">${esc(opts.cta.label)}</a>
</td></tr></table>`
    : ""
}
</td></tr>
<tr><td style="padding:14px 4px;font-size:12px;line-height:1.5;color:#64748b">${
    opts.footer ??
    `Recibes este correo porque tienes una cuenta en Hilara. Puedes elegir qué correos recibir en <a href="${esc(appUrl("/perfil"))}" style="color:${INDIGO}">Mi perfil</a>.`
  }</td></tr>
</table>
</td></tr></table>
</body></html>`;
  return html;
}

/** Lista de tareas para correos (título + detalle a la derecha) */
export function taskList(items: { title: string; url: string; meta?: string; tone?: "bad" | "warn" | "ok" }[]) {
  if (!items.length) return "";
  const color = { bad: "#b91c1c", warn: "#b45309", ok: "#047857" } as const;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;margin:4px 0 8px">${items
    .map(
      (i) => `<tr><td style="padding:7px 0;border-bottom:1px solid #f1f5f9"><a href="${esc(i.url)}" style="color:#1e293b;text-decoration:none">${esc(i.title)}</a></td>
<td align="right" style="padding:7px 0 7px 12px;border-bottom:1px solid #f1f5f9;white-space:nowrap;font-size:12px;color:${i.tone ? color[i.tone] : "#64748b"}">${esc(i.meta ?? "")}</td></tr>`,
    )
    .join("")}</table>`;
}

export const h2 = (text: string) => `<h2 style="margin:18px 0 4px;font-size:14px;color:#334155">${esc(text)}</h2>`;
export const p = (html: string) => `<p style="margin:0 0 10px;font-size:14px;line-height:1.5">${html}</p>`;
export const quote = (text: string) =>
  `<blockquote style="margin:8px 0 12px;padding:8px 12px;border-left:3px solid #c7d2fe;background:#f8fafc;font-size:14px;line-height:1.5;color:#334155">${esc(text)}</blockquote>`;

/** Versión de texto plano (para clientes sin HTML y filtros antispam) */
export function plain(lines: (string | false | null | undefined)[]) {
  return lines.filter((l) => l !== false && l != null).join("\n") + "\n\n— Hilara";
}

/** «12 oct» */
export function fmtDay(d: string) {
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(y, m - 1, dd).toLocaleDateString("es-CO", { day: "numeric", month: "short" });
}
