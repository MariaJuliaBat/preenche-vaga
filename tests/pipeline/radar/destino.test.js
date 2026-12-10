// Destino real de candidatura das issues do GitHub, conector (e-mail) e --fix-github-sheet. Só dados fictícios, sem rede.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { extrairDestino, ehUrlDoGithub, issueDaUrl } = require("../../../pipeline/radar/destino");
const { criarConectoresGithub } = require("../../../pipeline/radar/conectores/github");
const { paraVagaDaPlanilha } = require("../../../pipeline/radar/etapa");
const { corrigirPlanilhaGithub } = require("../../../pipeline/github-planilha");
const { registrarCv, cvDaVaga } = require("../../../pipeline/curriculo/manifesto");
const { executar, lerArgumentos } = require("../../../pipeline/cli");
const { montarConfig } = require("../../../pipeline/config");

test("destino: ignora badge, imagem e links do GitHub; prefere plataforma de candidatura", () => {
  const corpo = [
    "![logo](https://camo.githubusercontent.com/abc/logo.png)",
    "[![Build](https://img.shields.io/badge/vagas-abertas-green)](https://github.com/org/vagas)",
    "<img src=\"https://user-images.githubusercontent.com/1/x.png\">",
    "Site: https://www.empresa.exemplo/sobre",
    "Para se candidatar acesse [aqui](https://empresa.gupy.io/jobs/10)."
  ].join("\n");
  assert.deepStrictEqual(extrairDestino(corpo), { canal: "link", url: "https://empresa.gupy.io/jobs/10" });
});

test("destino: reconhece as plataformas e o Google Forms; link perto de 'candidat' vale sem plataforma", () => {
  for (const url of ["https://jobs.lever.co/x/1", "https://boards.greenhouse.io/x/jobs/1", "https://jobs.ashbyhq.com/x", "https://apply.workable.com/x/j/1", "https://x.solides.jobs/vaga/1", "https://www.infojobs.com.br/vaga-1.aspx", "https://x.inhire.app/vagas/1", "https://x.quickin.io/jobs/1", "https://x.typeform.com/to/abc", "https://forms.gle/abc", "https://docs.google.com/forms/d/e/abc/viewform"]) {
    assert.deepStrictEqual(extrairDestino(`Veja https://www.outro.exemplo/home e ${url}`), { canal: "link", url }, url);
  }
  assert.deepStrictEqual(extrairDestino("Home: https://a.exemplo/home\nCandidaturas pelo link https://carreiras.b.exemplo/vaga/7."), { canal: "link", url: "https://carreiras.b.exemplo/vaga/7" });
});

test("destino: sem link de candidatura, usa o e-mail; sem nada, descarta", () => {
  assert.deepStrictEqual(extrairDestino("Envie o currículo para rh@empresa.exemplo, por favor."), { canal: "email", email: "rh@empresa.exemplo" });
  assert.deepStrictEqual(extrairDestino("Contato: mailto:vagas@empresa.exemplo e noreply@empresa.exemplo"), { canal: "email", email: "vagas@empresa.exemplo" });
  assert.strictEqual(extrairDestino("![x](https://camo.githubusercontent.com/a.png) veja https://github.com/org/vagas/issues/2"), null);
  assert.strictEqual(extrairDestino(""), null);
  assert.strictEqual(extrairDestino(null), null);
});

test("destino: ehUrlDoGithub e issueDaUrl", () => {
  assert.ok(ehUrlDoGithub("https://github.com/org/vagas/issues/1"));
  assert.ok(ehUrlDoGithub("https://www.github.com/org/vagas"));
  assert.ok(!ehUrlDoGithub("https://empresa.gupy.io/jobs/1?ref=github.com"));
  assert.deepStrictEqual(issueDaUrl("https://github.com/org/vagas/issues/12"), { dono: "org", repo: "vagas", numero: 12 });
  assert.strictEqual(issueDaUrl("https://github.com/org/vagas/pull/12"), null);
});

test("conector: issue só com e-mail vira vaga de canal e-mail (a url fica a da issue) e a linha da planilha marca envio manual", async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => [{ title: "Dev Jr", html_url: "https://github.com/org/vagas/issues/8", body: "Mande para rh@empresa.exemplo", labels: [], created_at: "2026-12-01T00:00:00Z", state: "open" }] });
  const [conector] = criarConectoresGithub({ repos: ["org/vagas"], fetchImpl });
  const [vaga] = await conector.buscar({ foco: "geral" });
  assert.strictEqual(vaga.canal, "email");
  assert.strictEqual(vaga.email, "rh@empresa.exemplo");
  const linha = paraVagaDaPlanilha({ vaga, pontos: 1, ehVagaDF: false, modalidade: "remoto", alertas: [], ia: [], stack: [], area: "dev" });
  assert.strictEqual(linha.motivoPendencia, "Envio manual por e-mail");
  assert.match(linha.observacoes, /E-mail: rh@empresa\.exemplo/);
});

// ---- --fix-github-sheet ----

const SHEET = "https://docs.google.com/spreadsheets/d/PLANILHA123/edit";
const LINHA = (n, titulo, url, situacao = "Se candidatar", k = "", l = "") => [String(n), titulo, url, "Acme Exemplo", "Busca automática - GitHub", "", "", "Sim", situacao, "Assim que possível", k, l];

function cenario(linhas, issues, { dryRun = false } = {}) {
  const saidaDir = fs.mkdtempSync(path.join(os.tmpdir(), "fx-"));
  const config = montarConfig({ OUTPUT_DIR: saidaDir, GOOGLE_SHEET_URL: SHEET, GITHUB_TOKEN: "TOKEN-FALSO" }, { dryRun });
  const escritas = [];
  const cliente = {
    async obterValores() { return linhas; },
    async escreverValores(_id, faixa, valores) { escritas.push({ faixa: faixa.split("!")[1], valores }); }
  };
  const chamadas = [];
  const fetchImpl = async (url, init) => {
    chamadas.push({ url, init });
    const issue = issues[url];
    return issue ? { ok: true, status: 200, json: async () => issue } : { ok: false, status: 404, json: async () => ({}) };
  };
  return { config, cliente, escritas, chamadas, fetchImpl };
}
const API = (n) => `https://api.github.com/repos/org/vagas/issues/${n}`;
const GH = (n) => `https://github.com/org/vagas/issues/${n}`;

test("fix: fechada, link, e-mail e sem destino; só linhas não enviadas com /issues/; token no Authorization", async () => {
  const c = cenario([
    LINHA(1, "Fechada", GH(1)),
    LINHA(2, "Com link", GH(2)),
    LINHA(3, "Com e-mail", GH(3), "Se candidatar", "CV gerado - aguardando revisão", "Remoto"),
    LINHA(4, "Sem destino", GH(4)),
    LINHA(5, "Já enviada", GH(5), "Candidatura enviada"),
    LINHA(6, "Gupy normal", "https://empresa.gupy.io/jobs/6")
  ], {
    [API(1)]: { state: "closed", body: "https://empresa.gupy.io/jobs/1" },
    [API(2)]: { state: "open", body: "Inscrição: https://jobs.lever.co/x/2" },
    [API(3)]: { state: "open", body: "Envie para rh@empresa.exemplo" },
    [API(4)]: { state: "open", body: "sem nada" }
  });
  registrarCv(c.config, GH(2), path.join(c.config.pastas.curriculos, "02-com-link.pdf"));
  fs.writeFileSync(path.join(c.config.pastas.curriculos, "02-com-link.pdf"), "%PDF-falso");

  const r = await corrigirPlanilhaGithub({ config: c.config, clienteSheets: c.cliente, fetchImpl: c.fetchImpl, saida: () => {} });
  assert.deepStrictEqual(c.chamadas.map((x) => x.url), [API(1), API(2), API(3), API(4)]); // enviada e não-GitHub nem são consultadas
  assert.ok(c.chamadas.every((x) => x.init.headers.Authorization === "Bearer TOKEN-FALSO"));
  assert.deepStrictEqual(c.escritas, [
    { faixa: "K5:K5", valores: [["Descartada (vaga encerrada)"]] },
    { faixa: "C6:C6", valores: [["https://jobs.lever.co/x/2"]] },
    { faixa: "K7:K7", valores: [["Envio manual por e-mail - CV gerado"]] },
    { faixa: "L7:L7", valores: [["Remoto | E-mail: rh@empresa.exemplo"]] },
    { faixa: "K8:K8", valores: [["Descartada (sem link de candidatura)"]] }
  ]);
  assert.deepStrictEqual(r, { consultadas: 4, encerradas: 1, urlsTrocadas: 1, porEmail: 1, semLink: 1, duplicadas: 0, falhas: 0 });
  // O vínculo com o CV já gerado acompanha a URL nova.
  assert.ok(cvDaVaga(c.config, "https://jobs.lever.co/x/2"));
  assert.strictEqual(cvDaVaga(c.config, GH(2)), null);
});

test("fix: idempotente (linha já resolvida não é consultada), --dry-run não escreve, falha da API deixa a linha como está", async () => {
  const resolvidas = cenario([LINHA(1, "A", GH(1), "Se candidatar", "Descartada (vaga encerrada)"), LINHA(2, "B", GH(2), "Se candidatar", "Envio manual por e-mail")], {});
  await corrigirPlanilhaGithub({ config: resolvidas.config, clienteSheets: resolvidas.cliente, fetchImpl: resolvidas.fetchImpl, saida: () => {} });
  assert.deepStrictEqual(resolvidas.chamadas, []);
  assert.deepStrictEqual(resolvidas.escritas, []);

  const seco = cenario([LINHA(1, "A", GH(1))], { [API(1)]: { state: "closed", body: "" } }, { dryRun: true });
  await corrigirPlanilhaGithub({ config: seco.config, clienteSheets: seco.cliente, fetchImpl: seco.fetchImpl, saida: () => {} });
  assert.deepStrictEqual(seco.escritas, []);

  const falha = cenario([LINHA(1, "A", GH(9))], {});
  const r = await corrigirPlanilhaGithub({ config: falha.config, clienteSheets: falha.cliente, fetchImpl: falha.fetchImpl, saida: () => {} });
  assert.strictEqual(r.falhas, 1);
  assert.deepStrictEqual(falha.escritas, []);
});

test("fix: link que já está em outra linha não vira vaga repetida", async () => {
  const c = cenario([LINHA(1, "A", GH(1)), LINHA(2, "B", "https://jobs.lever.co/x/1")], { [API(1)]: { state: "open", body: "https://jobs.lever.co/x/1" } });
  await corrigirPlanilhaGithub({ config: c.config, clienteSheets: c.cliente, fetchImpl: c.fetchImpl, saida: () => {} });
  assert.deepStrictEqual(c.escritas, [{ faixa: "K5:K5", valores: [["Descartada (vaga duplicada)"]] }]);
});

test("cli: --fix-github-sheet roda sozinho (ou com --dry-run) e cobra planilha e conta de serviço", async () => {
  assert.strictEqual(lerArgumentos(["--fix-github-sheet"]).corrigirGithub, true);
  assert.strictEqual(lerArgumentos(["--fix-github-sheet", "--dry-run"]).dryRun, true);
  assert.throws(() => lerArgumentos(["--fix-github-sheet", "--only-apply"]), /sozinho/);
  assert.throws(() => lerArgumentos(["--fix-github-sheet", "--login"]), /sozinho/);

  const saidas = [];
  assert.strictEqual(await executar(["--fix-github-sheet"], { env: {}, saida: (t) => saidas.push(t) }), 1);
  assert.match(saidas.join("\n"), /GOOGLE_SHEET_URL/);

  let recebido = null;
  const codigo = await executar(["--fix-github-sheet", "--dry-run"], {
    env: { GOOGLE_SHEET_URL: SHEET, GOOGLE_SERVICE_ACCOUNT_FILE: __filename }, saida: () => {},
    corrigirGithub: async (o) => { recebido = o; }
  });
  assert.strictEqual(codigo, 0);
  assert.strictEqual(recebido.config.escreverPlanilha, false);
});

test("destino: link genérico (home da empresa) não é destino; o domínio vai para o log do conector", async () => {
  const { dominiosSemCandidatura } = require("../../../pipeline/radar/destino");
  const corpo = "Conheça a empresa: https://www.empresa.exemplo/sobre e https://blog.outra.exemplo/post";
  assert.strictEqual(extrairDestino(corpo), null);
  assert.deepStrictEqual(dominiosSemCandidatura(corpo), ["empresa.exemplo", "blog.outra.exemplo"]);

  const registros = [];
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => [{ title: "Dev Jr", html_url: "https://github.com/org/vagas/issues/7", body: corpo, labels: [], created_at: "2026-12-01T00:00:00Z", state: "open" }] });
  const [conector] = criarConectoresGithub({ repos: ["org/vagas"], fetchImpl, registrar: (tipo, entrada) => registros.push({ tipo, ...entrada }) });
  assert.deepStrictEqual(await conector.buscar({ foco: "geral" }), []);
  assert.strictEqual(registros.length, 1);
  assert.strictEqual(registros[0].motivo, "sem link de candidatura");
  assert.deepStrictEqual(registros[0].dominios, ["empresa.exemplo", "blog.outra.exemplo"]);
  assert.ok(!JSON.stringify(registros[0]).includes("/sobre")); // só o domínio, nunca o caminho
});

test("fix: home da empresa vira 'sem link' e registra o domínio; K só é limpa quando é a pendência exata do GitHub", async () => {
  const logs = require("../../../pipeline/logs");
  const PENDENCIA = "Pendência: link do GitHub, falta extrair o link real de candidatura (rode --fix-github-sheet)";
  const c = cenario([
    LINHA(1, "Só home", GH(1)),
    LINHA(2, "Com CV", GH(2), "Se candidatar", PENDENCIA),
    LINHA(3, "Sem CV", GH(3), "Se candidatar", PENDENCIA),
    LINHA(4, "Outra pendência", GH(4), "Se candidatar", "Pendência: CAPTCHA")
  ], {
    [API(1)]: { state: "open", body: "https://www.empresa.exemplo/home" },
    [API(2)]: { state: "open", body: "https://jobs.lever.co/x/2" },
    [API(3)]: { state: "open", body: "https://jobs.lever.co/x/3" },
    [API(4)]: { state: "open", body: "https://jobs.lever.co/x/4" }
  });
  fs.mkdirSync(c.config.pastas.curriculos, { recursive: true });
  fs.writeFileSync(path.join(c.config.pastas.curriculos, "02.pdf"), "%PDF-falso");
  registrarCv(c.config, GH(2), path.join(c.config.pastas.curriculos, "02.pdf"));

  await corrigirPlanilhaGithub({ config: c.config, clienteSheets: c.cliente, fetchImpl: c.fetchImpl, saida: () => {} });
  assert.deepStrictEqual(c.escritas, [
    { faixa: "K5:K5", valores: [["Descartada (sem link de candidatura)"]] },
    { faixa: "C6:C6", valores: [["https://jobs.lever.co/x/2"]] },
    { faixa: "K6:K6", valores: [["CV gerado - aguardando revisão"]] }, // pendência do GitHub trocada; o PDF existe
    { faixa: "C7:C7", valores: [["https://jobs.lever.co/x/3"]] },
    { faixa: "K7:K7", valores: [[""]] }, // sem PDF: K limpa
    { faixa: "C8:C8", valores: [["https://jobs.lever.co/x/4"]] } // outra pendência: K intocada
  ]);
  const [descarte] = logs.ler(c.config.pastas.logs, "descartes");
  assert.deepStrictEqual(descarte.dominios, ["empresa.exemplo"]);
});
