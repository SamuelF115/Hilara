import { test } from "node:test";
import assert from "node:assert/strict";
import { A, B, C, L, call, login } from "./helpers.mjs";

test("login: contraseña mala, sin sesión y origen extraño", async () => {
  assert.equal(await login(A, "mala-clave-1"), 401);
  assert.equal((await fetch(B + "/api/tasks")).status, 401);
  assert.equal(await login(A), 200);
  const r = await fetch(B + "/api/tasks", { method: "POST", headers: { "content-type": "application/json", origin: "https://otro-sitio.com" }, body: "{}" });
  assert.equal(r.status, 403, "protección CSRF");
});

test("roles: miembro, líder y administrador", async () => {
  for (const e of [C, L]) assert.equal(await login(e), 200);
  assert.equal((await call(L, "POST", "/api/tasks", { title: "x" })).s, 403, "miembro no crea tareas");
  assert.equal((await call(L, "GET", "/api/audit")).s, 403);
  assert.equal((await call(C, "GET", "/api/audit")).s, 403, "líder no ve auditoría");
  assert.equal((await call(A, "GET", "/api/audit")).s, 200);
  assert.equal((await call(C, "POST", "/api/users", { name: "X", email: "x@x.dev" })).s, 403, "líder no da de alta");
  const me = await call(L, "GET", "/api/me");
  assert.equal(me.j.role, "MEMBER");
  assert.equal(me.j.passwordHash, undefined, "nunca se expone el hash");
});

test("exportar a Excel", async () => {
  const r = await fetch(B + "/api/export/tasks", { method: "POST", headers: { "content-type": "application/json", origin: B, cookie: (await import("./helpers.mjs")).cookie(A) }, body: "{}" });
  assert.equal(r.status, 200);
  const buf = Buffer.from(await r.arrayBuffer());
  assert.equal(buf.subarray(0, 2).toString(), "PK", "archivo .xlsx");
});
