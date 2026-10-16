// Ayudas para las pruebas de la API (las arranca scripts/test-api.mjs)
import fs from "node:fs";

export const B = process.env.BASE_URL ?? "http://localhost:3999";
const MAIL_FILE = process.env.MAIL_FILE;
const jar = {};

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const mails = () =>
  MAIL_FILE && fs.existsSync(MAIL_FILE)
    ? fs.readFileSync(MAIL_FILE, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))
    : [];

/** Espera (hasta `ms`) a que lleguen correos nuevos que cumplan `ok`; devuelve los nuevos desde `base`. */
export async function waitMails(base, ok, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    const m = mails().slice(base);
    if (ok(m) || Date.now() > end) return m;
    await sleep(200);
  }
}

export async function login(email, password = "demo1234") {
  const r = await fetch(B + "/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json", origin: B },
    body: JSON.stringify({ email, password }),
  });
  if (r.ok) jar[email] = r.headers.get("set-cookie").split(";")[0];
  return r.status;
}

export async function call(email, method, path, body) {
  const r = await fetch(B + path, {
    method,
    headers: { "content-type": "application/json", origin: B, ...(email ? { cookie: jar[email] } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  const t = await r.text();
  let j;
  try {
    j = JSON.parse(t);
  } catch {
    j = t;
  }
  return { s: r.status, j, h: r.headers };
}

export const cookie = (email) => jar[email];

export const A = "ana@equipo.dev";
export const C = "carlos@equipo.dev";
export const L = "luis@equipo.dev";
export const S = "sofia@equipo.dev";
