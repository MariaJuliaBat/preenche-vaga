// Etapa 4 do Auto-Apply: planilha (colunas I, K, L), Pendências, Recibo e modos (A24 a A29). Navegador e planilha FALSOS.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const { criarEtapaCandidatura, ordenarPorChance } = require("../../../pipeline/apply/etapa");
const { montarObservacoes, atualizarCandidatura, lerPendentesDeCurriculo, lerVagasParaCandidatar } = require("../../../pipeline/sheets");
const { registrarCv, cvDaVaga } = require("../../../pipeline/curriculo/manifesto");
const { montarConfig } = require("../../../pipeline/config");
const { resultadoVazio, formatarResumo } = require("../../../pipeline/resumo");
const logs = require("../../../pipeline/logs");

const SHEET = "https://docs.google.com/spreadsheets/d/PLANILHA123/edit";
const DOC = "https://docs.google.com/document/d/DOC123/edit";

/** Planilha falsa: linha 5 em diante; guarda as escritas por faixa. */
function planilhaFalsa(linhas) {
  const escritas = [];
  return {
    escritas,
    async obterValores(_id, faixa) { return /!A4:L4$/.test(faixa) ? [["Nº", "Vaga", "Link da vaga"]] : linhas; },
    async escreverValores(_id, faixa, valores) { escritas.push({ faixa: faixa.split("!")[1], valores }); }
  };
}

function montar({ dryRun = false, autoSubmit = true, linhas }) {
  const saida = fs.mkdtempSync(path.join(os.tmpdir(), "ap-"));
  const config = montarConfig({ AUTO_SUBMIT: String(autoSubmit), OUTPUT_DIR: saida, GOOGLE_SHEET_URL: SHEET, GOOGLE_DOC_CV_BASE_URL: DOC, APPLY_HEADLESS: "true" }, { dryRun });
  const aberturas = [];
  const paginas = [];
  const contexto = new EventEmitter();
  contexto.pages = () => paginas.filter((p) => !p.fechada);
  contexto.newPage = async () => {
    const p = { visitadas: [], fechada: false, async goto(u) { this.visitadas.push(u); }, async waitForLoadState() {}, async close() { this.fechada = true; } };
    paginas.push(p);
    return p;
  };
  contexto.close = async () => { contexto.emit("close"); };
  const cliente = planilhaFalsa(linhas);
  const deps = (candidatar) => ({
    clienteSheets: cliente, candidatar,
    abrir: async (o) => { aberturas.push(o); return contexto; },
    lerComplementares: () => ({ dados: { cpf: "000.000.000-00" }, existe: true })
  });
  return { config, cliente, deps, aberturas, paginas, saida };
}

const LINHA = (n, titulo, url, situacao = "Se candidatar", k = "", l = "") => [String(n), titulo, url, "Acme Exemplo", "Busca automática - Gupy", "", "", "Sim", situacao, "Assim que possível", k, l];

// O Perfil vem do parser real, com o currículo FICTÍCIO da fixture A.
const { TEXTO_A } = require("../fixtures-curriculo");

async function rodar(cenario, candidatar) {
  const etapa = criarEtapaCandidatura({ ...cenario.deps(candidatar), lerTexto: async () => TEXTO_A });
  const resultado = resultadoVazio();
  await etapa({ config: cenario.config, resultado, logs, saida: () => {} });
  return resultado;
}

test("A26: montarObservacoes acrescenta CV e Recibo ao fim, sem apagar alerta, e substitui o sufixo antigo", () => {
  assert.strictEqual(montarObservacoes("Exige bacharelado", { cv: "output/cvs/01-a.pdf", recibo: "output/receipts/01-a-recibo.png" }),
    "Exige bacharelado | CV: output/cvs/01-a.pdf | Recibo: output/receipts/01-a-recibo.png");
  assert.strictEqual(montarObservacoes("", { cv: "output/cvs/01-a.pdf", recibo: null }), "CV: output/cvs/01-a.pdf");
  assert.strictEqual(
    montarObservacoes("Alerta X | CV: output/cvs/velho.pdf | Recibo: output/receipts/velho.png", { cv: "output/cvs/novo.pdf", recibo: "output/receipts/novo.png" }),
    "Alerta X | CV: output/cvs/novo.pdf | Recibo: output/receipts/novo.png"
  );
});

test("A26: atualizarCandidatura escreve I, K e L da linha certa e preserva J", async () => {
  const cliente = planilhaFalsa([LINHA(1, "A", "https://x.exemplo/1"), LINHA(2, "B", "https://x.exemplo/2", "Se candidatar", "CV gerado", "Aviso antigo")]);
  assert.strictEqual(await atualizarCandidatura(cliente, "ID", "https://x.exemplo/2/?utm_source=a", { enviada: true, status: "Candidatura enviada - CV adaptado", cv: "output/cvs/b.pdf", recibo: "output/receipts/b.png" }), true);
  assert.deepStrictEqual(cliente.escritas, [
    { faixa: "I6:I6", valores: [["Candidatura enviada"]] },
    { faixa: "K6:L6", valores: [["Candidatura enviada - CV adaptado", "Aviso antigo | CV: output/cvs/b.pdf | Recibo: output/receipts/b.png"]] }
  ]);
  assert.strictEqual(await atualizarCandidatura(cliente, "ID", "https://nao-esta/na/planilha", { enviada: false, status: "x" }), false);
});

test("A28: vaga já enviada não volta; Pendência de candidatura não pede CV de novo", async () => {
  const cliente = planilhaFalsa([
    LINHA(1, "Enviada", "https://x.exemplo/1", "Candidatura enviada"),
    LINHA(2, "Aberta", "https://x.exemplo/2"),
    LINHA(3, "Com pendência", "https://x.exemplo/3", "Se candidatar", "Pendência: aceite de termos")
  ]);
  assert.deepStrictEqual((await lerVagasParaCandidatar(cliente, "ID")).map((v) => v.titulo), ["Aberta", "Com pendência"]);
  assert.deepStrictEqual((await lerPendentesDeCurriculo(cliente, "ID")).map((v) => v.titulo), ["Aberta"]);
});

test("A11: o manifesto liga o PDF à vaga pela URL; vaga sem CV não ganha o de outra", () => {
  const config = { pastas: { curriculos: fs.mkdtempSync(path.join(os.tmpdir(), "cvs-")) } };
  const pdf = path.join(config.pastas.curriculos, "01-vaga-a.pdf");
  fs.writeFileSync(pdf, "%PDF");
  registrarCv(config, "https://x.exemplo/vaga/a?utm_source=z", pdf);
  assert.strictEqual(cvDaVaga(config, "https://x.exemplo/vaga/a"), pdf);
  assert.strictEqual(cvDaVaga(config, "https://x.exemplo/vaga/b"), null);
});

test("A24, A26, A29: enviada atualiza I, K e L, conta no resumo e não gera Pendência; uma vaga ruim não derruba as outras", async () => {
  const cenario = montar({ linhas: [LINHA(1, "Dev A", "https://empresa.gupy.io/jobs/1", "Se candidatar", "CV gerado - aguardando revisão", "Alerta P11")], });
  cenario.cliente.escritas.length = 0;
  const cv = path.join(cenario.config.pastas.curriculos, "01-dev-a.pdf");
  fs.mkdirSync(cenario.config.pastas.curriculos, { recursive: true });
  fs.writeFileSync(cv, "%PDF");
  registrarCv(cenario.config, "https://empresa.gupy.io/jobs/1", cv);
  const recibo = path.join(cenario.config.pastas.recibos, "01-dev-a-recibo.png");
  const chamadas = [];
  const r = await rodar(cenario, async (pagina, opcoes) => {
    chamadas.push(opcoes);
    return { resultado: "enviada", motivos: [], preenchidos: 5, recibo, protocolo: null };
  });
  assert.strictEqual(r.enviadas, 1);
  assert.strictEqual(r.pendencias, 0);
  assert.strictEqual(chamadas[0].cvPath, cv); // o PDF desta vaga
  assert.strictEqual(chamadas[0].enviar, true);
  assert.ok(chamadas[0].dominiosPermitidos.includes("empresa.gupy.io") && chamadas[0].dominiosPermitidos.includes("indeed.com") && !chamadas[0].dominiosPermitidos.includes("trampos.co"));
  assert.deepStrictEqual(cenario.cliente.escritas.map((e) => e.faixa), ["I5:I5", "K5:L5"]);
  assert.strictEqual(cenario.cliente.escritas[0].valores[0][0], "Candidatura enviada");
  const l = cenario.cliente.escritas[1].valores[0];
  assert.strictEqual(l[0], "Candidatura enviada - CV adaptado");
  assert.match(l[1], /^Alerta P11 \| CV: .*\/cvs\/01-dev-a\.pdf \| Recibo: .*\/receipts\/01-dev-a-recibo\.png$/);
  assert.ok(!l[1].includes(os.tmpdir().replace(/\\/g, "/")) && !/[A-Za-z]:\//.test(l[1]), "sem diretório do usuário na planilha");
  assert.deepStrictEqual(logs.ler(cenario.config.pastas.logs, "pendencias"), []);
  assert.match(formatarResumo(r, { dryRun: false, enviarCandidatura: true }), /1 enviada\(s\), 0 pendência\(s\)/);
});

test("A25, A26: Pendência vira linha em pendencias.jsonl, status na planilha e I continua \"Se candidatar\"", async () => {
  const cenario = montar({ linhas: [LINHA(1, "Dev B", "https://forms.exemplo.com/vaga/2")] });
  const recibo = path.join(cenario.config.pastas.recibos, "01-dev-b-pendencia.png");
  const r = await rodar(cenario, async () => ({ resultado: "pendencia", motivos: [{ motivo: "aceite de termos", campo: "Li e aceito os termos" }], preenchidos: 4, recibo, protocolo: null }));
  assert.strictEqual(r.pendencias, 1);
  assert.strictEqual(r.enviadas, 0);
  const [registro] = logs.ler(cenario.config.pastas.logs, "pendencias");
  assert.strictEqual(registro.motivo, "aceite de termos");
  assert.strictEqual(registro.detalhe, "Li e aceito os termos");
  assert.strictEqual(registro.fonte, "formulário web");
  assert.match(registro.recibo, /receipts\/01-dev-b-pendencia\.png$/);
  assert.strictEqual(cenario.cliente.escritas[0].valores[0][0], "Se candidatar");
  assert.match(cenario.cliente.escritas[1].valores[0][0], /^Pendência: aceite de termos \(Li e aceito os termos\)$/);
});

test("A23: o CPF e os demais Dados Complementares nunca vão para log, planilha ou resumo", async () => {
  const cenario = montar({ linhas: [LINHA(1, "Dev C", "https://forms.exemplo.com/vaga/3")] });
  const r = await rodar(cenario, async (pagina, opcoes) => {
    assert.strictEqual(opcoes.dados.cpf, "000.000.000-00"); // o motor recebe o dado...
    return { resultado: "pendencia", motivos: [{ motivo: "campo obrigatório sem dado", campo: "CPF" }], preenchidos: 1, recibo: null, protocolo: null };
  });
  const tudo = JSON.stringify(cenario.cliente.escritas) + JSON.stringify(logs.ler(cenario.config.pastas.logs, "pendencias")) + formatarResumo(r, { dryRun: false, enviarCandidatura: true });
  assert.ok(!tudo.includes("000.000.000-00")); // ...mas ele não sai daqui
});

test("A27: --dry-run não escreve na planilha nem em pendencias.jsonl, e a Tentativa é só simulada", async () => {
  const cenario = montar({ dryRun: true, linhas: [LINHA(1, "Dev D", "https://forms.exemplo.com/vaga/4"), LINHA(2, "Dev E", "https://forms.exemplo.com/vaga/5")] });
  const modos = [];
  const r = await rodar(cenario, async (pagina, opcoes) => {
    modos.push([opcoes.dryRun, opcoes.enviar]);
    return modos.length === 1
      ? { resultado: "simulada", motivos: [], preenchidos: 3, recibo: null, protocolo: null }
      : { resultado: "pendencia", motivos: [{ motivo: "aceite de termos" }], preenchidos: 3, recibo: null, protocolo: null };
  });
  assert.deepStrictEqual(modos, [[true, false], [true, false]]); // AUTO_SUBMIT=true, mas dry-run vence
  assert.strictEqual(r.simuladas, 1);
  assert.deepStrictEqual(cenario.cliente.escritas, []);
  assert.deepStrictEqual(logs.ler(cenario.config.pastas.logs, "pendencias"), []);
  assert.ok(cenario.paginas.every((p) => p.fechada), "dry-run fecha as abas");
});

test("A29: erro numa vaga vira Pendência e as demais continuam; o texto do erro não vai para o log", async () => {
  const cenario = montar({ linhas: [LINHA(1, "Dev F", "https://forms.exemplo.com/vaga/6"), LINHA(2, "Dev G", "https://forms.exemplo.com/vaga/7")] });
  let n = 0;
  const r = await rodar(cenario, async () => {
    n += 1;
    if (n === 1) throw new Error("Falhou ao ler 000.000.000-00 da página");
    return { resultado: "enviada", motivos: [], preenchidos: 2, recibo: null, protocolo: null };
  });
  assert.strictEqual(r.pendencias, 1);
  assert.strictEqual(r.enviadas, 1);
  assert.ok(!JSON.stringify(logs.ler(cenario.config.pastas.logs, "pendencias")).includes("000.000.000-00"));
});

test("sessão: o navegador abre na pasta da Sessão; visível por padrão, escondido com APPLY_HEADLESS=true", async () => {
  const cenario = montar({ linhas: [LINHA(1, "Dev H", "https://forms.exemplo.com/vaga/8")] });
  await rodar(cenario, async () => ({ resultado: "simulada", motivos: [], preenchidos: 0, recibo: null, protocolo: null }));
  assert.deepStrictEqual(cenario.aberturas, [{ pasta: cenario.config.pastas.sessaoNavegador, visivel: false }]); // headless no teste
  assert.strictEqual(montarConfig({}).apply.headless, false);
});

test("sem vagas \"Se candidatar\", não abre o navegador", async () => {
  const cenario = montar({ linhas: [LINHA(1, "Já enviada", "https://x.exemplo/1", "Candidatura enviada")] });
  const r = await rodar(cenario, async () => assert.fail("não deveria chamar"));
  assert.deepStrictEqual(cenario.aberturas, []);
  assert.ok(r.avisosPerfil.some((a) => /Nenhuma vaga/.test(a)));
});


// ---- Tela de login durante o --only-apply: pausa a vaga e espera a pessoa logar ----

/** Contexto falso cujas páginas começam numa tela de login; goto na URL da vaga "completa" o login. */
function cenarioDeLogin({ headless = false, vagas = 1 } = {}) {
  const linhas = Array.from({ length: vagas }, (_, i) => LINHA(i + 1, `Dev ${i + 1}`, `https://empresa.gupy.io/jobs/${i + 1}`));
  const cenario = montar({ linhas, dryRun: true });
  cenario.config.apply.headless = headless;
  const visitas = [];
  const contexto = new EventEmitter();
  let abertas = 0;
  contexto.newPage = async () => {
    abertas += 1;
    const pagina = { fechada: false, endereco: "https://portal.gupy.io/candidates/login", url() { return this.endereco; }, isClosed() { return this.fechada; },
      async goto(u) { visitas.push(u); if (this.logado) this.endereco = u; }, async waitForLoadState() {}, async close() { this.fechada = true; } };
    pagina.logado = false;
    cenario.ultimaPagina = pagina;
    return pagina;
  };
  contexto.pages = () => [];
  contexto.close = async () => { contexto.emit("close"); };
  return { cenario, contexto, visitas, abertas: () => abertas };
}

async function rodarComLogin(c, { aguardar, candidatar }) {
  const saidas = [];
  const etapa = criarEtapaCandidatura({
    ...c.cenario.deps(candidatar), abrir: async () => c.contexto, lerTexto: async () => TEXTO_A, aguardarLogin: aguardar
  });
  const resultado = resultadoVazio();
  await etapa({ config: c.cenario.config, resultado, logs, saida: (t) => saidas.push(t) });
  return { resultado, saidas };
}

test("login: página que cai em tela de login pausa a vaga, avisa, espera e depois preenche (sem pular nem fechar)", async () => {
  const c = cenarioDeLogin();
  let candidatadas = 0;
  const { resultado, saidas } = await rodarComLogin(c, {
    aguardar: async (pagina) => { pagina.logado = true; return "logou"; },
    candidatar: async () => { candidatadas += 1; return { resultado: "simulada", motivos: [], preenchidos: 1, recibo: null, protocolo: null }; }
  });
  assert.match(saidas.join("\n"), /Login necessário em "Dev 1".*não feche/);
  assert.strictEqual(candidatadas, 1);
  assert.deepStrictEqual(c.visitas, ["https://empresa.gupy.io/jobs/1", "https://empresa.gupy.io/jobs/1"]); // abre, espera o login, abre de novo
  assert.strictEqual(resultado.simuladas, 1);
  assert.strictEqual(resultado.pendencias, 0);
});

test("login: janela fechada durante a espera encerra a execução sem preencher nem avançar para as outras vagas", async () => {
  const c = cenarioDeLogin({ vagas: 2 });
  const { resultado, saidas } = await rodarComLogin(c, {
    aguardar: async () => "fechou",
    candidatar: async () => assert.fail("não deveria preencher sem login")
  });
  assert.strictEqual(c.abertas(), 1);
  assert.deepStrictEqual(resultado.candidaturas.map((x) => x.motivos), [["login necessário"]]);
  assert.match(saidas.join("\n"), /Navegador fechado durante o login/);
});

test("login: com a janela escondida (APPLY_HEADLESS=true) não espera: vira Pendência 'login necessário' e orienta o --login", async () => {
  const c = cenarioDeLogin({ headless: true });
  const { resultado, saidas } = await rodarComLogin(c, {
    aguardar: async () => assert.fail("não dá para logar com a janela escondida"),
    candidatar: async () => assert.fail("não deveria preencher a tela de login")
  });
  assert.deepStrictEqual(resultado.candidaturas.map((x) => x.motivos), [["login necessário"]]);
  assert.match(saidas.join("\n"), /npm run pipeline -- --login/);
});

// ---- Filtro da planilha, limite e abas abertas ----
const { marcarDescartada } = require("../../../pipeline/sheets");

test("filtro: vaga PcD, presencial fora de Brasília ou de área descartada vira \"Descartada (filtro)\" e nunca abre navegador", async () => {
  const cenario = montar({ linhas: [
    LINHA(1, "Desenvolvedor Júnior - Vaga exclusiva PcD", "https://empresa.gupy.io/jobs/1"),
    LINHA(2, "Desenvolvedor Júnior", "https://empresa.gupy.io/jobs/2", "Se candidatar", "", "Presencial - São Paulo, SP"),
    LINHA(3, "Vendedor externo", "https://empresa.gupy.io/jobs/3")
  ] });
  const r = await rodar(cenario, async () => assert.fail("não deveria abrir página"));
  assert.deepStrictEqual(cenario.aberturas, []);
  assert.deepStrictEqual(cenario.paginas, []);
  assert.deepStrictEqual(cenario.cliente.escritas.map((e) => e.faixa), ["K5:K5", "K6:K6", "K7:K7"]);
  assert.ok(cenario.cliente.escritas.every((e) => e.valores[0][0] === "Descartada (filtro)"));
  assert.deepStrictEqual(logs.ler(cenario.config.pastas.logs, "descartes").map((d) => d.motivo), ["PcD", "local", "área"]);
  assert.strictEqual(r.candidaturas.length, 0);
});

test("filtro: com --dry-run descarta sem escrever na planilha nem no log; vaga boa segue", async () => {
  const cenario = montar({ dryRun: true, linhas: [LINHA(1, "Dev Júnior PcD", "https://empresa.gupy.io/jobs/1"), LINHA(2, "Dev Júnior", "https://empresa.gupy.io/jobs/2")] });
  let n = 0;
  await rodar(cenario, async () => { n += 1; return { resultado: "simulada", motivos: [], preenchidos: 1, recibo: null, protocolo: null }; });
  assert.strictEqual(n, 1);
  assert.deepStrictEqual(cenario.cliente.escritas, []);
  assert.deepStrictEqual(logs.ler(cenario.config.pastas.logs, "descartes"), []);
});

test("filtro: linha já \"Descartada (filtro)\" não volta para a candidatura nem ganha currículo", async () => {
  const cliente = planilhaFalsa([LINHA(1, "Dev A", "https://x.exemplo/1", "Se candidatar", "Descartada (filtro)"), LINHA(2, "Dev B", "https://x.exemplo/2")]);
  assert.deepStrictEqual((await lerVagasParaCandidatar(cliente, "ID")).map((v) => v.titulo), ["Dev B"]);
  assert.deepStrictEqual((await lerPendentesDeCurriculo(cliente, "ID")).map((v) => v.titulo), ["Dev B"]);
  assert.strictEqual(await marcarDescartada(cliente, "ID", "https://x.exemplo/2?utm_source=z"), true);
  assert.deepStrictEqual(cliente.escritas, [{ faixa: "K6:K6", valores: [["Descartada (filtro)"]] }]);
});

test("limite: abre só --limit vagas (padrão 3), uma por vez, e as que nunca foram tentadas passam na frente das Pendências", async () => {
  const linhas = [LINHA(1, "Dev 1", "https://forms.exemplo.com/1", "Se candidatar", "Pendência: aceite de termos"), ...[2, 3, 4, 5].map((n) => LINHA(n, `Dev ${n}`, `https://forms.exemplo.com/${n}`))];
  const cenario = montar({ dryRun: true, linhas });
  const visitadas = [];
  const execucao = { atual: 0, max: 0 };
  const r = await rodar(cenario, async (pagina) => {
    execucao.atual += 1; execucao.max = Math.max(execucao.max, execucao.atual);
    visitadas.push(pagina.visitadas[0]);
    await new Promise((resolve) => setTimeout(resolve, 5));
    execucao.atual -= 1;
    return { resultado: "simulada", motivos: [], preenchidos: 1, recibo: null, protocolo: null };
  });
  assert.deepStrictEqual(visitadas, ["https://forms.exemplo.com/2", "https://forms.exemplo.com/3", "https://forms.exemplo.com/4"]);
  assert.strictEqual(execucao.max, 1);
  assert.strictEqual(r.candidaturas.length, 3);

  const um = montar({ dryRun: true, linhas });
  um.config.apply.limite = 1;
  const r1 = await rodar(um, async () => ({ resultado: "simulada", motivos: [], preenchidos: 1, recibo: null, protocolo: null }));
  assert.strictEqual(r1.candidaturas.length, 1);
});

test("abas: pulada, CAPTCHA, login ou erro fecham a aba na hora; só fica aberta a que foi preenchida e espera a revisão", async () => {
  const linhas = [1, 2, 3, 4].map((n) => LINHA(n, `Dev ${n}`, `https://forms.exemplo.com/${n}`));
  const cenario = montar({ linhas });
  cenario.config.apply.headless = false; // janela visível: pendência preenchida fica aberta
  cenario.config.apply.limite = 4;
  const respostas = [
    { resultado: "pendencia", motivos: [{ motivo: "captcha ou verificação em duas etapas" }], preenchidos: 0, recibo: null, protocolo: null },
    { resultado: "pendencia", motivos: [{ motivo: "login expirado" }], preenchidos: 0, recibo: null, protocolo: null },
    () => { throw new Error("quebrou"); },
    { resultado: "pendencia", motivos: [{ motivo: "aceite de termos" }], preenchidos: 5, recibo: null, protocolo: null }
  ];
  let i = 0;
  const d = cenario.deps(async () => { const x = respostas[i++]; return typeof x === "function" ? x() : x; });
  const abrirOriginal = d.abrir;
  let ctxAberto = null;
  d.abrir = async (o) => { ctxAberto = await abrirOriginal(o); return ctxAberto; };
  // a pessoa "fecha a janela" depois de revisar: repete o evento até a etapa terminar
  const fechador = setInterval(() => ctxAberto && ctxAberto.emit("close"), 20);
  try {
    await criarEtapaCandidatura({ ...d, lerTexto: async () => TEXTO_A })({ config: cenario.config, resultado: resultadoVazio(), logs, saida: () => {} });
  } finally { clearInterval(fechador); }
  assert.deepStrictEqual(cenario.paginas.map((p) => p.fechada), [true, true, true, false]);
});

test("link fora de Gupy, InfoJobs e Indeed (Sólides incluída) segue como formulário web genérico e clica em Candidatar-se; portal não", async () => {
  const cenario = montar({ dryRun: true, linhas: [
    LINHA(1, "Dev 1", "https://carreiras.empresa-exemplo.com/vaga/1"),
    LINHA(2, "Dev 2", "https://empresa.gupy.io/jobs/2"),
    LINHA(3, "Dev 3", "https://vagas.solides.com.br/vaga/3")
  ] });
  const generico = [];
  await rodar(cenario, async (pagina, opcoes) => { generico.push(opcoes.generico); return { resultado: "simulada", motivos: [], preenchidos: 1, recibo: null, protocolo: null }; });
  assert.deepStrictEqual(generico, [true, false, true]);
});

// ---- Trava do GitHub e vaga de e-mail ----

test("GitHub: link de issue nunca abre aba; vira Pendência explicando que falta o link real e não gasta o --limit", async () => {
  const cenario = montar({ linhas: [
    LINHA(1, "Dev Júnior A", "https://github.com/org/vagas/issues/1"),
    LINHA(2, "Dev Júnior B", "https://empresa.gupy.io/jobs/2")
  ] });
  cenario.config.apply.limite = 1;
  const visitadas = [];
  const r = await rodar(cenario, async (pagina) => { visitadas.push(...pagina.visitadas); return { resultado: "simulada", motivos: [], preenchidos: 1, recibo: null, protocolo: null }; });
  assert.deepStrictEqual(visitadas, ["https://empresa.gupy.io/jobs/2"]); // a vaga do GitHub não consumiu o limite e nunca foi aberta
  assert.ok(cenario.paginas.every((p) => !p.visitadas.some((u) => u.includes("github.com"))));
  const gh = r.candidaturas.find((c) => c.titulo === "Dev Júnior A");
  assert.strictEqual(gh.resultado, "pendencia");
  assert.match(gh.motivos[0], /falta extrair o link real/);
  const escrita = cenario.cliente.escritas.find((e) => e.faixa === "K5:L5");
  assert.match(escrita.valores[0][0], /^Pendência: link do GitHub/);
  assert.strictEqual(logs.ler(cenario.config.pastas.logs, "pendencias").length, 1);
});

test("GitHub: só vagas do GitHub não abrem nem o navegador; já marcada não regrava; --dry-run não escreve", async () => {
  const marcada = montar({ linhas: [LINHA(1, "Dev Júnior", "https://github.com/org/vagas/issues/1", "Se candidatar", "Pendência: link do GitHub, falta extrair o link real de candidatura (rode --fix-github-sheet)")] });
  await rodar(marcada, async () => assert.fail("não deveria abrir página"));
  assert.deepStrictEqual(marcada.aberturas, []);
  assert.deepStrictEqual(marcada.cliente.escritas, []);

  const seco = montar({ dryRun: true, linhas: [LINHA(1, "Dev Júnior", "https://www.github.com/org/vagas/issues/2")] });
  const r = await rodar(seco, async () => assert.fail("não deveria abrir página"));
  assert.deepStrictEqual(seco.aberturas, []);
  assert.deepStrictEqual(seco.cliente.escritas, []);
  assert.strictEqual(r.pendencias, 1);
});

test("e-mail: linha \"Envio manual por e-mail\" não vai para a candidatura, mas ganha currículo e mantém a marca", async () => {
  const { marcarCurriculoGerado, lerElegiveisParaCurriculo } = require("../../../pipeline/sheets");
  const url = "https://github.com/org/vagas/issues/5";
  const cliente = planilhaFalsa([LINHA(1, "Dev Júnior", url, "Se candidatar", "Envio manual por e-mail", "Remoto | E-mail: rh@empresa.exemplo")]);
  assert.deepStrictEqual(await lerVagasParaCandidatar(cliente, "ID"), []);
  assert.deepStrictEqual((await lerPendentesDeCurriculo(cliente, "ID")).map((v) => v.titulo), ["Dev Júnior"]);
  await marcarCurriculoGerado(cliente, "ID", url);
  assert.deepStrictEqual(cliente.escritas, [{ faixa: "K5:K5", valores: [["Envio manual por e-mail - CV gerado"]] }]);
  const marcada = planilhaFalsa([LINHA(1, "Dev Júnior", url, "Se candidatar", "Envio manual por e-mail - CV gerado")]);
  assert.deepStrictEqual(await lerPendentesDeCurriculo(marcada, "ID"), []);
  assert.strictEqual((await lerElegiveisParaCurriculo(marcada, "ID"))[0].cvMarcado, true);
});

// ---- Gupy: abas de Pendência ----

test("Gupy: login/CAPTCHA/etapa não mapeada mantêm a aba aberta (até 3, ou sempre com --limit 1); só 'vaga encerrada' fecha", async () => {
  const rodarGupy = async (n, limite, respostas) => {
    const cenario = montar({ linhas: Array.from({ length: n }, (_, i) => LINHA(i + 1, `Dev ${i + 1}`, `https://empresa.gupy.io/jobs/${i + 1}`)) });
    cenario.config.apply.headless = false;
    cenario.config.apply.limite = limite;
    let i = 0;
    const d = cenario.deps(async () => respostas[i++]);
    const abrirOriginal = d.abrir;
    let ctx = null;
    d.abrir = async (o) => { ctx = await abrirOriginal(o); return ctx; };
    const fechador = setInterval(() => ctx && ctx.emit("close"), 20);
    const avisos = [];
    try {
      await criarEtapaCandidatura({ ...d, lerTexto: async () => TEXTO_A })({ config: cenario.config, resultado: resultadoVazio(), logs, saida: (t) => avisos.push(t) });
    } finally { clearInterval(fechador); }
    return { cenario, avisos };
  };
  const pend = (motivo) => ({ resultado: "pendencia", motivos: [{ motivo }], preenchidos: 0, recibo: null, protocolo: null });

  const uma = await rodarGupy(1, 1, [pend("login necessário: a Gupy pediu login depois de Candidatar-se")]);
  assert.deepStrictEqual(uma.cenario.paginas.map((p) => p.fechada), [false]);
  assert.ok(uma.avisos.some((a) => /Pendência em "Dev 1" \[Gupy\]: login necessário/.test(a))); // motivo real no terminal
  assert.match(uma.cenario.cliente.escritas.find((e) => e.faixa === "K5:L5").valores[0][0], /^Pendência: login necessário/); // e na planilha

  const varias = await rodarGupy(5, 5, [
    pend("captcha ou verificação em duas etapas"), pend("etapa da candidatura não mapeada: nenhum campo reconhecido na tela"),
    pend("vaga encerrada"), pend("login necessário"), pend("login necessário")
  ]);
  // 1ª e 2ª ficam; a encerrada fecha e não conta; 4ª fica (3ª aba aberta); 5ª passa de 3 abas e fecha.
  assert.deepStrictEqual(varias.cenario.paginas.map((p) => p.fechada), [false, false, true, false, true]);
});

test("Gupy: APPLY_CPF chega ao motor como opção cpf; o CPF não aparece no log nem na planilha", async () => {
  const cenario = montar({ dryRun: true, linhas: [LINHA(1, "Dev Júnior", "https://empresa.gupy.io/jobs/1")] });
  cenario.config.apply.cpf = montarConfig({ APPLY_CPF: "111.444.777-35" }).apply.cpf;
  let recebido = null;
  await rodar(cenario, async (_p, opcoes) => { recebido = opcoes; return { resultado: "pendencia", motivos: [{ motivo: "CPF pedido na tela de continuação e sem valor configurado" }], preenchidos: 0, recibo: null, protocolo: null }; });
  assert.strictEqual(recebido.cpf, "111.444.777-35");
  assert.strictEqual(recebido.portal, "gupy");
  assert.ok(!JSON.stringify(cenario.cliente.escritas).includes("111.444"));
});

test("Gupy já inscrita: marca 'Candidatura enviada' com status próprio, não conta como enviada, não vira Pendência; --dry-run não escreve", async () => {
  const resposta = { resultado: "ja_inscrita", motivos: [], preenchidos: 0, recibo: null, protocolo: null };
  const cenario = montar({ linhas: [LINHA(1, "Dev Júnior", "https://empresa.gupy.io/jobs/1")] });
  const r = await rodar(cenario, async () => resposta);
  assert.strictEqual(r.jaInscritas, 1);
  assert.strictEqual(r.enviadas, 0);
  assert.strictEqual(r.pendencias, 0);
  assert.deepStrictEqual(cenario.cliente.escritas.map((e) => e.faixa), ["I5:I5", "K5:L5"]);
  assert.strictEqual(cenario.cliente.escritas[0].valores[0][0], "Candidatura enviada");
  assert.strictEqual(cenario.cliente.escritas[1].valores[0][0], "Já inscrita (confirmado na Gupy)");
  assert.deepStrictEqual(logs.ler(cenario.config.pastas.logs, "pendencias"), []);
  assert.match(formatarResumo(r, cenario.config), /1 já inscrita\(s\)/);

  const seco = montar({ dryRun: true, linhas: [LINHA(1, "Dev Júnior", "https://empresa.gupy.io/jobs/1")] });
  await rodar(seco, async () => resposta);
  assert.deepStrictEqual(seco.cliente.escritas, []);
});

test("--limit 1: linha já enviada/inscrita no topo (por I, por K ou URL repetida) nunca é aberta e a próxima vaga válida é a escolhida", async () => {
  const U = (n) => `https://empresa.gupy.io/jobs/${n}`;
  const linhas = [
    LINHA(1, "Já enviada", U(1), "Candidatura enviada"),
    LINHA(2, "Inscrita na K", U(2), "Se candidatar", "Já inscrita (confirmado na Gupy)"),
    LINHA(3, "Aplicada", U(3), "Se candidatar", "aplicada"),
    LINHA(4, "Repetida (enviada)", U(5), "Candidatura enviada"),
    LINHA(5, "Repetida (ainda Se candidatar)", U(5)),
    LINHA(6, "Dev Válida", U(6))
  ];
  const cenario = montar({ dryRun: true, linhas });
  cenario.config.apply.limite = 1;
  const visitadas = [];
  const r = await rodar(cenario, async (pagina) => { visitadas.push(pagina.visitadas[0]); return { resultado: "simulada", motivos: [], preenchidos: 1, recibo: null, protocolo: null }; });
  assert.deepStrictEqual(visitadas, [U(6)]);
  assert.strictEqual(r.simuladas, 1);
  assert.deepStrictEqual((await lerVagasParaCandidatar(cenario.cliente, "ID")).map((v) => v.titulo), ["Dev Válida"]);
});

test("Sólides: o motor recebe generico=true (clica em Candidatar-se) e a aba fica aberta numa Pendência, em vez de fechar na hora", async () => {
  const cenario = montar({ linhas: [LINHA(1, "Dev Trainee", "https://vagas.solides.com.br/vaga/1")] });
  cenario.config.apply.headless = false;
  cenario.config.apply.limite = 1;
  let recebido = null;
  const d = cenario.deps(async (_p, opcoes) => { recebido = opcoes; return { resultado: "pendencia", motivos: [{ motivo: "login necessário" }], preenchidos: 0, recibo: null, protocolo: null }; });
  const abrirOriginal = d.abrir;
  let ctx = null;
  d.abrir = async (o) => { ctx = await abrirOriginal(o); return ctx; };
  const fechador = setInterval(() => ctx && ctx.emit("close"), 20);
  try { await criarEtapaCandidatura({ ...d, lerTexto: async () => TEXTO_A })({ config: cenario.config, resultado: resultadoVazio(), logs, saida: () => {} }); } finally { clearInterval(fechador); }
  assert.strictEqual(recebido.generico, true);
  assert.strictEqual(cenario.paginas.filter((p) => !p.fechada).length, 1); // a aba da Sólides ficou aberta
});

test("vaga encerrada (qualquer site): descartada na planilha e no log, aba fechada, não gasta o --limit e a próxima vaga é aberta", async () => {
  const U = (n) => `https://vagas.solides.com.br/vaga/${n}`;
  const cenario = montar({ linhas: [LINHA(1, "Dev Encerrada", U(1)), LINHA(2, "Dev Aberta", U(2))] });
  cenario.config.apply.headless = false;
  cenario.config.apply.limite = 1;
  const visitadas = [];
  const respostas = [{ resultado: "pendencia", motivos: [{ motivo: "vaga encerrada" }], preenchidos: 0, recibo: null, protocolo: null }, { resultado: "simulada", motivos: [], preenchidos: 1, recibo: null, protocolo: null }];
  const d = cenario.deps(async (p) => { visitadas.push(p.visitadas[0]); return respostas[visitadas.length - 1]; });
  const r = resultadoVazio();
  await criarEtapaCandidatura({ ...d, lerTexto: async () => TEXTO_A })({ config: cenario.config, resultado: r, logs, saida: () => {} });
  assert.deepStrictEqual(visitadas, [U(1), U(2)]);
  assert.strictEqual(r.pendencias, 0);
  assert.ok(cenario.cliente.escritas.some((e) => e.faixa === "K5:L5" && e.valores[0][0] === "Descartada (vaga encerrada)"));
  const marcada = montar({ linhas: [LINHA(1, "Dev Encerrada", U(1), "Se candidatar", "Descartada (vaga encerrada)"), LINHA(2, "Dev Aberta", U(2))] });
  assert.deepStrictEqual((await lerVagasParaCandidatar(marcada.cliente, "ID")).map((v) => v.titulo), ["Dev Aberta"]); // marcada, nunca volta à fila
});

test("ordem da fila: nunca tentada > já preenchida (envio desligado) > outras pendências > CAPTCHA/login; LinkedIn depois de todos os outros sites", () => {
  const v = (id, motivo, host = "www.infojobs.com.br") => ({ id, motivo, url: `https://${host}/vaga/${id}` });
  const fila = [
    v("captcha", "Pendência: captcha ou verificação em duas etapas", "br.linkedin.com"),
    v("preenchida-linkedin", "Pendência: envio desligado (AUTO_SUBMIT=false)", "br.linkedin.com"),
    v("outra", "Pendência: aceite de termos"),
    v("preenchida-infojobs", "Pendência: envio desligado (AUTO_SUBMIT=false)"),
    v("nova-linkedin", "", "br.linkedin.com"),
    v("nova", "")
  ];
  assert.deepStrictEqual(ordenarPorChance(fila).map((x) => x.id), ["nova", "preenchida-infojobs", "outra", "nova-linkedin", "preenchida-linkedin", "captcha"]);
});

test("--por-site: abre uma vaga de cada site; já inscrita não segura o site e a próxima do mesmo site entra", async () => {
  const linhas = [
    LINHA(1, "Dev Gupy A", "https://x.gupy.io/jobs/1"), LINHA(2, "Dev Gupy B", "https://x.gupy.io/jobs/2"),
    LINHA(3, "Dev Info A", "https://www.infojobs.com.br/vaga-a__1.aspx"), LINHA(4, "Dev Info B", "https://www.infojobs.com.br/vaga-b__2.aspx"),
    LINHA(5, "Dev Sol A", "https://vagas.solides.com.br/vaga/5"), LINHA(6, "Dev Sol B", "https://vagas.solides.com.br/vaga/6")
  ];
  const cenario = montar({ dryRun: true, linhas });
  cenario.config.apply.porSite = true;
  const visitadas = [];
  await rodar(cenario, async (pagina) => {
    visitadas.push(pagina.visitadas[0]);
    return pagina.visitadas[0].endsWith("/jobs/1")
      ? { resultado: "ja_inscrita", motivos: [], preenchidos: 0, recibo: null, protocolo: null }
      : { resultado: "simulada", motivos: [], preenchidos: 1, recibo: null, protocolo: null };
  });
  assert.deepStrictEqual(visitadas, ["https://x.gupy.io/jobs/1", "https://x.gupy.io/jobs/2", "https://www.infojobs.com.br/vaga-a__1.aspx", "https://vagas.solides.com.br/vaga/5"]);
});

test("página que não abre: tenta de novo uma vez, vira 'página não abriu' e a aba em branco (about:blank) não fica aberta", async () => {
  const cenario = montar({ linhas: [LINHA(1, "Dev Gupy", "https://x.gupy.io/jobs/1")] });
  cenario.config.apply.headless = false;
  cenario.config.apply.limite = 1;
  let gotos = 0;
  const pagina = { fechada: false, url: () => "about:blank", async goto() { gotos += 1; throw new Error("net::ERR_CONNECTION_RESET"); }, async waitForLoadState() {}, async close() { this.fechada = true; } };
  const contexto = new EventEmitter();
  contexto.pages = () => (pagina.fechada ? [] : [pagina]);
  contexto.newPage = async () => pagina;
  contexto.close = async () => { contexto.emit("close"); };
  const d = cenario.deps(async () => { throw new Error("não devia chegar aqui"); });
  d.abrir = async () => contexto;
  const r = resultadoVazio();
  await criarEtapaCandidatura({ ...d, lerTexto: async () => TEXTO_A })({ config: cenario.config, resultado: r, logs, saida: () => {} });
  assert.strictEqual(gotos, 2);
  assert.strictEqual(r.candidaturas[0].motivos[0], "página não abriu");
  assert.strictEqual(pagina.fechada, true); // não sobra aba em branco esperando revisão
});

test("mesma vaga com outro link (Gupy e LinkedIn): se uma já foi candidatada, a outra não volta para a fila", async () => {
  const cenario = montar({ linhas: [LINHA(1, "Estágio em Infraestrutura de TI", "https://x.gupy.io/job/1", "Candidatura enviada"), LINHA(2, "Estágio em Infraestrutura de TI", "https://br.linkedin.com/jobs/view/abc"), LINHA(3, "Dev Outra", "https://x.gupy.io/job/3")] });
  assert.deepStrictEqual((await lerVagasParaCandidatar(cenario.cliente, "ID")).map((v) => v.titulo), ["Dev Outra"]);
});

test("registro local: vaga enviada ou já inscrita fica em candidaturas.jsonl e não é aberta de novo, mesmo com a planilha ainda em 'Se candidatar'", async () => {
  const U = (n) => `https://empresa.gupy.io/jobs/${n}`;
  const linhas = [LINHA(1, "Dev 1", U(1)), LINHA(2, "Dev 2", U(2))];
  const cenario = montar({ linhas });
  cenario.config.apply.limite = 1;
  // 1ª execução: a Gupy diz que a Dev 1 já está inscrita (e a Dev 2 é enviada, pois a cota não foi gasta)
  const respostas = [{ resultado: "ja_inscrita", motivos: [], preenchidos: 0, recibo: null, protocolo: null }, { resultado: "simulada", motivos: [], preenchidos: 1, recibo: null, protocolo: null }];
  let i = 0;
  await rodar(cenario, async () => respostas[i++]);
  assert.deepStrictEqual(logs.ler(cenario.config.pastas.logs, "candidaturas").map((e) => [e.url, e.resultado]), [[U(1), "ja_inscrita"]]);
  // 2ª execução com a planilha "desatualizada" (linhas de novo em Se candidatar): a Dev 1 sai pelo registro local e é corrigida na planilha
  const de_novo = montar({ linhas });
  de_novo.config.pastas.logs = cenario.config.pastas.logs;
  de_novo.config.apply.limite = 1;
  const visitadas = [];
  await rodar(de_novo, async (pagina) => { visitadas.push(pagina.visitadas[0]); return { resultado: "simulada", motivos: [], preenchidos: 1, recibo: null, protocolo: null }; });
  assert.deepStrictEqual(visitadas, [U(2)]);
  assert.ok(de_novo.cliente.escritas.some((e) => e.faixa === "I5:I5" && e.valores[0][0] === "Candidatura enviada")); // linha da Dev 1 corrigida
});

test("atualizarCandidatura marca a linha certa (mesmo com vagas puladas antes) e todas as repetidas da mesma URL", async () => {
  const U = (n) => `https://empresa.gupy.io/jobs/${n}`;
  const cenario = montar({ linhas: [LINHA(1, "A", U(1), "Candidatura enviada"), LINHA(2, "B", U(2)), LINHA(3, "B de novo", U(2))] });
  await atualizarCandidatura(cenario.cliente, "ID", `${U(2)}?utm_source=x`, { enviada: true, status: "Já inscrita (confirmado na Gupy)" });
  assert.deepStrictEqual(cenario.cliente.escritas.map((e) => e.faixa), ["I6:I6", "K6:L6", "I7:I7", "K7:L7"]);
});

test("Gupy já inscrita não gasta o --limit: com --limit 1 a fila segue até uma vaga realmente trabalhada", async () => {
  const linhas = [1, 2, 3].map((n) => LINHA(n, `Dev ${n}`, `https://empresa.gupy.io/jobs/${n}`));
  const cenario = montar({ dryRun: true, linhas });
  cenario.config.apply.limite = 1;
  const visitadas = [];
  const r = await rodar(cenario, async (pagina) => {
    visitadas.push(pagina.visitadas[0]);
    return visitadas.length <= 2
      ? { resultado: "ja_inscrita", motivos: [], preenchidos: 0, recibo: null, protocolo: null }
      : { resultado: "simulada", motivos: [], preenchidos: 1, recibo: null, protocolo: null };
  });
  assert.deepStrictEqual(visitadas, ["https://empresa.gupy.io/jobs/1", "https://empresa.gupy.io/jobs/2", "https://empresa.gupy.io/jobs/3"]);
  assert.strictEqual(r.jaInscritas, 2);
  assert.strictEqual(r.simuladas, 1);
});

test("Gupy: o motor recebe empresa, cargo e a função de pesquisa de salário; o aviso de Pendência aponta o print e a descrição da tela", async () => {
  const cenario = montar({ linhas: [LINHA(1, "Analista de Dados Júnior", "https://empresa.gupy.io/jobs/1")] });
  let recebido = null;
  const avisos = [];
  const d = cenario.deps(async (_p, opcoes) => { recebido = opcoes; return { resultado: "pendencia", motivos: [{ motivo: "x" }], preenchidos: 0, recibo: path.join(cenario.config.pastas.recibos, "01-a.png"), protocolo: null, tela: path.join(cenario.config.pastas.recibos, "01-a.tela.json") }; });
  const pesquisar = async () => null;
  await criarEtapaCandidatura({ ...d, pesquisarSalario: pesquisar, lerTexto: async () => TEXTO_A })({ config: cenario.config, resultado: resultadoVazio(), logs, saida: (t) => avisos.push(t) });
  assert.strictEqual(recebido.empresa, "Acme Exemplo");
  assert.strictEqual(recebido.cargo, "Analista de Dados Júnior");
  assert.strictEqual(recebido.pesquisarSalario, pesquisar);
  assert.ok(avisos.some((a) => /Tela: .*01-a\.png e .*01-a\.tela\.json/.test(a)), avisos.join("\n"));
});
