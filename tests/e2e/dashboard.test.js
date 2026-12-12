/* global document -- as funções de waitForFunction rodam dentro da página, não no Node */
// e2e do Dashboard: servidor real + Chrome/Edge de verdade + CLI falsa. Só dados fictícios, sem rede.
// Cada teste cita o critério (D#) e o cenário de docs/specs/dashboard.md que valida.
// Usa só os ids da tela (#kpi-df, #simulacao, #rodar-candidatura, #confirma-envio, #confirma-sim): a tela pode mudar de visual sem quebrar.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const { criarServidor, HOST } = require("../../dashboard/server");
const { criarExecutor } = require("../../dashboard/executor");

async function abrirNavegador() {
  const { chromium } = require("playwright-core");
  for (const channel of ["chrome", "msedge"]) {
    try { return await chromium.launch({ channel }); } catch { /* tenta o próximo */ }
  }
  return null;
}

/** Sobe o Dashboard numa porta livre, com output/ temporária e uma CLI que só registra os argumentos. */
async function subir({ vagas } = {}) {
  const saida = fs.mkdtempSync(path.join(os.tmpdir(), "e2e-dash-"));
  const config = { autoSubmit: false, pastas: { saida, curriculos: path.join(saida, "cvs"), logs: path.join(saida, "logs") } };
  fs.mkdirSync(config.pastas.curriculos, { recursive: true });
  fs.mkdirSync(config.pastas.logs, { recursive: true });
  if (vagas) fs.writeFileSync(path.join(saida, "lote.json"), JSON.stringify({ geradoEm: "2026-01-01T00:00:00.000Z", vagas }));
  /** @type {string[][]} */
  const chamadas = [];
  const spawnImpl = /** @type {any} */ ((_cmd, args) => {
    const filho = /** @type {any} */ (new EventEmitter());
    filho.stdout = new EventEmitter();
    filho.stderr = new EventEmitter();
    chamadas.push(args);
    setImmediate(() => filho.emit("close", 0));
    return filho;
  });
  const servidor = criarServidor({ config, executor: criarExecutor({ spawnImpl }) });
  await new Promise((resolve) => servidor.listen(0, HOST, resolve));
  const porta = /** @type {import("node:net").AddressInfo} */ (servidor.address()).port;
  return { base: `http://${HOST}:${porta}`, chamadas, fechar: () => servidor.close() };
}

/** Roda `corpo(pagina, app)` com a tela aberta; pula o teste se não houver Chrome ou Edge. */
async function naTela(t, opcoes, corpo) {
  const navegador = await abrirNavegador();
  if (!navegador) return t.skip("sem Chrome ou Edge");
  const app = await subir(opcoes);
  try {
    const pagina = await navegador.newPage();
    await pagina.goto(app.base);
    await corpo(pagina, app);
  } finally {
    await navegador.close();
    app.fechar();
  }
}

const VAGAS = [
  { titulo: "Dev A", empresa: "Acme", url: "https://v.exemplo/a", ehVagaDF: true, pontos: 4 },
  { titulo: "Dev B", empresa: "Beta", url: "https://v.exemplo/b", ehVagaDF: false, pontos: 2 }
];

// D9 · Cenário "Cota DF atingida": 1 de 2 vagas em Brasília - DF é 50%.
test("e2e D9: a tela mostra a Cota DF calculada sobre o Lote Final", async (t) => {
  await naTela(t, { vagas: VAGAS }, async (pagina) => {
    await pagina.waitForFunction(() => document.querySelector("#kpi-df")?.textContent?.includes("50%"));
    assert.match((await pagina.textContent("#kpi-df")) || "", /50%/);
  });
});

// D10 · Cenário "Sem lote": nunca mostra 0% nem 100%.
test("e2e D10: sem Lote Final a tela mostra traço, nunca 0%", async (t) => {
  await naTela(t, {}, async (pagina) => {
    await pagina.waitForFunction(() => document.querySelector("#kpi-df")?.textContent?.trim() === "—");
    assert.doesNotMatch((await pagina.textContent("#kpi-df")) || "", /%/);
  });
});

// D6 e D15 · Cenários "Simulação por padrão" e "Candidatar começa em simulação".
test("e2e D6/D15: clicar em Candidatar sem mexer em nada roda a CLI com --dry-run", async (t) => {
  await naTela(t, {}, async (pagina, app) => {
    assert.strictEqual(await pagina.isChecked("#simulacao"), true);
    await pagina.click("#rodar-candidatura");
    await pagina.waitForFunction(() => document.querySelector("#status-execucao")?.textContent?.trim().length);
    assert.strictEqual(app.chamadas.length, 1);
    assert.ok(app.chamadas[0].includes("--only-apply"));
    assert.ok(app.chamadas[0].includes("--dry-run"));
  });
});

// D16 · Cenário "Candidatura sem simulação exige confirmação explícita".
test("e2e D16: sem simulação, o painel de confirmação aparece e nada roda até o Sim", async (t) => {
  await naTela(t, {}, async (pagina, app) => {
    await pagina.uncheck("#simulacao");
    await pagina.click("#rodar-candidatura");
    await pagina.waitForSelector("#confirma-envio", { state: "visible" });
    assert.strictEqual(app.chamadas.length, 0, "nada roda antes do Sim");
    await pagina.click("#confirma-nao");
    assert.strictEqual(app.chamadas.length, 0, "Cancelar também não roda nada");
    await pagina.click("#rodar-candidatura");
    await pagina.click("#confirma-sim");
    await pagina.waitForFunction(() => document.querySelector("#status-execucao")?.textContent?.trim().length);
    assert.strictEqual(app.chamadas.length, 1);
    assert.ok(app.chamadas[0].includes("--only-apply"));
    assert.ok(!app.chamadas[0].includes("--dry-run"));
  });
});
