import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPassword } from "../../src/lib/passwordPolicy";

test("acepta contraseñas razonables", () => {
  for (const pw of ["Rio-verde-48", "cafeconleche9", "Mango azul 77"]) assert.ok(checkPassword(pw, { name: "Luis Gómez", email: "luis@x.dev" }).ok, pw);
});

test("rechaza cortas, sin números, comunes o personales", () => {
  const ctx = { name: "Sofía Ruiz", email: "sofia.r@equipo.dev" };
  assert.match(checkPassword("abc1", ctx).error!, /8 caracteres/);
  assert.match(checkPassword("solamenteletras", ctx).error!, /letras y números/);
  assert.match(checkPassword("Password123", ctx).error!, /común/);
  assert.match(checkPassword("Contraseña123", ctx).error!, /común/);
  assert.match(checkPassword("aaaaaaa1", ctx).error!, /común/);
  assert.match(checkPassword("sofia2026x", ctx).error!, /nombre/);
  assert.match(checkPassword("RUIZ12345", ctx).error!, /nombre/);
});

test("muestra las 4 reglas", () => {
  const r = checkPassword("");
  assert.equal(r.rules.length, 4);
  assert.ok(r.rules.every((x) => !x.ok));
});
