import { test } from "node:test";
import assert from "node:assert/strict";
import handler from "../api/index.js";
import { createSessionToken, SESSION_COOKIE_NAME } from "./auth.js";
import type { VercelRequest, VercelResponse } from "./vercel-http-types.js";

test("el handler Vercel exige autenticación, limita el origen y usa el proveedor elegido", async (t) => {
  const vars = { SATJE_AUTH_PASSWORD: "prueba-ficticia", SATJE_SESSION_SECRET: "solo-fixture-secret", OPENAI_API_KEY: "fixture-openai", DEEPSEEK_API_KEY: "fixture-deepseek", SATJE_ENABLE_DEEPSEEK: "1" };
  const anteriores = Object.fromEntries(Object.keys(vars).map(key => [key, process.env[key]]));
  Object.assign(process.env, vars);
  t.after(() => {
    for (const [key, value] of Object.entries(anteriores)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const token = createSessionToken(vars.SATJE_AUTH_PASSWORD, vars.SATJE_SESSION_SECRET);
  const llamadas: string[] = [];
  t.mock.method(globalThis, "fetch", async (target: string) => {
    const url = new URL(target);
    assert.ok(["api.openai.com", "api.deepseek.com"].includes(url.hostname), "red externa no prevista");
    llamadas.push(url.hostname);
    return Response.json({ choices: [{ message: { role: "assistant", content: "Respuesta ficticia." } }] });
  });
  const invocar = async (action: string, body: Record<string, unknown>, auth = true, site = "same-origin") => {
    let codigo = 200, json: any;
    const req = { method: "POST", query: { action }, body, headers: { accept: "application/json", "sec-fetch-site": site, ...(auth ? { cookie: SESSION_COOKIE_NAME + "=" + token } : {}) } };
    const res = { setHeader() { return this; }, status(c: number) { codigo = c; return this; }, json(v: unknown) { json = v; return this; } };
    await handler(req as unknown as VercelRequest, res as unknown as VercelResponse);
    return { codigo, json };
  };
  const body = { prompt: "Pregunta ficticia", proveedor: "deepseek" };
  assert.equal((await invocar("chat", body, false)).codigo, 401);
  assert.equal((await invocar("chat", body, true, "same-site")).codigo, 403);
  for (const ruta of ["chat", "resumen-ia", "valor-demanda"]) {
    assert.equal((await invocar(ruta, { ...(ruta === "chat" ? { prompt: "Ficticio" } : { causa: "01333-2026-10304" }), proveedor: null })).codigo, 400);
  }
  assert.deepEqual(llamadas, []);
  assert.equal((await invocar("chat", body)).json.proveedor, "deepseek");
  assert.equal((await invocar("chat", { prompt: "Pregunta ficticia" })).json.proveedor, "openai");
  assert.deepEqual(llamadas, ["api.deepseek.com", "api.openai.com"]);
});
