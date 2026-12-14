// Demo hospedada: front real + API própria, dados fictícios e somente leitura (spec docs/specs/dashboard.md; ADR 0007).
const test = require("node:test");
const assert = require("node:assert");
const { criarServidorDemo } = require("../../dashboard/servidor-demo");

/** @param {(base: string) => Promise<void>} fn */
async function comServidor(fn) {
  const servidor = criarServidorDemo();
  await new Promise((ok) => servidor.listen(0, "127.0.0.1", () => ok(undefined)));
  try { await fn(`http://127.0.0.1:${/** @type {any} */ (servidor.address()).port}`); } finally { servidor.close(); }
}

test("Demo: serve a tela, o estado fictício e os currículos", () => comServidor(async (base) => {
  assert.match(await (await fetch(`${base}/`)).text(), /<html/i);
  assert.strictEqual((await fetch(`${base}/healthz`)).status, 200);
  const estado = await (await fetch(`${base}/api/estado`)).json();
  assert.strictEqual(estado.assistente.disponivel, true);
  assert.ok(Array.isArray(await (await fetch(`${base}/api/curriculos`)).json()));
}));

test("Demo: executar etapa só devolve o aviso de simulação, sem rodar nada", () => comServidor(async (base) => {
  const r = await fetch(`${base}/api/execucoes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ etapa: "candidatura", dryRun: false, confirmar: true }) });
  const corpo = await r.json();
  assert.strictEqual(corpo.dryRun, true);
  assert.match(corpo.linhas.join("\n"), /nenhuma candidatura foi enviada/);
}));

test("Demo: o Assistente transmite eventos pré-gravados, sem chamar modelo", () => comServidor(async (base) => {
  const r = await fetch(`${base}/api/assistente`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pergunta: "oi", modo: "analise" }) });
  const texto = await r.text();
  assert.match(texto, /event: analise/);
  assert.match(texto, /event: fim/);
}));

test("Demo: PDF fictício só para currículos que existem na demo", () => comServidor(async (base) => {
  const [{ nome }] = await (await fetch(`${base}/api/curriculos`)).json();
  const ok = await fetch(`${base}/cvs/${encodeURIComponent(nome)}`);
  assert.strictEqual(ok.headers.get("content-type"), "application/pdf");
  assert.strictEqual((await fetch(`${base}/cvs/inexistente.pdf`)).status, 404);
}));
