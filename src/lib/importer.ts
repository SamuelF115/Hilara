import "server-only";
import ExcelJS from "exceljs";
import { db, schema } from "@/db";
import { PRIORITY_LABELS, SIZES, type Priority, type Size } from "./constants";
import type { NewTaskInput } from "./tasks";

export const MAX_IMPORT_ROWS = 500;

export const TASK_COLUMNS = [
  { key: "title", header: "Título", aliases: ["titulo", "tarea", "title", "nombre"] },
  { key: "description", header: "Descripción", aliases: ["descripcion", "description", "detalle"] },
  { key: "people", header: "Responsables", aliases: ["responsable", "responsables", "asignado", "asignados", "assignee"] },
  { key: "priority", header: "Prioridad", aliases: ["prioridad", "priority"] },
  { key: "due", header: "Vencimiento", aliases: ["vencimiento", "fecha", "fecha limite", "due", "fecha límite"] },
  { key: "size", header: "Tamaño", aliases: ["tamano", "tamaño", "size", "talla"] },
  { key: "tags", header: "Etiquetas", aliases: ["etiquetas", "etiqueta", "tags"] },
  { key: "subtasks", header: "Subtareas", aliases: ["subtareas", "subtasks", "pasos"] },
] as const;

export const SUB_COLUMNS = [
  { key: "task", header: "Tarea", aliases: ["tarea", "titulo de la tarea", "task"] },
  { key: "title", header: "Subtarea", aliases: ["subtarea", "titulo", "subtask"] },
  { key: "person", header: "Responsable", aliases: ["responsable", "asignado", "email"] },
  { key: "hours", header: "Horas estimadas", aliases: ["horas", "horas estimadas", "estimacion", "hours"] },
  { key: "due", header: "Fecha límite", aliases: ["fecha limite", "fecha límite", "vencimiento", "due"] },
] as const;

const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[*:]/g, "").trim();

type Raw = Record<string, string>;

/** Texto plano de una celda de Excel (fechas → YYYY-MM-DD). */
function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
    if ("text" in v && typeof v.text === "string") return v.text;
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
    if ("hyperlink" in v) return String((v as { hyperlink: string }).hyperlink);
    return "";
  }
  return String(v).trim();
}

/** Asocia encabezados del archivo con nuestras columnas (acepta variantes y acentos). */
function mapHeaders(headers: string[], cols: readonly { key: string; header: string; aliases: readonly string[] }[]) {
  const map: Record<number, string> = {};
  headers.forEach((h, i) => {
    const n = norm(h);
    const c = cols.find((c) => norm(c.header) === n || c.aliases.some((a) => norm(a) === n));
    if (c) map[i] = c.key;
  });
  return map;
}

function toRows(matrix: string[][], cols: readonly { key: string; header: string; aliases: readonly string[] }[]) {
  const headerIdx = matrix.findIndex((r) => r.some((c) => c.trim()));
  if (headerIdx < 0) return { rows: [] as (Raw & { _row: number })[], found: [] as string[] };
  const map = mapHeaders(matrix[headerIdx], cols);
  const rows = matrix
    .slice(headerIdx + 1)
    .map((r, i) => {
      const o: Raw & { _row: number } = { _row: headerIdx + i + 2 } as Raw & { _row: number };
      for (const [idx, key] of Object.entries(map)) o[key] = (r[Number(idx)] ?? "").trim();
      return o;
    })
    .filter((o) => Object.entries(o).some(([k, v]) => k !== "_row" && v));
  return { rows, found: Object.values(map) };
}

/** CSV simple (comillas, separador , o ; detectado). */
function parseCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, "");
  const first = clean.split(/\r?\n/)[0] ?? "";
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ";" : ",";
  const out: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (q) {
      if (c === '"' && clean[i + 1] === '"') (cur += '"'), i++;
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) row.push(cur), (cur = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && clean[i + 1] === "\n") i++;
      row.push(cur), out.push(row), (row = []), (cur = "");
    } else cur += c;
  }
  if (cur || row.length) row.push(cur), out.push(row);
  return out;
}

async function sheetMatrix(ws: ExcelJS.Worksheet) {
  const m: string[][] = [];
  ws.eachRow({ includeEmpty: true }, (r, n) => {
    const vals = (r.values as ExcelJS.CellValue[]).slice(1).map(cellText);
    m[n - 1] = vals;
  });
  return Array.from(m, (r) => r ?? []);
}

export async function readFile(name: string, bytes: Uint8Array) {
  if (/\.csv$/i.test(name)) {
    const text = new TextDecoder("utf-8").decode(bytes);
    return { tasks: toRows(parseCsv(text), TASK_COLUMNS), subs: { rows: [], found: [] as string[] } };
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  const tSheet = wb.worksheets.find((w) => norm(w.name) === "tareas") ?? wb.worksheets[0];
  const sSheet = wb.worksheets.find((w) => norm(w.name) === "subtareas");
  return {
    tasks: toRows(await sheetMatrix(tSheet), TASK_COLUMNS),
    subs: sSheet ? toRows(await sheetMatrix(sSheet), SUB_COLUMNS) : { rows: [], found: [] as string[] },
  };
}

// ─── Validación ─────────────────────────────────────────────────────────────

const PRIO_BY_TEXT: Record<string, Priority> = Object.fromEntries(
  Object.entries(PRIORITY_LABELS).flatMap(([k, v]) => [
    [norm(v), k as Priority],
    [norm(k), k as Priority],
  ]),
);

function parseDate(s: string): string | null | undefined {
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // dd/mm/aaaa (Colombia)
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return undefined;
}
const validDate = (s: string) => !isNaN(new Date(`${s}T12:00:00`).getTime());

export type PreviewRow = {
  row: number;
  title: string;
  description: string;
  assignees: string[];
  priority: Priority;
  dueDate: string | null;
  size: Size | null;
  tags: string[];
  subtasks: { title: string; assignee: string | null; hours: number | null }[];
  errors: string[];
  warnings: string[];
};

export async function validate(parsed: Awaited<ReturnType<typeof readFile>>) {
  const errors: string[] = [];
  if (!parsed.tasks.found.includes("title"))
    errors.push("No encontré la columna «Título». Usa la plantilla o pon «Título» en la primera fila.");
  if (parsed.tasks.rows.length > MAX_IMPORT_ROWS) errors.push(`El archivo tiene más de ${MAX_IMPORT_ROWS} tareas; divídelo en varios.`);

  const [users, tags] = await Promise.all([
    db.select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, disabledAt: schema.users.disabledAt }).from(schema.users),
    db.select({ id: schema.tags.id, name: schema.tags.name }).from(schema.tags),
  ]);
  const byEmail = new Map(users.map((u) => [u.email.toLowerCase(), u]));
  const byName = new Map(users.map((u) => [norm(u.name), u]));
  const tagByName = new Map(tags.map((t) => [norm(t.name), t]));

  function person(ref: string, problems: string[]) {
    const u = byEmail.get(ref.toLowerCase()) ?? byName.get(norm(ref));
    if (!u) return problems.push(`no existe la persona «${ref}»`), null;
    if (u.disabledAt) return problems.push(`${u.name} está desactivado`), null;
    return u;
  }

  // subtareas de la segunda hoja agrupadas por título de tarea
  const subsByTask = new Map<string, Raw[]>();
  for (const s of parsed.subs.rows) {
    const k = norm(s.task ?? "");
    if (!k || !s.title) continue;
    subsByTask.set(k, [...(subsByTask.get(k) ?? []), s]);
  }

  const newTags = new Set<string>();
  const rows: PreviewRow[] = parsed.tasks.rows.slice(0, MAX_IMPORT_ROWS).map((r) => {
    const errs: string[] = [];
    const warns: string[] = [];
    const title = (r.title ?? "").slice(0, 200);
    if (!title) errs.push("falta el título");

    const assignees = (r.people ?? "")
      .split(/[,;\n]/)
      .map((x) => x.trim())
      .filter(Boolean)
      .map((x) => person(x, errs))
      .filter((u): u is NonNullable<typeof u> => !!u);

    let priority: Priority = "MEDIUM";
    if (r.priority) {
      const p = PRIO_BY_TEXT[norm(r.priority)];
      if (p) priority = p;
      else warns.push(`prioridad «${r.priority}» no reconocida: se usa Media`);
    }

    const d = parseDate(r.due ?? "");
    let dueDate: string | null = null;
    if (d === undefined || (d && !validDate(d))) errs.push(`fecha «${r.due}» no válida (usa AAAA-MM-DD o DD/MM/AAAA)`);
    else dueDate = d;

    let size: Size | null = null;
    if (r.size) {
      const s = r.size.trim().toUpperCase().split(/\s/)[0] as Size;
      if ((SIZES as readonly string[]).includes(s)) size = s;
      else warns.push(`tamaño «${r.size}» no reconocido (S, M, L o XL)`);
    }

    const tagNames = (r.tags ?? "").split(/[,;]/).map((x) => x.trim()).filter(Boolean).slice(0, 20);
    for (const t of tagNames) if (!tagByName.has(norm(t))) newTags.add(t);

    const subtasks: PreviewRow["subtasks"] = (r.subtasks ?? "")
      .split(/[;\n]/)
      .map((x) => x.trim())
      .filter(Boolean)
      .map((x) => ({ title: x.slice(0, 200), assignee: null, hours: null }));
    for (const s of subsByTask.get(norm(title)) ?? []) {
      const who = s.person ? person(s.person, errs) : null;
      if (who && !assignees.some((a) => a.id === who.id)) assignees.push(who); // quien tiene una subtarea pasa a ser responsable
      const h = s.hours ? Number(String(s.hours).replace(",", ".")) : null;
      if (s.hours && (h === null || isNaN(h) || h < 0 || h > 1000)) warns.push(`horas «${s.hours}» no válidas en «${s.title}»`);
      subtasks.push({ title: s.title.slice(0, 200), assignee: who?.id ?? null, hours: h !== null && !isNaN(h) && h >= 0 && h <= 1000 ? h : null });
    }
    if (subtasks.length > 100) errs.push("más de 100 subtareas");

    return {
      row: r._row,
      title,
      description: (r.description ?? "").slice(0, 20000),
      assignees: assignees.map((a) => a.id),
      assigneeNames: assignees.map((a) => a.name),
      priority,
      dueDate,
      size,
      tags: tagNames,
      subtasks,
      errors: [...new Set(errs)],
      warnings: warns,
    } as PreviewRow & { assigneeNames: string[] };
  });

  // subtareas de la hoja 2 cuya tarea no existe en la hoja 1
  const titles = new Set(rows.map((r) => norm(r.title)));
  const orphan = [...subsByTask.keys()].filter((k) => !titles.has(k));
  if (orphan.length) errors.push(`${orphan.length} subtarea(s) de la hoja «Subtareas» no coinciden con ninguna tarea por título.`);

  return { errors, rows, newTags: [...newTags] };
}

/** Convierte una fila válida al formato de createTask. */
export function toTaskInput(r: PreviewRow, tagIds: Map<string, string>): NewTaskInput {
  return {
    title: r.title,
    description: r.description,
    priority: r.priority,
    dueDate: r.dueDate,
    size: r.size,
    assigneeIds: r.assignees,
    tagIds: r.tags.map((t) => tagIds.get(norm(t))).filter((x): x is string => !!x),
    subtasks: r.subtasks.map((s) => ({ title: s.title, assigneeId: s.assignee, estimateHours: s.hours })),
  };
}
export { norm as normalizeName };
