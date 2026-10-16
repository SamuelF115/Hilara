// Detrás de un túnel (Tailscale Funnel) el Host llega como 127.0.0.1:PUERTO, no como la dirección pública.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { B } from "./helpers.mjs";

function postLogin(headers) {
  const u = new URL(B + "/api/auth/login");
  const body = JSON.stringify({ email: "nadie@ejemplo.com", password: "x" });
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: u.hostname, port: u.port, path: u.pathname, method: "POST", headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body), ...headers } },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode));
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

test("acepta el origen de APP_URL aunque el Host sea el interno del túnel", async () => {
  const port = new URL(B).port;
  // origen = APP_URL (http://localhost:PUERTO), Host = 127.0.0.1:PUERTO → pasa el control y responde 401 (credenciales malas)
  assert.equal(await postLogin({ origin: B, host: `127.0.0.1:${port}` }), 401);
});

test("rechaza otros orígenes", async () => {
  const port = new URL(B).port;
  assert.equal(await postLogin({ origin: "https://sitio-malo.com", host: `127.0.0.1:${port}` }), 403);
  assert.equal(await postLogin({ host: `127.0.0.1:${port}` }), 403);
});

test("las redirecciones son relativas (no mandan a localhost a quien entra por el túnel)", async () => {
  const port = new URL(B).port;
  const loc = await new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port, path: "/mis-tareas", headers: { host: `127.0.0.1:${port}` } }, (res) => {
        res.resume();
        resolve(res.headers.location);
      })
      .on("error", reject);
  });
  assert.equal(loc, "/login");
});
