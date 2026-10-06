import { test, before } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { A, B, C, call, cookie, login } from "./helpers.mjs";

before(async () => {
  for (const e of [A, C]) assert.equal(await login(e), 200);
});

test("copias de seguridad: crear, listar y descargar (solo administrador)", async () => {
  assert.equal((await call(C, "GET", "/api/admin/backups")).s, 403);
  let r = await call(A, "POST", "/api/admin/backups");
  assert.equal(r.s, 201, JSON.stringify(r.j));
  const name = r.j.name;
  r = await call(A, "GET", "/api/admin/backups");
  assert.ok(r.j.supported);
  assert.ok(r.j.items.some((b) => b.name === name));
  const res = await fetch(`${B}/api/admin/backups/${name}`, { headers: { cookie: cookie(A) } });
  assert.equal(res.status, 200);
  const db = gunzipSync(Buffer.from(await res.arrayBuffer()));
  assert.equal(db.subarray(0, 15).toString(), "SQLite format 3", "es una base SQLite válida");
  assert.equal((await fetch(`${B}/api/admin/backups/..%2F.env`, { headers: { cookie: cookie(A) } })).status, 404, "no se puede salir de la carpeta");
});
