import { test } from "node:test";
import assert from "node:assert/strict";
import { crearIA, estadoProveedores, seleccionarProveedor } from "./proveedor-ia.js";
import { generarDashboardHTML } from "./dashboard-html.js";

const env = { OPENAI_API_KEY: "openai-fixture", DEEPSEEK_API_KEY: "deepseek-fixture", SATJE_ENABLE_DEEPSEEK: "1" };

test("default OpenAI; DeepSeek bloqueado sin la doble habilitación o con GET", () => {
  const porDefecto = seleccionarProveedor(undefined, "GET", env);
  assert.ok(porDefecto.ok && porDefecto.id === "openai");
  assert.deepEqual(estadoProveedores({ DEEPSEEK_API_KEY: "fixture" }), { openai: false, deepseek: false });
  assert.equal(seleccionarProveedor("deepseek", "POST", { ...env, SATJE_ENABLE_DEEPSEEK: "0" }).ok, false);
  assert.equal(seleccionarProveedor("deepseek", "GET", env).ok, false);
  assert.equal(seleccionarProveedor("openai", "POST", { DEEPSEEK_API_KEY: "fixture" }).ok, false);
  for (const noValido of [null, "", ["deepseek"], "https://example.invalid"]) {
    assert.equal(seleccionarProveedor(noValido, "POST", env).ok, false);
  }
});

test("la UI solo recibe estados de disponibilidad, no las claves", () => {
  const habilitado = generarDashboardHTML(null, false, [], estadoProveedores(env));
  assert.match(habilitado, /<option value="deepseek">DeepSeek<\/option>/);
  assert.doesNotMatch(habilitado, /deepseek-fixture|openai-fixture/);
  const deshabilitado = generarDashboardHTML(null);
  assert.match(deshabilitado, /<option value="deepseek" disabled>/);
});

test("envía la clave, el modelo y los mensajes al único proveedor elegido, sin red", async (t) => {
  const llamadas: any[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    llamadas.push({ url: String(url), redirect: init?.redirect, headers: new Headers(init?.headers), data: JSON.parse(String(init?.body)) });
    return Response.json({ choices: [{ message: { role: "assistant", content: "Respuesta ficticia" } }] });
  });
  for (const id of ["openai", "deepseek"] as const) {
    const p = seleccionarProveedor(id, "POST", env);
    assert.ok(p.ok);
    await crearIA(p).completar({
      messages: [{ role: "user", content: "Ejemplo ficticio; devuelve JSON." }],
      response_format: { type: "json_object" },
      tools: [{ type: "function", function: { name: "leer_ejemplo" } }],
    });
  }
  assert.equal(llamadas.length, 2);
  assert.deepEqual(llamadas.map((x) => [x.url, x.headers.get("authorization"), x.redirect]), [
    ["https://api.openai.com/v1/chat/completions", "Bearer openai-fixture", "error"],
    ["https://api.deepseek.com/v1/chat/completions", "Bearer deepseek-fixture", "error"],
  ]);
  assert.equal(llamadas[0].data.model, "gpt-4o-mini");
  assert.equal(llamadas[0].data.thinking, undefined);
  assert.equal(llamadas[1].data.model, "deepseek-flash");
  assert.deepEqual(llamadas[1].data.thinking, { type: "disabled" });
  assert.equal(llamadas[1].data.tools[0].function.name, "leer_ejemplo");
  assert.deepEqual(llamadas[1].data.response_format, { type: "json_object" });
});

test("un error del proveedor no reintenta ni filtra detalles", async (t) => {
  let llamadas = 0;
  t.mock.method(globalThis, "fetch", async () => {
    llamadas++;
    return Response.json({ error: { message: "Texto confidencial de prueba" } }, { status: 429 });
  });
  const p = seleccionarProveedor("deepseek", "POST", env);
  assert.ok(p.ok);
  await assert.rejects(() => crearIA(p).completar({ messages: [{ role: "user", content: "Ficticio" }] }), {
    message: "Fallo del proveedor de IA.",
    status: 429,
  });
  assert.equal(llamadas, 1);
});
