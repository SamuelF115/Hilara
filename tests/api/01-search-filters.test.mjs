import { test, before } from "node:test";
import assert from "node:assert/strict";
import { A, C, L, call, login } from "./helpers.mjs";

before(async () => {
  for (const e of [A, C, L]) assert.equal(await login(e), 200);
});

test("búsqueda global respeta lo que cada quien ve", async () => {
  let r = await call(A, "GET", "/api/search?q=login");
  assert.equal(r.s, 200);
  assert.ok(r.j.tasks.some((t) => t.title === "Pantalla de login"));
  r = await call(C, "GET", "/api/search?q=Revisar");
  assert.ok(r.j.tasks.every((t) => t.project?.name === "Portal de clientes"), "carlos no ve General");
  r = await call(A, "GET", "/api/search?q=Revisar");
  assert.ok(r.j.tasks.length > 0, "admin ve el historial");
  r = await call(L, "GET", "/api/search?q=s");
  assert.equal(r.j.tasks.length, 0, "una letra no busca");
  r = await call(L, "GET", "/api/search?q=modelo");
  assert.equal(r.j.tasks.length, 1);
  assert.equal(r.j.people.length, 0, "miembro no busca personas");
  r = await call(L, "GET", "/api/search?q=CI/CD");
  assert.equal(r.j.tasks.length, 0, "luis no ve tareas ajenas");
  r = await call(A, "GET", "/api/search?q=sof");
  assert.equal(r.j.people.length, 1);
  r = await call(A, "GET", "/api/search?q=100%25");
  assert.equal(r.s, 200, "comodín % escapado");
  r = await call(A, "GET", "/api/search?q=portal");
  assert.equal(r.j.projects.length, 1);
});

test("búsqueda en comentarios", async () => {
  const tl = (await call(A, "GET", "/api/tasks")).j;
  const t = tl.find((x) => x.title === "Pantalla de login");
  await call(A, "POST", `/api/tasks/${t.id}/comments`, { body: "Revisen el diseño del formulario azul" });
  assert.equal((await call(L, "GET", "/api/search?q=formulario azul")).j.comments.length, 1);
  assert.equal((await call(C, "GET", "/api/search?q=formulario azul")).j.comments.length, 1);
});

test("fechas de inicio y vencimiento", async () => {
  const tl = (await call(A, "GET", "/api/tasks")).j;
  const t = tl.find((x) => x.title === "Pantalla de login");
  let r = await call(C, "PATCH", `/api/tasks/${t.id}`, { startDate: "2099-12-01" });
  assert.equal(r.s, 400, "inicio después del vencimiento");
  r = await call(C, "PATCH", `/api/tasks/${t.id}`, { startDate: "2026-10-07", dueDate: "2026-10-15" });
  assert.equal(r.s, 200);
  assert.equal(r.j.startDate, "2026-10-07");
  r = await call(L, "PATCH", `/api/tasks/${t.id}`, { dueDate: "2026-10-20" });
  assert.equal(r.s, 403, "miembro no cambia fechas");
});

test("filtros guardados: personales y compartidos", async () => {
  let r = await call(L, "GET", "/api/filters");
  assert.ok(r.j.length === 1 && r.j[0].shared && !r.j[0].mine, "ve el compartido de Ana");
  assert.equal((await call(L, "POST", "/api/filters", { name: "Mio", shared: true, payload: {} })).s, 403, "miembro no comparte");
  r = await call(L, "POST", "/api/filters", { name: "Mio", payload: { filters: { due: "overdue" } } });
  assert.equal(r.s, 201);
  const mine = r.j.id;
  r = await call(C, "GET", "/api/filters");
  assert.equal(r.j.length, 1, "carlos no ve el personal de luis");
  assert.equal((await call(L, "DELETE", `/api/filters/${r.j[0].id}`)).s, 403);
  assert.ok((await call(L, "POST", "/api/filters", { name: "Mio", payload: { filters: { due: "week" } } })).j.replaced);
  assert.equal((await call(L, "DELETE", `/api/filters/${mine}`)).s, 204);
});
