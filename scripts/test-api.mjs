/**
 * Pruebas de la API de punta a punta (requiere `npm run build` antes):
 *   1. base de datos nueva de prueba (.test/test.db) con datos demo
 *   2. servidor de correo falso que guarda los correos en .test/mails.jsonl
 *   3. la app en el puerto 3999
 *   4. node --test tests/api (en orden)
 * Uso: npm run test:api
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { SMTPServer } from "smtp-server";
import { simpleParser } from "mailparser";

const root = path.resolve(import.meta.dirname, "..");
const dir = path.join(root, ".test");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const MAIL_FILE = path.join(dir, "mails.jsonl");
const PORT = 3999;
const SMTP_PORT = 2599;

const env = {
  ...process.env,
  DATABASE_URL: `file:${path.join(dir, "test.db")}`,
  UPLOADS_DIR: path.join(dir, "uploads"),
  BACKUP_DIR: path.join(dir, "backups"),
  SMTP_HOST: "127.0.0.1",
  SMTP_PORT: String(SMTP_PORT),
  SMTP_SECURE: "0",
  SMTP_USER: "",
  MAIL_FROM: "Team Tasks <pruebas@team-tasks.dev>",
  APP_URL: `http://localhost:${PORT}`,
  JOBS_DISABLED: "1",
  ANTHROPIC_API_KEY: "",
  NODE_ENV: "production",
};

const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { cwd: root, env, stdio: "inherit", shell: process.platform === "win32" });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

console.log("› Base de datos de prueba");
run("npx", ["tsx", "src/db/migrate.ts"]);
run("npx", ["tsx", "src/db/seed.ts"]);

console.log("› Correo de prueba");
const smtp = new SMTPServer({
  authOptional: true,
  disabledCommands: ["STARTTLS"],
  onData(stream, _s, cb) {
    simpleParser(stream)
      .then((m) => {
        fs.appendFileSync(MAIL_FILE, JSON.stringify({ to: m.to?.text ?? "", subject: m.subject ?? "", text: m.text ?? "" }) + "\n");
        cb();
      })
      .catch(cb);
  },
});
await new Promise((r) => smtp.listen(SMTP_PORT, "127.0.0.1", r));

console.log("› Arrancando la app");
const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
const app = spawn(process.execPath, [nextBin, "start", "-p", String(PORT)], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
let log = "";
app.stdout.on("data", (d) => (log += d));
app.stderr.on("data", (d) => (log += d));

const stop = () => {
  app.kill();
  smtp.close();
};
let up = false;
for (let i = 0; i < 60 && !up; i++) {
  await new Promise((r) => setTimeout(r, 500));
  up = await fetch(`http://localhost:${PORT}/login`).then((r) => r.ok).catch(() => false);
}
if (!up) {
  console.error("La app no arrancó:\n" + log);
  stop();
  process.exit(1);
}

console.log("› Pruebas");
const files = fs
  .readdirSync(path.join(root, "tests", "api"))
  .filter((f) => f.endsWith(".test.mjs"))
  .sort()
  .map((f) => path.join("tests", "api", f));
const code = await new Promise((resolve) => {
  const t = spawn(process.execPath, ["--test", "--test-concurrency=1", ...files], {
    cwd: root,
    env: { ...env, BASE_URL: `http://localhost:${PORT}`, MAIL_FILE },
    stdio: "inherit",
  });
  t.on("exit", resolve);
});
stop();
if (code !== 0) console.error("\nRegistro de la app:\n" + log.slice(-4000));
process.exit(code ?? 1);
