/**
 * Actualiza la base de datos al esquema actual SIN reconstruir ni borrar tablas.
 * Idempotente: crea lo que falta (tablas, columnas, índices) y no toca lo demás.
 *
 *   npm run db:push
 *
 * Al agregar una columna nueva al esquema (src/db/schema.ts), añádela también en COLUMNS.
 */
import "dotenv/config";
import { createClient } from "@libsql/client";

const url = process.env.DATABASE_URL ?? "file:./dev.db";
const client = createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN });

const NOW = "(unixepoch() * 1000)";

/** Tablas completas (para una base nueva). */
const TABLES: Record<string, string> = {
  users: `CREATE TABLE IF NOT EXISTS users (
    id text PRIMARY KEY NOT NULL,
    name text NOT NULL,
    email text NOT NULL,
    color text DEFAULT '#b45309' NOT NULL,
    role text DEFAULT 'MEMBER' NOT NULL,
    password_hash text,
    must_change_password integer DEFAULT 0 NOT NULL,
    last_login_at integer,
    disabled_at integer,
    avatar_key text,
    avatar_updated_at integer,
    onboarded_at integer,
    created_at integer DEFAULT ${NOW} NOT NULL
  )`,
  sessions: `CREATE TABLE IF NOT EXISTS sessions (
    id text PRIMARY KEY NOT NULL,
    user_id text NOT NULL REFERENCES users(id) ON DELETE cascade,
    expires_at integer NOT NULL,
    created_at integer DEFAULT ${NOW} NOT NULL
  )`,
  tasks: `CREATE TABLE IF NOT EXISTS tasks (
    id text PRIMARY KEY NOT NULL,
    title text NOT NULL,
    description text DEFAULT '' NOT NULL,
    status text DEFAULT 'TODO' NOT NULL,
    priority text DEFAULT 'MEDIUM' NOT NULL,
    due_date text,
    position real DEFAULT 0 NOT NULL,
    started_at integer,
    completed_at integer,
    review_note text,
    size text,
    assignee_id text REFERENCES users(id) ON DELETE set null,
    created_by_id text REFERENCES users(id) ON DELETE set null,
    created_at integer DEFAULT ${NOW} NOT NULL,
    updated_at integer DEFAULT ${NOW} NOT NULL
  )`,
  subtasks: `CREATE TABLE IF NOT EXISTS subtasks (
    id text PRIMARY KEY NOT NULL,
    task_id text NOT NULL REFERENCES tasks(id) ON DELETE cascade,
    title text NOT NULL,
    description text DEFAULT '' NOT NULL,
    due_date text,
    position real DEFAULT 0 NOT NULL,
    done integer DEFAULT 0 NOT NULL,
    done_at integer,
    done_by_id text REFERENCES users(id) ON DELETE set null,
    assignee_id text REFERENCES users(id) ON DELETE set null,
    estimate_hours real,
    created_at integer DEFAULT ${NOW} NOT NULL
  )`,
  tags: `CREATE TABLE IF NOT EXISTS tags (
    id text PRIMARY KEY NOT NULL,
    name text NOT NULL,
    color text DEFAULT '#64748b' NOT NULL,
    created_at integer DEFAULT ${NOW} NOT NULL
  )`,
  task_tags: `CREATE TABLE IF NOT EXISTS task_tags (
    task_id text NOT NULL REFERENCES tasks(id) ON DELETE cascade,
    tag_id text NOT NULL REFERENCES tags(id) ON DELETE cascade,
    PRIMARY KEY (task_id, tag_id)
  )`,
  error_logs: `CREATE TABLE IF NOT EXISTS error_logs (
    id text PRIMARY KEY NOT NULL,
    source text NOT NULL,
    message text NOT NULL,
    detail text DEFAULT '' NOT NULL,
    path text,
    user_id text,
    created_at integer DEFAULT ${NOW} NOT NULL
  )`,
  task_assignees: `CREATE TABLE IF NOT EXISTS task_assignees (
    task_id text NOT NULL REFERENCES tasks(id) ON DELETE cascade,
    user_id text NOT NULL REFERENCES users(id) ON DELETE cascade,
    PRIMARY KEY (task_id, user_id)
  )`,
  task_dependencies: `CREATE TABLE IF NOT EXISTS task_dependencies (
    task_id text NOT NULL REFERENCES tasks(id) ON DELETE cascade,
    depends_on_id text NOT NULL REFERENCES tasks(id) ON DELETE cascade,
    PRIMARY KEY (task_id, depends_on_id)
  )`,
  task_templates: `CREATE TABLE IF NOT EXISTS task_templates (
    id text PRIMARY KEY NOT NULL,
    name text NOT NULL,
    payload text NOT NULL,
    created_by_id text REFERENCES users(id) ON DELETE set null,
    created_at integer DEFAULT ${NOW} NOT NULL
  )`,
  recurring_rules: `CREATE TABLE IF NOT EXISTS recurring_rules (
    id text PRIMARY KEY NOT NULL,
    name text NOT NULL,
    frequency text NOT NULL,
    weekday integer,
    month_day integer,
    due_in_days integer,
    payload text NOT NULL,
    active integer DEFAULT 1 NOT NULL,
    next_run_at integer NOT NULL,
    last_run_at integer,
    created_by_id text REFERENCES users(id) ON DELETE set null,
    created_at integer DEFAULT ${NOW} NOT NULL
  )`,
  time_entries: `CREATE TABLE IF NOT EXISTS time_entries (
    id text PRIMARY KEY NOT NULL,
    task_id text NOT NULL REFERENCES tasks(id) ON DELETE cascade,
    subtask_id text REFERENCES subtasks(id) ON DELETE set null,
    user_id text NOT NULL REFERENCES users(id) ON DELETE cascade,
    started_at integer NOT NULL,
    ended_at integer,
    created_at integer DEFAULT ${NOW} NOT NULL
  )`,
  attachments: `CREATE TABLE IF NOT EXISTS attachments (
    id text PRIMARY KEY NOT NULL,
    task_id text NOT NULL REFERENCES tasks(id) ON DELETE cascade,
    subtask_id text REFERENCES subtasks(id) ON DELETE set null,
    uploader_id text REFERENCES users(id) ON DELETE set null,
    file_name text NOT NULL,
    mime_type text NOT NULL,
    size integer NOT NULL,
    storage_key text NOT NULL,
    created_at integer DEFAULT ${NOW} NOT NULL
  )`,
  notifications: `CREATE TABLE IF NOT EXISTS notifications (
    id text PRIMARY KEY NOT NULL,
    user_id text NOT NULL REFERENCES users(id) ON DELETE cascade,
    type text NOT NULL,
    task_id text REFERENCES tasks(id) ON DELETE cascade,
    actor_id text REFERENCES users(id) ON DELETE set null,
    message text NOT NULL,
    read_at integer,
    created_at integer DEFAULT ${NOW} NOT NULL
  )`,
  projects: `CREATE TABLE IF NOT EXISTS projects (
    id text PRIMARY KEY NOT NULL,
    name text NOT NULL,
    color text DEFAULT '#b45309' NOT NULL,
    description text DEFAULT '' NOT NULL,
    target_date text,
    archived_at integer,
    created_by_id text REFERENCES users(id) ON DELETE set null,
    created_at integer DEFAULT ${NOW} NOT NULL
  )`,
  project_members: `CREATE TABLE IF NOT EXISTS project_members (
    project_id text NOT NULL REFERENCES projects(id) ON DELETE cascade,
    user_id text NOT NULL REFERENCES users(id) ON DELETE cascade,
    PRIMARY KEY (project_id, user_id)
  )`,
  sprints: `CREATE TABLE IF NOT EXISTS sprints (
    id text PRIMARY KEY NOT NULL,
    project_id text NOT NULL REFERENCES projects(id) ON DELETE cascade,
    name text NOT NULL,
    goal text DEFAULT '' NOT NULL,
    start_date text NOT NULL,
    end_date text NOT NULL,
    status text DEFAULT 'PLANNED' NOT NULL,
    started_at integer,
    closed_at integer,
    report text,
    created_at integer DEFAULT ${NOW} NOT NULL
  )`,
  audit_logs: `CREATE TABLE IF NOT EXISTS audit_logs (
    id text PRIMARY KEY NOT NULL,
    actor_id text REFERENCES users(id) ON DELETE set null,
    actor_name text,
    action text NOT NULL,
    target_type text,
    target_id text,
    summary text NOT NULL,
    details text,
    ip text,
    created_at integer DEFAULT ${NOW} NOT NULL
  )`,
  email_outbox: `CREATE TABLE IF NOT EXISTS email_outbox (
    id text PRIMARY KEY NOT NULL,
    to_email text NOT NULL,
    to_user_id text REFERENCES users(id) ON DELETE set null,
    kind text NOT NULL,
    subject text NOT NULL,
    html text NOT NULL,
    text text NOT NULL,
    status text DEFAULT 'PENDING' NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    last_error text,
    send_after integer NOT NULL,
    sent_at integer,
    created_at integer DEFAULT ${NOW} NOT NULL
  )`,
  password_resets: `CREATE TABLE IF NOT EXISTS password_resets (
    id text PRIMARY KEY NOT NULL,
    user_id text NOT NULL REFERENCES users(id) ON DELETE cascade,
    token_hash text NOT NULL,
    expires_at integer NOT NULL,
    used_at integer,
    ip text,
    created_at integer DEFAULT ${NOW} NOT NULL
  )`,
  saved_filters: `CREATE TABLE IF NOT EXISTS saved_filters (
    id text PRIMARY KEY NOT NULL,
    user_id text NOT NULL REFERENCES users(id) ON DELETE cascade,
    name text NOT NULL,
    shared integer DEFAULT 0 NOT NULL,
    payload text NOT NULL,
    created_at integer DEFAULT ${NOW} NOT NULL
  )`,
  app_meta: `CREATE TABLE IF NOT EXISTS app_meta (
    key text PRIMARY KEY NOT NULL,
    value text
  )`,
  comments: `CREATE TABLE IF NOT EXISTS comments (
    id text PRIMARY KEY NOT NULL,
    body text NOT NULL,
    task_id text NOT NULL REFERENCES tasks(id) ON DELETE cascade,
    author_id text REFERENCES users(id) ON DELETE set null,
    created_at integer DEFAULT ${NOW} NOT NULL
  )`,
  activities: `CREATE TABLE IF NOT EXISTS activities (
    id text PRIMARY KEY NOT NULL,
    type text NOT NULL,
    message text NOT NULL,
    from_status text,
    to_status text,
    task_id text NOT NULL REFERENCES tasks(id) ON DELETE cascade,
    actor_id text REFERENCES users(id) ON DELETE set null,
    created_at integer DEFAULT ${NOW} NOT NULL
  )`,
};

/** Columnas añadidas en versiones posteriores (para bases existentes). */
const COLUMNS: [table: string, column: string, ddl: string][] = [
  ["users", "role", "text DEFAULT 'MEMBER' NOT NULL"],
  ["users", "password_hash", "text"],
  ["users", "must_change_password", "integer DEFAULT 0 NOT NULL"],
  ["users", "last_login_at", "integer"],
  ["users", "avatar_key", "text"],
  ["users", "avatar_updated_at", "integer"],
  ["users", "onboarded_at", "integer"],
  ["users", "weekly_hours", "real"],
  ["sessions", "user_agent", "text"],
  ["sessions", "ip", "text"],
  ["sessions", "last_seen_at", "integer"],
  ["tasks", "deleted_at", "integer"],
  ["tasks", "deleted_by_id", "text REFERENCES users(id) ON DELETE set null"],
  ["tags", "target_date", "text"],
  ["tasks", "project_id", "text REFERENCES projects(id) ON DELETE set null"],
  ["tasks", "sprint_id", "text REFERENCES sprints(id) ON DELETE set null"],
  ["tasks", "start_date", "text"],
  ["users", "email_prefs", "text"],
  ["tasks", "started_at", "integer"],
  ["tasks", "completed_at", "integer"],
  ["tasks", "review_note", "text"],
  ["tasks", "size", "text"],
  ["users", "disabled_at", "integer"],
  ["subtasks", "assignee_id", "text"],
  ["subtasks", "estimate_hours", "real"],
  ["activities", "from_status", "text"],
  ["activities", "to_status", "text"],
];

const INDEXES = [
  "CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users (email)",
  "CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id)",
  "CREATE INDEX IF NOT EXISTS tasks_status_position_idx ON tasks (status, position)",
  "CREATE INDEX IF NOT EXISTS tasks_assignee_idx ON tasks (assignee_id)",
  "CREATE INDEX IF NOT EXISTS comments_task_idx ON comments (task_id)",
  "CREATE INDEX IF NOT EXISTS subtasks_task_idx ON subtasks (task_id, position)",
  "CREATE UNIQUE INDEX IF NOT EXISTS tags_name_unique ON tags (name)",
  "CREATE INDEX IF NOT EXISTS task_tags_tag_idx ON task_tags (tag_id)",
  "CREATE INDEX IF NOT EXISTS error_logs_created_idx ON error_logs (created_at)",
  "CREATE INDEX IF NOT EXISTS task_assignees_user_idx ON task_assignees (user_id)",
  "CREATE INDEX IF NOT EXISTS task_deps_on_idx ON task_dependencies (depends_on_id)",
  "CREATE INDEX IF NOT EXISTS time_entries_task_idx ON time_entries (task_id)",
  "CREATE INDEX IF NOT EXISTS time_entries_user_idx ON time_entries (user_id, ended_at)",
  "CREATE INDEX IF NOT EXISTS attachments_task_idx ON attachments (task_id)",
  "CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, read_at)",
  "CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs (created_at)",
  "CREATE INDEX IF NOT EXISTS tasks_deleted_idx ON tasks (deleted_at)",
  "CREATE INDEX IF NOT EXISTS project_members_user_idx ON project_members (user_id)",
  "CREATE INDEX IF NOT EXISTS sprints_project_idx ON sprints (project_id)",
  "CREATE INDEX IF NOT EXISTS tasks_project_idx ON tasks (project_id, sprint_id)",
  "CREATE INDEX IF NOT EXISTS saved_filters_user_idx ON saved_filters (user_id)",
  "CREATE INDEX IF NOT EXISTS email_outbox_status_idx ON email_outbox (status, send_after)",
  "CREATE INDEX IF NOT EXISTS email_outbox_created_idx ON email_outbox (created_at)",
  "CREATE UNIQUE INDEX IF NOT EXISTS password_resets_token_unique ON password_resets (token_hash)",
  "CREATE INDEX IF NOT EXISTS password_resets_user_idx ON password_resets (user_id)",
  "CREATE INDEX IF NOT EXISTS tasks_due_idx ON tasks (due_date)",
  "CREATE INDEX IF NOT EXISTS activities_task_idx ON activities (task_id)",
  "CREATE INDEX IF NOT EXISTS activities_type_created_idx ON activities (type, created_at)",
];

async function columnsOf(table: string) {
  const r = await client.execute(`PRAGMA table_info(${table})`);
  return new Set(r.rows.map((row) => String(row.name)));
}

async function main() {
  const changes: string[] = [];
  const existing = new Set(
    (await client.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows.map((r) => String(r.name)),
  );

  for (const [name, ddl] of Object.entries(TABLES)) {
    if (!existing.has(name)) {
      await client.execute(ddl);
      changes.push(`tabla ${name}`);
    }
  }
  for (const [table, column, ddl] of COLUMNS) {
    if (!(await columnsOf(table)).has(column)) {
      await client.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
      changes.push(`columna ${table}.${column}`);
    }
  }
  for (const sql of INDEXES) await client.execute(sql);

  // Datos: cada tarea con responsable (versión anterior) pasa a tenerlo en task_assignees
  const r = await client.execute(
    `INSERT OR IGNORE INTO task_assignees (task_id, user_id)
     SELECT id, assignee_id FROM tasks
     WHERE assignee_id IS NOT NULL AND assignee_id IN (SELECT id FROM users)`,
  );
  if (r.rowsAffected) changes.push(`${r.rowsAffected} responsables migrados a la nueva tabla`);

  // Datos (una sola vez): con el nuevo rol Administrador, los líderes que ya existían
  // pasan a ser administradores para que nadie pierda acceso a la gestión del equipo.
  const done = await client.execute("SELECT value FROM app_meta WHERE key = 'roles_v2'");
  if (!done.rows.length) {
    const up = await client.execute("UPDATE users SET role = 'ADMIN' WHERE role = 'LEADER'");
    await client.execute("INSERT INTO app_meta (key, value) VALUES ('roles_v2', '1')");
    if (up.rowsAffected) changes.push(`${up.rowsAffected} líder(es) ahora son Administrador(es)`);
  }

  // Datos: paleta «Hilo de seda» — los colores que eran el índigo anterior pasan al dorado seda
  const pal = await client.execute("SELECT value FROM app_meta WHERE key = 'palette_v2'");
  if (!pal.rows.length) {
    const pr = await client.execute("UPDATE projects SET color = '#b45309' WHERE lower(color) = '#4f46e5'");
    const us = await client.execute("UPDATE users SET color = '#b45309' WHERE lower(color) = '#6366f1'");
    await client.execute("INSERT INTO app_meta (key, value) VALUES ('palette_v2', '1')");
    if (pr.rowsAffected || us.rowsAffected) changes.push(`colores actualizados a la paleta nueva (${pr.rowsAffected} proyectos, ${us.rowsAffected} personas)`);
  }

  // Datos: proyecto «General» por defecto. Todas las tareas sin proyecto van ahí y todo el equipo es miembro.
  let def = (await client.execute("SELECT value FROM app_meta WHERE key = 'default_project'")).rows[0]?.value as string | undefined;
  if (def && !(await client.execute({ sql: "SELECT 1 FROM projects WHERE id = ?", args: [def] })).rows.length) def = undefined;
  if (!def) {
    const anyTasks = (await client.execute("SELECT count(*) AS n FROM tasks")).rows[0].n as number;
    const anyUsers = (await client.execute("SELECT count(*) AS n FROM users")).rows[0].n as number;
    if (anyTasks > 0 || anyUsers > 0) {
      def = crypto.randomUUID();
      await client.execute({ sql: "INSERT INTO projects (id, name, color, description) VALUES (?, 'General', '#b45309', 'Proyecto por defecto')", args: [def] });
      await client.execute({ sql: "INSERT OR REPLACE INTO app_meta (key, value) VALUES ('default_project', ?)", args: [def] });
      const m = await client.execute({ sql: "INSERT OR IGNORE INTO project_members (project_id, user_id) SELECT ?, id FROM users", args: [def] });
      changes.push(`proyecto «General» creado (${m.rowsAffected} miembros)`);
    }
  }
  if (def) {
    const moved = await client.execute({ sql: "UPDATE tasks SET project_id = ? WHERE project_id IS NULL", args: [def] });
    if (moved.rowsAffected) changes.push(`${moved.rowsAffected} tareas asignadas al proyecto «General»`);
  }

  console.log(changes.length ? `✓ Base de datos actualizada: ${changes.join(", ")}` : "✓ La base de datos ya estaba al día");
}

main()
  .catch((e) => {
    console.error("✗ No se pudo actualizar la base de datos:", e.message ?? e);
    process.exit(1);
  })
  .finally(() => client.close());
