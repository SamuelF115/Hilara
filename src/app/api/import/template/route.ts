import { handleError, requireActor, requireLeader } from "@/lib/api";
import { newBook, xlsxResponse } from "@/lib/excel";
import { SUB_COLUMNS, TASK_COLUMNS } from "@/lib/importer";

/** Plantilla de Excel para importar tareas. */
export async function GET(req: Request) {
  try {
    requireLeader(await requireActor(req));
    const wb = newBook();
    const style = (ws: import("exceljs").Worksheet) => {
      const h = ws.getRow(1);
      h.font = { bold: true, color: { argb: "FFFFFFFF" } };
      h.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFB45309" } };
      ws.views = [{ state: "frozen", ySplit: 1 }];
    };

    const t = wb.addWorksheet("Tareas");
    t.columns = TASK_COLUMNS.map((c) => ({
      header: c.key === "title" ? "Título *" : c.header,
      key: c.key,
      width: { title: 34, description: 40, people: 30, subtasks: 44, tags: 20, due: 14 }[c.key as string] ?? 12,
    }));
    t.addRows([
      {
        title: "Pantalla de reportes",
        description: "Reporte mensual de ventas con filtros por fecha.",
        people: "luis@equipo.dev, sofia@equipo.dev",
        priority: "Alta",
        due: "2026-11-15",
        size: "L",
        tags: "Frontend, Reportes",
        subtasks: "",
      },
      {
        title: "Actualizar manual de usuario",
        description: "",
        people: "sofia@equipo.dev",
        priority: "Baja",
        due: "",
        size: "S",
        tags: "Documentación",
        subtasks: "Revisar capítulos; Agregar capturas; Publicar",
      },
    ]);
    style(t);
    for (let r = 2; r <= 300; r++) {
      t.getCell(`D${r}`).dataValidation = { type: "list", allowBlank: true, formulae: ['"Baja,Media,Alta,Urgente"'] };
      t.getCell(`F${r}`).dataValidation = { type: "list", allowBlank: true, formulae: ['"S,M,L,XL"'] };
    }

    const s = wb.addWorksheet("Subtareas");
    s.columns = SUB_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: { task: 30, title: 36, person: 24 }[c.key as string] ?? 14 }));
    s.addRows([
      { task: "Pantalla de reportes", title: "Diseñar la pantalla", person: "luis@equipo.dev", hours: 3, due: "" },
      { task: "Pantalla de reportes", title: "Consulta de datos", person: "sofia@equipo.dev", hours: 5, due: "2026-11-10" },
      { task: "Pantalla de reportes", title: "Pruebas", person: "", hours: 2, due: "" },
    ]);
    style(s);

    const i = wb.addWorksheet("Instrucciones");
    i.columns = [{ width: 110 }];
    [
      "CÓMO IMPORTAR TAREAS",
      "",
      "1. Llena la hoja «Tareas»: una fila por tarea. Solo «Título» es obligatorio. Borra los ejemplos.",
      "2. Responsables: emails (o nombres exactos) separados por coma. Deben existir en el equipo.",
      "3. Prioridad: Baja, Media, Alta o Urgente (si se deja vacía: Media). Tamaño: S, M, L o XL.",
      "4. Vencimiento: AAAA-MM-DD (2026-11-15) o DD/MM/AAAA (15/11/2026).",
      "5. Etiquetas: separadas por coma; las que no existan se crean.",
      "6. Subtareas simples: en la columna «Subtareas», separadas por punto y coma ( ; ).",
      "7. Subtareas con responsable, horas o fecha: usa la hoja «Subtareas» y escribe en «Tarea» el título EXACTO de la tarea.",
      "   Quien tenga una subtarea pasa a ser responsable de la tarea.",
      "8. En la app: Tablero → Importar → elige el archivo → revisa la vista previa → Importar.",
      "",
      "También se acepta un .csv con las mismas columnas de la hoja «Tareas» (sin hoja de subtareas).",
    ].forEach((line, n) => {
      const c = i.getCell(`A${n + 1}`);
      c.value = line;
      if (n === 0) c.font = { bold: true, size: 13 };
    });
    return xlsxResponse(wb, "plantilla-importar-tareas.xlsx");
  } catch (err) {
    return handleError(err);
  }
}
