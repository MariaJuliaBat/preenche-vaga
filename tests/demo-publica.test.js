// Demo pública (GitHub Pages): gerada do front real, só com dados fictícios e sem nunca tocar a rede nem a CLI.
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { gerarDemo } = require("../scripts/gerar-demo");
const { calcularCota } = require("../dashboard/dados");

const RAIZ = path.join(__dirname, "..");
const DADOS = path.join(RAIZ, "demo-publica", "dados");
const lerDado = (/** @type {string} */ nome) => JSON.parse(fs.readFileSync(path.join(DADOS, nome), "utf8"));
const gerar = () => gerarDemo(fs.mkdtempSync(path.join(os.tmpdir(), "demo-")));

test("Demo: o site usa caminhos relativos (Pages serve em /nome-do-repo/), carrega o shim antes do app e avisa que é fictício", () => {
  const site = gerar();
  const html = fs.readFileSync(path.join(site, "index.html"), "utf8");
  assert.doesNotMatch(html, /(?:href|src)="\//);
  assert.ok(html.indexOf('src="shim.js"') > -1 && html.indexOf('src="shim.js"') < html.indexOf('src="app.js"'));
  assert.match(html, /dados fictícios/);
  for (const f of ["app.js", "estilo.css", "shim.js", ".nojekyll", "dados/estado.json"]) assert.ok(fs.existsSync(path.join(site, f)), f);
});

test("Demo: o app.js da demo é o do Dashboard real, só com o caminho dos PDFs relativo (não pode divergir)", () => {
  const site = gerar();
  const real = fs.readFileSync(path.join(RAIZ, "dashboard", "public", "app.js"), "utf8");
  const demo = fs.readFileSync(path.join(site, "app.js"), "utf8");
  assert.strictEqual(demo, real.replace("`/cvs/${", "`cvs/${"));
});

test("Demo: os PDFs fictícios existem para cada currículo listado e são PDFs válidos", () => {
  const site = gerar();
  for (const { nome } of lerDado("curriculos.json")) {
    const bytes = fs.readFileSync(path.join(site, "cvs", nome));
    assert.strictEqual(bytes.subarray(0, 5).toString(), "%PDF-");
    assert.match(bytes.toString("latin1"), /ficticio/);
  }
});

test("Demo: Cota e contagens do estado.json batem com os dados (mesma conta do Dashboard)", () => {
  const estado = lerDado("estado.json");
  assert.deepStrictEqual(estado.cota, calcularCota(estado.lote));
  for (const tipo of ["pendencias", "pistas", "descartes"]) {
    const log = lerDado(`auditoria-${tipo}.json`);
    assert.strictEqual(estado.contagens[tipo], log.total, tipo);
    assert.strictEqual(log.registros.length, log.total, tipo);
    const porMotivo = {};
    for (const r of log.registros) porMotivo[r.motivo] = (porMotivo[r.motivo] || 0) + 1;
    assert.deepStrictEqual(log.porMotivo, porMotivo, tipo);
  }
  assert.strictEqual(estado.modo.autoSubmit, false);
});

test("Demo: nenhum dado real: sem e-mail, CPF, telefone nem link fora de exemplo.test", () => {
  for (const arquivo of fs.readdirSync(DADOS)) {
    const texto = fs.readFileSync(path.join(DADOS, arquivo), "utf8");
    assert.doesNotMatch(texto, /@/, arquivo);
    assert.doesNotMatch(texto, /\d{3}\.\d{3}\.\d{3}-\d{2}|\(\d{2}\)\s?\d{4,5}-?\d{4}/, arquivo);
    for (const url of texto.match(/https?:\/\/[^"\s]+/g) || []) assert.match(url, /^https:\/\/exemplo\.test\//, `${arquivo}: ${url}`);
  }
});

/** Roda o shim num "navegador" falso e devolve o fetch dele, mais o registro do que chegou à rede. */
function abrirShim() {
  const rede = /** @type {string[]} */ ([]);
  const original = async (/** @type {string} */ url) => {
    rede.push(url);
    return new Response(fs.readFileSync(path.join(DADOS, path.basename(url)), "utf8"), { status: 200 });
  };
  const janela = /** @type {any} */ ({ fetch: original, __DEMO_ATRASO_MS: 0 });
  vm.runInNewContext(fs.readFileSync(path.join(RAIZ, "demo-publica", "shim.js"), "utf8"), { window: janela, Response, ReadableStream, TextEncoder, setTimeout, JSON, Promise, Date, String });
  return { fetch: janela.fetch, rede, janela };
}

test("Demo (shim): só lê os JSONs fictícios; qualquer outra rota dá 404 e nunca chega à rede", async () => {
  const { fetch, rede } = abrirShim();
  assert.strictEqual((await (await fetch("/api/estado")).json()).cota.percentual, 67);
  assert.strictEqual((await (await fetch("/api/auditoria/pistas")).json()).total, 2);
  assert.strictEqual((await fetch("/api/qualquer-coisa")).status, 404);
  assert.strictEqual((await fetch("/api/auditoria/../../segredo")).status, 404);
  assert.ok(rede.every((u) => /^dados\/[a-z-]+\.json$/.test(u)), rede.join(", "));
});

test("Demo (shim): 'Candidatar' não executa nada: devolve execução concluída, em simulação, com aviso de demonstração", async () => {
  const { fetch, rede } = abrirShim();
  const corpo = JSON.stringify({ etapa: "candidatura", dryRun: false, confirmarEnvioReal: true });
  const exec = await (await fetch("/api/execucoes", { method: "POST", body: corpo })).json();
  assert.deepStrictEqual([exec.rodando, exec.dryRun, exec.codigo], [false, true, 0]);
  assert.ok(exec.linhas.some((l) => l.includes("[demo]") && l.includes("Nada foi executado")));
  assert.deepStrictEqual(rede, []);
  const estado = await (await fetch("/api/estado")).json();
  assert.strictEqual(estado.execucao.etapa, "candidatura"); // o aviso não some no próximo polling
});

test("Demo (shim): o Assistente devolve uma resposta pré-gravada em SSE, marcada como exemplo, sem chamar modelo nem rede", async () => {
  const { fetch, rede } = abrirShim();
  const resposta = await fetch("/api/assistente", { method: "POST", body: JSON.stringify({ pergunta: "oi", modo: "analise" }) });
  const texto = await resposta.text();
  assert.match(texto, /event: ferramenta/);
  assert.match(texto, /pré-gravada/);
  assert.match(texto, /event: analise/);
  assert.match(texto, /event: fim/);
  assert.deepStrictEqual(rede, []);
});
