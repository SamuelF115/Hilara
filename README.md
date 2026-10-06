# Team Tasks

Gestor de tareas para equipos: tablero Kanban, asignación de responsables, prioridades, fechas de vencimiento, comentarios e historial de cambios.

**Stack:** Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Drizzle ORM · SQLite/libSQL · Zod

## Requisitos

- Node.js 20 o superior

## Puesta en marcha

```bash
npm install
copy .env.example .env    # Windows (en Mac/Linux: cp). Opcional: sin .env usa file:./dev.db
npm run setup             # crea/actualiza tablas y carga datos de ejemplo (si está vacía)
npm run dev               # http://localhost:3000
```

## Acceso

- **Primera vez:** si ninguna cuenta tiene contraseña, la app abre `/setup` para crear el primer **líder**. Si usas un email que ya existe en el equipo, ese usuario pasa a ser líder.
- **Alta de personas:** un líder las agrega en **Administración** → se genera una **contraseña temporal** (se muestra una sola vez). En su primer ingreso la persona debe cambiarla.
- **Olvido de contraseña:** «¿Olvidaste tu contraseña?» en el login envía un enlace por correo (vale 1 hora, un solo uso; cierra las demás sesiones). Sin correo configurado, un administrador pulsa **Restablecer clave** → nueva clave temporal.
- **Invitación:** con correo configurado, al agregar a alguien también recibe un enlace para crear su propia contraseña (vale 72 horas).
- **Política de contraseñas:** mínimo 8 caracteres, letras y números, no puede ser una contraseña común ni contener tu nombre o correo. Los formularios muestran cada regla en vivo.
- Datos demo (`npm run setup` con base vacía): `ana@equipo.dev` (administradora), `carlos@equipo.dev` (líder), `luis@equipo.dev`, `sofia@equipo.dev` — contraseña `demo1234`.

### Vistas

| Ruta | Quién | Qué |
| --- | --- | --- |
| `/` | Líder | Tablero Kanban de todo el equipo |
| `/metricas` | Líder · Admin | Rendimiento: completadas, tiempo de ciclo, puntualidad, tiempo por etapa, por persona y prioridad, con resumen automático |
| `/admin` | Líder · Admin | Equipo, capacidad, plantillas, recurrentes, etiquetas, papelera; (admin) roles, accesos, auditoría y errores |
| `/metricas/informe` | Líder · Admin | Informe imprimible / PDF |
| `/mi-rendimiento` | Todos | Métricas personales (solo las propias) |
| `/mis-tareas` | Todos | Tareas asignadas a ti (lista o tablero), cambio rápido de estado |
| `/perfil` | Todos | Cambiar nombre y contraseña |

### Roles

| | Administrador | Líder | Miembro |
| --- | --- | --- | --- |
| Crear, editar, asignar, importar y borrar tareas | ✅ | ✅ | — |
| Aprobar / rechazar, métricas, plantillas, recurrentes, papelera | ✅ | ✅ | — |
| Capacidad (h/semana) de las personas | ✅ | ✅ | — |
| Alta/baja de personas, roles, claves, desactivar, cerrar sus sesiones | ✅ | — | — |
| Auditoría, errores, vaciar papelera | ✅ | — | — |
| Ver tareas | Todas | Todas | Solo donde es responsable |
| Marcar subtareas | Todas | Todas | Solo las suyas o las «para cualquiera» |
| Cronómetro, comentar, adjuntar | ✅ | ✅ | En sus tareas |
| Exportar | Todo | Todo | Sus tareas y sus métricas |

- Siempre debe quedar al menos un administrador activo, y nadie puede cambiar su propio rol.
- Al actualizar desde la versión anterior, los líderes que ya existían pasan a ser **Administradores** (una sola vez).

### Seguridad implementada

- Contraseñas con **scrypt** + sal aleatoria (nunca se guardan ni se devuelven en claro).
- Sesión en cookie **httpOnly**, `SameSite=Lax`, `Secure` en producción, 7 días; en BD solo se guarda el SHA-256 del token.
- Permisos verificados **en el servidor** en cada endpoint y página (no solo ocultando botones).
- Protección CSRF por verificación de `Origin`.
- Límite de intentos de login (5 por IP+email y 10 por email cada 15 min) y mensaje genérico de error.
- Cambio de contraseña cierra las demás sesiones; restablecerla cierra todas.
- Cabeceras: `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`.
- Pendiente para producción: HTTPS (lo da el hosting), límite de intentos persistente (Redis) si hay varias instancias, y backups.

## Tareas y subtareas

- El **líder** crea la tarea principal con sus **subtareas** (título, quién la hace, horas estimadas, notas y fecha límite) y la asigna a **una o varias personas**.
- **Tareas compartidas**: cada subtarea se asigna a uno de los responsables (o «Cualquiera»). Todos ven todas las subtareas, pero cada quien solo marca las suyas. El avance se ve por persona (ej. «Luis 2/3 · Sofía 1/4»).
- Los responsables marcan las subtareas. El estado se calcula solo:

  | Subtareas marcadas | Estado |
  | --- | --- |
  | Ninguna | Por hacer |
  | Al menos una | En curso |
  | Todas (de todos los responsables) | En revisión (bloqueada para el miembro) |
  | Líder aprueba | Hecho |

- **Rechazar**: el líder escribe el motivo y elige qué subtareas reabrir (se ve de quién es cada una); la tarea vuelve a «En curso» y los responsables ven el motivo.
- Si se quita a una persona de la tarea, sus subtareas pendientes quedan para «Cualquiera».
- Tareas **sin subtareas**: el responsable pulsa «Marcar como terminada» → En revisión.
- Nadie cambia el estado arrastrando: en el tablero el líder solo **reordena** dentro de cada columna.

## Proyectos y sprints

- **Proyectos** (menú «Proyectos», líderes): cada tarea pertenece a un proyecto. Todo lo que existía antes quedó en **«General»** (no se puede borrar ni archivar; las personas nuevas entran ahí).
- **Quién ve qué**: el administrador ve todos los proyectos; un líder solo los proyectos de los que es miembro (y solo gestiona sus tareas); un miembro sigue viendo solo las tareas que tiene asignadas. Quien recibe una tarea pasa a ser miembro del proyecto automáticamente.
- **Tablero**: selector de proyecto y de vista (sprint en curso, backlog, un sprint concreto o todas). Se recuerda en cada navegador. En la vista de sprint aparece una franja con fechas, días restantes, objetivo y avance.
- **Sprints** (por proyecto): se planean con nombre, objetivo y fechas; se agregan tareas desde el campo «Sprint» de cada tarea; «Iniciar» (uno en curso por proyecto) y «Cerrar». Al cerrar se guarda un **resumen** (hecho, pendiente, puntos, si se cerró tarde) y las tareas sin terminar pasan a un sprint planeado, a uno nuevo con la misma duración o al backlog.
- **Burndown** por sprint, proyecto o etiqueta (Métricas y página de Proyectos). Métricas, capacidad, exportación y resumen con IA se pueden filtrar por proyecto.
- Archivar un proyecto lo oculta de las listas; borrarlo (solo administrador) mueve sus tareas a «General».

## Calendario, cronograma, filtros y búsqueda

- **Vistas del tablero**: arriba a la izquierda, «Tablero · Calendario · Cronograma» (atajos `T`, `C`, `L`). Las tres usan el mismo proyecto, sprint y filtros.
- **Calendario** (mes o semana): cada tarea aparece el día que vence, con el color de su proyecto. Los líderes la arrastran a otro día para cambiar el vencimiento, o a la columna «Sin fecha». En la vista de sprint se sombrean sus días.
- **Cronograma (Gantt)**: barras desde la **fecha de inicio** (campo nuevo y opcional de la tarea) hasta el vencimiento, agrupadas por sprint (un proyecto) o por proyecto (todos). Relleno = avance de subtareas, borde rojo = vencida, flechas = dependencias (roja si empieza antes de que termine aquello de lo que depende). Los líderes arrastran la barra para moverla o estiran sus bordes para cambiar inicio o fin.
- **Filtro por vencimiento**: vencidas, vencen en 7 días o sin fecha.
- **Filtros guardados** (★): guarda la vista actual (proyecto, sprint y filtros) con un nombre. Cada persona tiene los suyos; un líder puede marcar «Compartir con el equipo». Borra quien lo creó (los compartidos también un administrador).
- **Búsqueda global** (`Ctrl+K` o «Buscar» en la cabecera, desde cualquier página): tareas, subtareas, comentarios, nombres de archivos, proyectos y personas. Solo muestra lo que cada quien puede ver. Enter abre la tarea; una persona abre el tablero filtrado por ella.

## Correos

- **Avisos por correo** (además de la campana): te asignaron una tarea, lista para revisión (líderes del proyecto), aprobada / cambios pedidos, te mencionaron.
- **Recordatorio diario** (7 a. m.): un solo correo con lo que vence mañana, lo que vence hoy y lo que se venció ayer. También sale en la campana.
- **Resumen semanal** (lunes 7 a. m.): a los líderes, el avance de cada proyecto (hechas, nuevas, vencidas, por revisar, sprint en curso); a todos, sus tareas de la semana.
- Cada persona elige qué correos recibe en **Mi perfil → Correos**.
- **Administración → Correo** (administradores): estado de la configuración, «Enviarme un correo de prueba», generar recordatorios o resumen al momento, reintentar fallidos y vista previa de los últimos correos.
- Los correos se envían en segundo plano (cola con reintentos: 1, 5, 30 y 120 minutos) y se guardan 90 días.
- **Configuración** en `.env` (ver `.env.example`): `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` y `APP_URL`. Sirve el correo de Hostinger (`smtp.hostinger.com`, 465) o un servicio de envío como Brevo o Resend. Sin `SMTP_HOST` no se envía nada: los correos quedan en Administración → Correo para revisarlos.
- Horario: `APP_TIMEZONE` (por defecto `America/Bogota`) y `REMINDER_HOUR` (por defecto 7). Las tareas programadas corren dentro de la app (`src/instrumentation.ts`): si la app estuvo apagada a esa hora, salen al encenderla ese mismo día.

## Tiempo real, copias de seguridad y pruebas

- **En vivo**: cuando alguien crea, edita, mueve, comenta o revisa una tarea, el tablero, «Mis tareas», la tarea abierta, la página de proyectos y la campana de los demás se actualizan al instante (Server-Sent Events, `/api/events`). El punto verde junto a la campana indica la conexión; si se corta, se reconecta solo y mientras tanto la app se refresca cada 15 s. Solo viajan identificadores: cada navegador vuelve a pedir sus datos con sus propios permisos.
- **Copias de seguridad** (servidor con SQLite en archivo): cada día a las 3 a. m. (`BACKUP_HOUR`) se copia la base (comprimida, `.db.gz`) y los adjuntos nuevos a `backups/` (`BACKUP_DIR`); se guardan las últimas 14 (`BACKUP_KEEP`). En **Administración → Copias de seguridad**: «Hacer copia ahora» y descargar. Guarda de vez en cuando una copia fuera del servidor.
  - Restaurar: apaga la app, `npm run backup:restore -- backups/teamtasks-AAAA-MM-DD_HHMM.db.gz` (guarda antes la base actual), `npm run db:push` y enciende. Si faltan adjuntos, copia `backups/uploads/*` a `uploads/`.
  - Con Turso no aplica: Turso hace sus propias copias.
- **Pruebas automáticas**: `npm test` (unitarias) y `npm run test:api` (20 pruebas de punta a punta: permisos y roles, proyectos y sprints, búsqueda y filtros, tiempo real, copias, correos y contraseñas). GitHub las corre en cada `push`.

## Más funciones

- **Plantillas**: «Guardar como plantilla» en cualquier tarea; al crear una nueva, «Usar plantilla» rellena título, descripción, responsables, etiquetas y subtareas. Se gestionan en Administración.
- **Tareas recurrentes**: al crear una tarea, «Repetir» → cada día, cada semana (día elegido) o cada mes (día 1–28), con vencimiento opcional a N días. Se crea la tarea ahora y luego una copia en cada fecha (título con la fecha, ej. «Reporte semanal · 06/10»). Se generan al abrir la app (si estuvo apagada varios días, solo se crea la más reciente). En Administración → Tareas recurrentes: pausar, crear ahora o eliminar.
- **Dependencias**: «Depende de» otras tareas. Mientras no estén Hechas, la tarea muestra 🔒 y sus responsables no pueden completarla. No se permiten ciclos.
- **Horas y cronómetro**: horas estimadas por subtarea y botón ▶ para medir el tiempo real (uno a la vez por persona; se detiene solo al marcar la subtarea; los registros de menos de 1 minuto se descartan). El cronómetro activo se ve en la cabecera. Métricas muestra horas registradas y real vs. estimado.
- **Archivos adjuntos**: en la tarea y en cada subtarea (📎). Botón «Adjuntar archivo», arrastrar y soltar, o pegar una captura con Ctrl+V. Máx. 10 MB por archivo, 5 por subida y 100 por tarea. Tipos: imágenes (png, jpg, gif, webp), PDF, Word, Excel, PowerPoint, txt, csv, md y zip. Suben el líder y los responsables (en sus subtareas o las de «cualquiera»); borra quien lo subió o un líder. Al aprobar la tarea, los miembros ya no pueden subir ni borrar.
  - Se guardan en la carpeta `uploads/` del proyecto con nombres aleatorios (la base solo guarda nombre, tipo y tamaño). **Inclúyela en los backups** junto con `dev.db`.
  - Seguridad: se valida extensión y contenido real (una página web renombrada a .png se rechaza), SVG/HTML no se aceptan, y al descargar se envían cabeceras que impiden ejecutar código.
- **Exportar**: «Exportar a Excel» en el tablero (lo que se ve con los filtros; hoja de tareas y hoja de subtareas). En Métricas: «Excel» (resumen, por persona, series, etapas, prioridad y capacidad) y «PDF» (abre un informe listo para «Guardar como PDF»).
- **Importar** (tablero → Importar): descarga la plantilla de Excel, llénala y súbela; muestra una vista previa con errores por fila y solo importa las filas válidas. Acepta .xlsx y .csv (`,` o `;`), máximo 500 tareas. Responsables por email o nombre; fechas AAAA-MM-DD o DD/MM/AAAA; crea las etiquetas que falten.
- **Papelera**: al eliminar una tarea va a la papelera (con «Deshacer» durante 10 s). Se restaura o se borra definitivamente desde Administración → Papelera; a los 30 días se borra sola con sus archivos.
- **Auditoría** (solo administradores): ingresos y fallidos, cambios de rol, altas/bajas, claves restablecidas, sesiones cerradas, borrados, importaciones… con IP. Se guarda 1 año.
- **Sesiones activas** (Mi perfil): lista de dispositivos con la cuenta abierta; cerrar uno o «Cerrar sesión en todos los demás». Un administrador puede cerrar todas las sesiones de otra persona.
- **Burndown por etiqueta** (Métricas): también sirve una etiqueta como alcance. Con fecha meta (Administración → Etiquetas) muestra la línea ideal y un pronóstico de fin según el ritmo de las últimas 2 semanas. En puntos, tareas u horas estimadas.
- **Carga vs. capacidad** (Métricas): horas estimadas pendientes de los próximos 7 días frente a las horas por semana de cada persona (40 por defecto; se ajusta en Administración, columna «h/sem»). Descuenta el tiempo ya registrado y avisa de lo que no tiene estimación.
- **Reordenar subtareas**: el líder las arrastra (⋮⋮) o usa ▲ ▼ en una tarea ya creada.
- **Notificaciones (campana)**: avisan cuando te asignan una tarea, te mencionan, una tarea queda lista para revisión (a los líderes), o la aprueban / piden cambios (a los responsables). El número de pendientes también aparece en la pestaña del navegador.
- **Menciones**: escribe `@` en un comentario y elige a la persona (solo líderes y responsables de esa tarea, que son quienes la ven).
- **Foto de perfil**: en «Mi perfil» → «Subir foto» (se recorta cuadrada en tu navegador; PNG, JPG o WebP).
- **Modo oscuro**: menú de usuario → Tema: Auto (sigue Windows / el celular), Claro u Oscuro. Se recuerda en cada navegador.
- **Instalar como app (PWA)**: en Chrome/Edge, icono «Instalar» en la barra de direcciones; en el celular, «Agregar a pantalla de inicio». Sin conexión muestra un aviso en lugar de un error. *Para instalarla desde otro dispositivo hace falta HTTPS (llegará con el hosting); en el mismo PC funciona con localhost.*
- **Atajos de teclado**: `N` nueva tarea, `/` buscar, `Esc` cerrar, `Ctrl+Enter` enviar comentario, `?` ver la lista.
- **Guía rápida**: se muestra la primera vez que alguien entra (distinta para líder y miembro); se puede volver a ver desde el menú de usuario.
- **IA (opcional)**: con `ANTHROPIC_API_KEY` en `.env` aparecen «✨ Sugerir subtareas con IA» (al crear o editar una tarea; propone pasos, horas y reparto, y tú eliges cuáles agregar) y «✨ Redactar resumen» en Métricas (texto editable para enviar a gerencia). Sin la clave, los botones no aparecen. Límite: 30 consultas de IA por persona y hora. La clave se crea en console.anthropic.com y se paga por uso.
- **Duplicar**: copia la tarea con responsables, etiquetas, dependencias y subtareas sin marcar.
- **Etiquetas** de color (Backend, Diseño…): se crean desde la tarea o en Administración; filtro por etiqueta en el tablero.
- **Tamaño** S/M/L/XL (1/2/3/5 puntos): las métricas suman puntos completados, no solo cantidad.
- **Archivado automático**: las tareas «Hecho» hace más de 14 días se ocultan del tablero («+N archivadas» para verlas). Ajustable en `ARCHIVE_AFTER_DAYS`.
- **Comentarios de miembros** en sus propias tareas.
- **Tasa de rechazo** por persona y del equipo en Métricas.
- **Mi rendimiento** (`/mi-rendimiento`): cada miembro ve sus propias métricas, sin comparativas.
- **Desactivar usuario**: corta el acceso y cierra sesiones, conservando historial y métricas; se puede reactivar.
- **Monitoreo de errores**: los fallos del servidor y del navegador quedan en Administración → «Errores recientes» (30 días).

## Funcionalidades

- **Descripción estructurada** con Markdown: títulos, negritas, listas, checklists, código y enlaces; barra de formato, vista previa y plantilla (Objetivo · Pasos · Criterios de aceptación · Recursos).
- **Kanban** con 4 columnas (Por hacer · En curso · En revisión · Hecho); arrastra tarjetas para mover o reordenar.
- **Asignación**: uno o varios responsables por tarea, filtro por persona, "Mis tareas" y carga activa por miembro en el pie.
- **Prioridad** (Baja/Media/Alta/Urgente) y **vencimiento**, con tareas vencidas resaltadas en rojo.
- **Comentarios** por tarea e **historial** automático (creación, movimientos, reasignaciones, cambios de prioridad/fecha).
- **Equipo**: alta y baja de personas desde Administración (al borrar a alguien, sus tareas quedan sin asignar).
- Búsqueda por texto y refresco automático cada 15 s para ver los cambios del resto del equipo.

## Métricas

- **Tiempo de ciclo**: desde que la tarea pasa a «En curso» hasta que se marca «Hecho» (se reporta la mediana).
- **A tiempo**: completada en o antes de su fecha límite (zona horaria del servidor).
- **Tareas compartidas**: cuentan como completadas para cada responsable; los puntos de tamaño se reparten entre ellos (una L de 3 pts entre 3 personas = 1 pt c/u).
- **Tiempo por etapa**: horas que las tareas completadas pasaron en Por hacer / En curso / En revisión, a partir del historial.
- Las tareas creadas antes de esta versión se completan automáticamente desde el historial existente (si una tarea no tiene movimientos registrados, su tiempo queda en 0).
- Para ver la demo con 90 días de historial sin tocar tus datos (PowerShell):
  ```powershell
  $env:DATABASE_URL="file:./demo.db"; npm run setup; npm run dev
  ```
  Al terminar, cierra esa terminal (la variable solo vive en ella).

## Scripts

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo |
| `npm run build` / `npm start` | Build y servidor de producción |
| `npm run typecheck` | Chequeo de tipos |
| `npm run db:push` | Actualiza la base de datos al esquema actual (solo agrega tablas/columnas que falten; nunca borra datos). Córrelo tras cada actualización de la app |
| `npm run db:seed` | Carga datos de ejemplo (solo si la base está vacía) |
| `npm run db:studio` | Explorador visual de la base (Drizzle Studio) |
| `npm test` | Pruebas unitarias (política de contraseñas, fechas) |
| `npm run test:api` | Pruebas de punta a punta de la API: base y correo de prueba propios, no tocan tus datos (corre `npm run build` antes) |
| `npm run backup:restore -- <archivo>` | Restaura una copia de seguridad (con la app apagada) |

## Estructura

```
src/
  app/
    page.tsx                  # tablero
    api/
      tasks/                  # GET (filtros ?assigneeId=&priority=&q=) · POST
      tasks/[id]/             # GET (con comentarios e historial) · PATCH · DELETE
      tasks/[id]/move/        # POST { status, index } → reordenar dentro de la columna (líder)
      tasks/[id]/duplicate/   # POST → copia
      tasks/[id]/review/      # POST aprobar / rechazar
      templates/              # GET · POST  (templates/[id]: DELETE)
      recurring/              # GET  (recurring/[id]: PATCH pausar/crear ahora · DELETE)
      timer/                  # GET actual · POST { action: start|stop }
      tasks/[id]/attachments/ # POST multipart (files, subtaskId?)
      attachments/[id]/       # GET ver/descargar (?download=1) · DELETE
      tasks/[id]/subtasks/order/ # PUT { ids } → nuevo orden (líder)
      notifications/          # GET últimos avisos · POST { all } | { ids } marcar leídos
      me/avatar/              # POST foto · DELETE  (users/[id]/avatar: GET)
      ai/                     # GET ¿IA activa? · ai/subtasks POST · ai/summary POST
      export/tasks/           # POST { ids? } → .xlsx    export/metrics/  GET ?days&userId → .xlsx
      import/                 # POST multipart (file, mode=preview|commit) · import/template GET
      trash/                  # GET · DELETE (vaciar)   trash/[id]: POST restaurar · DELETE borrar
      audit/                  # GET ?q&action&before (admin)
      me/sessions/            # GET · DELETE (los demás)   me/sessions/[id]: DELETE
      metrics/burndown/       # GET ?tagId&unit=points|tasks|hours    metrics/capacity/ GET
      tasks/[id]/comments/    # GET · POST
      users/                  # GET · POST
      users/[id]/             # PATCH · DELETE
  components/                 # Board, TaskCard, TaskModal, UsersModal, ...
  db/                         # schema.ts (Drizzle), conexión, seed
  lib/                        # constantes, validación (Zod), helpers
```

El usuario actual se identifica por la cookie de sesión `tt_session`.

## Repositorio y revisión automática (GitHub)

- El código vive en un repositorio **privado** de GitHub. Nunca se suben: `.env` (secretos), la base de datos (`*.db`), la carpeta `uploads/` ni documentos de trabajo (`.xlsx`, `.docx`) — ver `.gitignore`.
- **CI** (`.github/workflows/ci.yml`): en cada `push` a `main` y en cada pull request, GitHub instala dependencias, revisa los tipos, crea una base de datos de prueba con datos demo, compila y comprueba que la app arranca. El resultado se ve en la pestaña **Actions** (✓ verde / ✗ roja) y llega por correo si falla.
- Flujo de trabajo diario:
  ```powershell
  git add .
  git commit -m "Describe el cambio"
  git push
  ```

## Producción

La conexión usa libSQL, así que puedes pasar de SQLite local a **Turso** sin tocar código:

```
DATABASE_URL="libsql://<tu-db>.turso.io"
DATABASE_AUTH_TOKEN="<token>"
```

Luego `npm run db:push` y despliega (Vercel, Railway, etc.). En hostings serverless el SQLite en archivo no persiste, así que ahí usa Turso. Lo mismo con los adjuntos: en serverless hay que cambiar `src/lib/storage.ts` por un almacenamiento externo (S3, Cloudflare R2, Vercel Blob); en un servidor con disco basta con `UPLOADS_DIR` apuntando a una carpeta persistente.

### Servidor propio (VPS)

- Variables en `.env`: `DATABASE_URL="file:/ruta/persistente/teamtasks.db"`, `UPLOADS_DIR`, `BACKUP_DIR`, `APP_URL` y los datos de correo.
- Mantener la app encendida con **pm2** (`pm2 start npm --name team-tasks -- start`) y **una sola instancia** (el tiempo real y las tareas programadas viven en el proceso).
- Detrás de **nginx** con HTTPS: para el tiempo real, en la ruta `/api/events` usar `proxy_buffering off;` y `proxy_read_timeout 1h;` (la app ya envía `X-Accel-Buffering: no`).

## Próximos pasos sugeridos

- Proyectos/tableros múltiples.
- Notificaciones por email al asignar una tarea.
