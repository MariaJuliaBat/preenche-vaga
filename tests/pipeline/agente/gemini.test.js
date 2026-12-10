const test = require("node:test");
const assert = require("node:assert/strict");
const { criarClienteGemini } = require("../../../pipeline/agente/gemini");
const { criarVetorizadorGemini } = require("../../../pipeline/rag/vetorizar");

const CHAVE = "chave-ficticia-123";
const falha = (status, message) => async () => ({ ok: false, status, json: async () => ({ error: { message } }) });
const pedido = { systemInstruction: "x", contents: [] };

test("erro do Gemini inclui error.message e nunca a chave", async () => {
  const c = criarClienteGemini({ apiKey: CHAVE, fetchImpl: /** @type {any} */ (falha(404, `modelo sumiu (${CHAVE})`)) });
  await assert.rejects(c.gerar(pedido), (e) => {
    assert.match(e.message, /HTTP 404.*modelo sumiu/);
    assert.ok(!e.message.includes(CHAVE));
    return true;
  });
});

test("erro sem corpo JSON mantém só o código HTTP", async () => {
  const f = async () => ({ ok: false, status: 500, json: async () => { throw new Error("x"); } });
  const c = criarClienteGemini({ apiKey: CHAVE, fetchImpl: /** @type {any} */ (f) });
  await assert.rejects(c.gerar(pedido), /HTTP 500\)\.$/);
});

test("erro de embeddings inclui error.message e a URL não duplica models/", async () => {
  let url = "";
  const f = async (/** @type {string} */ u) => { url = u; return falha(403, "sem permissão")(); };
  const v = criarVetorizadorGemini({ apiKey: CHAVE, modelo: "gemini-embedding-001", fetchImpl: /** @type {any} */ (f) });
  await assert.rejects(v.vetorizar(["a"]), /HTTP 403.*sem permissão/);
  assert.ok(!url.includes("models/models"));
});

const ok = async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "oi" }] } }] }) });

test("503 repete no modelo principal e depois usa o modelo de reserva", async () => {
  const urls = [];
  const f = async (/** @type {string} */ u) => { urls.push(u); return urls.length < 3 ? falha(503, "sobrecarregado")() : ok(); };
  const c = criarClienteGemini({ apiKey: CHAVE, modelo: "principal", modeloReserva: "reserva", esperaMs: 0, fetchImpl: /** @type {any} */ (f) });
  assert.equal(await c.gerar(pedido), "oi");
  assert.deepEqual(urls.map((u) => u.match(/models\/([^:]+):/)[1]), ["principal", "principal", "reserva"]);
});

test("503 que passa no retry não chama o modelo de reserva; outros erros não repetem", async () => {
  const urls = [];
  const f = async (/** @type {string} */ u) => { urls.push(u); return urls.length < 2 ? falha(503, "x")() : ok(); };
  const c = criarClienteGemini({ apiKey: CHAVE, modelo: "principal", modeloReserva: "reserva", esperaMs: 0, fetchImpl: /** @type {any} */ (f) });
  await c.gerar(pedido);
  assert.equal(urls.length, 2);
  let n = 0;
  const g = criarClienteGemini({ apiKey: CHAVE, esperaMs: 0, fetchImpl: /** @type {any} */ (async () => { n++; return falha(429, "cota")(); }) });
  await assert.rejects(g.gerar(pedido), /HTTP 429/);
  assert.equal(n, 1);
});
