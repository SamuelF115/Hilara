import { test, before } from "node:test";
import assert from "node:assert/strict";
import { A, B, C, L, S, call, login, mails, sleep, waitMails } from "./helpers.mjs";

before(async () => {
  for (const e of [A, C, L, S]) assert.equal(await login(e), 200);
});

test("política de contraseñas", async () => {
  for (const pw of ["abc", "abcdefghij", "12345678", "password1", "luis2026x", "Contraseña123"]) {
    const r = await call(L, "POST", "/api/me/password", { currentPassword: "demo1234", newPassword: pw });
    assert.equal(r.s, 400, `debería rechazar «${pw}»`);
  }
  assert.equal((await call(L, "POST", "/api/me/password", { currentPassword: "demo1234", newPassword: "Rio-verde-48" })).s, 200);
  assert.equal(await login(L, "Rio-verde-48"), 200);
});

test("avisos por correo", async () => {
  const base = mails().length;
  const t = (await call(A, "GET", "/api/tasks")).j.find((x) => x.title === "Pantalla de login");
  const luisId = t.assignees.find((a) => a.email === L).id;
  const sofiaId = t.assignees.find((a) => a.email === S).id;
  await call(A, "POST", `/api/tasks/${t.id}/comments`, { body: `Hola @[Luis Gómez](${luisId}) revisa esto por favor` });
  const r = await call(C, "POST", "/api/tasks", { title: "Tarea con correo", projectId: t.projectId, assigneeIds: [sofiaId] });
  assert.equal(r.s, 201);
  assert.equal((await call(S, "POST", `/api/tasks/${r.j.id}/submit`)).s, 200);
  assert.equal((await call(C, "POST", `/api/tasks/${r.j.id}/review`, { decision: "reject", reason: "Falta adjuntar el diagrama", reopen: [] })).s, 200);
  const want = [
    (x) => x.to.includes("luis") && /mencionó/.test(x.subject),
    (x) => x.to.includes("sofia") && /asignó/.test(x.subject),
    (x) => x.to.includes("carlos") && /lista para revisión/.test(x.subject),
    (x) => x.to.includes("sofia") && /pidió cambios/.test(x.subject),
  ];
  const m = await waitMails(base, (ms) => want.every((f) => ms.some(f)));
  assert.ok(m.some((x) => x.to.includes("luis") && /mencionó/.test(x.subject) && /revisa esto/.test(x.text)), "mención");
  assert.ok(m.some((x) => x.to.includes("sofia") && /asignó/.test(x.subject)), "asignación");
  assert.ok(m.some((x) => x.to.includes("carlos") && /lista para revisión/.test(x.subject)), "revisión al líder");
  assert.ok(m.some((x) => x.to.includes("sofia") && /pidió cambios/.test(x.subject) && /diagrama/.test(x.text)), "cambios con motivo");
});

test("preferencias de correo", async () => {
  assert.equal((await call(S, "PUT", "/api/me/email-prefs", { assigned: false })).s, 200);
  const base = mails().length;
  const p = (await call(C, "GET", "/api/projects")).j[0];
  const sofiaId = (await call(A, "GET", "/api/users")).j.find((u) => u.email === S).id;
  await call(C, "POST", "/api/tasks", { title: "Otra para Sofía", projectId: p.id, assigneeIds: [sofiaId] });
  await sleep(2000);
  assert.ok(!mails().slice(base).some((x) => x.to.includes("sofia")), "sin correo de asignación");
});

test("recuperar contraseña por correo", async () => {
  const base = mails().length;
  assert.equal((await call(null, "POST", "/api/auth/forgot", { email: "noexiste@x.dev" })).s, 200);
  assert.equal((await call(null, "POST", "/api/auth/forgot", { email: S })).s, 200);
  // se esperan los de recuperación; los de otras pruebas que lleguen tarde no cuentan
  const isReset = (x) => /restablecer\?token=/.test(x.text);
  await waitMails(base, (ms) => ms.some(isReset));
  await sleep(1500); // margen por si llegara un segundo correo (no debería)
  const m = mails().slice(base).filter(isReset);
  assert.equal(m.length, 1, "un solo correo (no revela si la cuenta existe)");
  const link = m[0].text.match(/http\S+restablecer\?token=\S+/)[0];
  const token = new URL(link).searchParams.get("token");
  const page = await fetch(`${B}/restablecer?token=${token}`);
  assert.match(await page.text(), /Crea la contraseña/);
  assert.equal((await call(null, "POST", "/api/auth/reset", { token, password: "sofia12345" })).s, 400, "aplica la política");
  const ok = await call(null, "POST", "/api/auth/reset", { token, password: "Mango-azul-77" });
  assert.equal(ok.s, 200);
  assert.match(ok.h.get("set-cookie") ?? "", /tt_session/);
  assert.equal((await call(null, "POST", "/api/auth/reset", { token, password: "Mango-azul-78" })).s, 400, "un solo uso");
  assert.equal((await call(S, "GET", "/api/me")).s, 401, "se cerraron las sesiones anteriores");
  assert.equal(await login(S, "Mango-azul-77"), 200);
});

test("invitación por correo y panel de correo", async () => {
  const base = mails().length;
  const r = await call(A, "POST", "/api/users", { name: "Marta Ríos", email: "marta@equipo.dev", role: "MEMBER" });
  assert.equal(r.s, 201);
  assert.ok(r.j.invited);
  const inv = (x) => x.to.includes("marta") && /invitó/.test(x.subject);
  assert.ok((await waitMails(base, (ms) => ms.some(inv))).some(inv));
  assert.equal((await call(A, "POST", "/api/admin/mail", { action: "test" })).s, 200);
  assert.equal((await call(A, "POST", "/api/admin/mail", { action: "weekly" })).s, 200);
  assert.equal((await call(C, "GET", "/api/admin/mail")).s, 403);
  const st = await call(A, "GET", "/api/admin/mail");
  assert.ok(st.j.config.enabled);
});
