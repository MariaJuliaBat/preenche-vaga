// Etapa 2 do Auto-Apply: Sessão persistente e Login Assistido (A1 a A6). Navegador falso: nada abre de verdade.
const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const { loginAssistido, portalDaUrl, abrirContextoPersistente, acharBrave, PORTAIS, ABAS_DE_LOGIN } = require("../../../pipeline/apply/sessao");

const CONFIG = { pastas: { sessaoNavegador: "C:/fake/output/sessao-navegador" } };

function navegadorFalso({ fechaSozinho = true } = {}) {
  const contexto = new EventEmitter();
  const visitadas = [];
  const paginas = [];
  const nova = () => { const pagina = { goto: async (url) => { visitadas.push(url); } }; paginas.push(pagina); return pagina; };
  contexto.pages = () => paginas;
  contexto.newPage = async () => nova();
  contexto.fechou = false;
  contexto.close = async () => { contexto.fechou = true; contexto.emit("close"); };
  nova();
  const aberturas = [];
  const abrir = async (opcoes) => { aberturas.push(opcoes); if (fechaSozinho) setImmediate(() => contexto.emit("close")); return contexto; };
  return { abrir, aberturas, visitadas, contexto };
}

test("A1/A3: --login abre VISÍVEL na pasta da Sessão e vai para a página de login do Portal", async () => {
  const f = navegadorFalso();
  const saidas = [];
  await loginAssistido({ config: CONFIG, portal: "gupy", saida: (t) => saidas.push(t), abrir: f.abrir, entrada: new PassThrough() });
  assert.deepStrictEqual(f.aberturas, [{ pasta: CONFIG.pastas.sessaoNavegador, visivel: true }]);
  assert.deepStrictEqual(f.visitadas, [PORTAIS.gupy.login]);
  assert.match(saidas.join("\n"), /pressione ENTER aqui no terminal \(ou feche o navegador\)/);
  assert.match(saidas.join("\n"), /Sessão salva/);
});

test("--login sem portal abre uma aba por plataforma: Gupy, InfoJobs, LinkedIn e Sólides", async () => {
  const f = navegadorFalso();
  await loginAssistido({ config: CONFIG, saida: () => {}, abrir: f.abrir, entrada: new PassThrough() });
  assert.strictEqual(f.aberturas.length, 1);
  assert.deepStrictEqual(f.visitadas, ["https://portal.gupy.io/", "https://www.infojobs.com.br/", "https://www.linkedin.com/login", "https://vagas.solides.com.br/"]);
  assert.deepStrictEqual(ABAS_DE_LOGIN.map((a) => a.url), f.visitadas);
});

test("--login não fecha sozinho: espera o ENTER, e só então fecha o navegador (cookies no disco)", async () => {
  const f = navegadorFalso({ fechaSozinho: false });
  const entrada = new PassThrough();
  const saidas = [];
  let terminou = false;
  const rodando = loginAssistido({ config: CONFIG, saida: (t) => saidas.push(t), abrir: f.abrir, entrada }).then(() => { terminou = true; });
  await new Promise((r) => setTimeout(r, 80)); // sem tempo limite curto: segue esperando
  assert.strictEqual(terminou, false);
  assert.strictEqual(f.contexto.fechou, false);
  assert.ok(saidas.includes("Faça login nas abas abertas e pressione ENTER aqui no terminal (ou feche o navegador) para salvar a sessão..."));
  entrada.write("\n");
  await rodando;
  assert.strictEqual(f.contexto.fechou, true);
  assert.match(saidas.join("\n"), /Sessão salva/);
});

test("--login: fim da entrada (stdin fechado, como no Dashboard) não encerra; fechar a janela encerra", async () => {
  const f = navegadorFalso({ fechaSozinho: false });
  const entrada = new PassThrough();
  let terminou = false;
  const rodando = loginAssistido({ config: CONFIG, saida: () => {}, abrir: f.abrir, entrada }).then(() => { terminou = true; });
  entrada.end();
  await new Promise((r) => setTimeout(r, 80));
  assert.strictEqual(terminou, false);
  f.contexto.emit("close"); // a pessoa fechou o Brave
  await rodando;
  assert.strictEqual(terminou, true);
  assert.strictEqual(f.contexto.fechou, true); // close() explícito mesmo com a janela já fechada: garante os cookies no disco
});

test("portal desconhecido (inclusive LinkedIn, fora da automação) é recusado antes de abrir o navegador", async () => {
  const f = navegadorFalso();
  for (const portal of ["linkedin", "programathor", "qualquer"]) {
    await assert.rejects(() => loginAssistido({ config: CONFIG, portal, saida: () => {}, abrir: f.abrir, entrada: new PassThrough() }), /Portal desconhecido/);
  }
  assert.strictEqual(f.aberturas.length, 0);
});

test("A2: só Gupy, Indeed e InfoJobs têm login assistido (Trampos saiu, LinkedIn nunca entrou); nenhum Portal guarda credencial", () => {
  assert.deepStrictEqual(Object.keys(PORTAIS).sort(), ["gupy", "indeed", "infojobs"]);
  for (const p of Object.values(PORTAIS)) assert.deepStrictEqual(Object.keys(p).sort(), ["dominios", "login", "nome"]);
});

test("portalDaUrl: Gupy, Indeed e InfoJobs pelo domínio; o resto é formulário web padrão; domínio parecido não engana", () => {
  assert.strictEqual(portalDaUrl("https://empresa.gupy.io/jobs/123"), "gupy");
  assert.strictEqual(portalDaUrl("https://br.indeed.com/viewjob?jk=abc"), "indeed");
  assert.strictEqual(portalDaUrl("https://www.infojobs.com.br/vaga-de-x__123.aspx"), "infojobs");
  assert.strictEqual(portalDaUrl("https://trampos.co/oportunidades/1"), null); // Trampos saiu da lista
  assert.strictEqual(portalDaUrl("https://forms.exemplo.com/vaga"), null);
  assert.strictEqual(portalDaUrl("https://gupy.io.malicioso.com/x"), null);
  assert.strictEqual(portalDaUrl("não é url"), null);
});

test("o login de cada Portal fica no domínio do próprio Portal", () => {
  for (const [chave, p] of Object.entries(PORTAIS)) assert.strictEqual(portalDaUrl(p.login), chave);
  assert.strictEqual(PORTAIS.infojobs.login, "https://login.infojobs.com.br/Candidate");
});

test("login da Gupy abre portal.gupy.io", () => {
  assert.strictEqual(PORTAIS.gupy.login, "https://portal.gupy.io");
});

test("navegador real: tenta Edge, cai para Chrome, sem --no-sandbox e sem --enable-automation", async () => {
  const chamadas = [];
  const chromium = { launchPersistentContext: async (pasta, o) => {
    chamadas.push(o);
    if (o.channel === "msedge") throw new Error("Executable doesn't exist");
    return "ctx";
  } };
  const pasta = require("node:os").tmpdir() + "/sessao-teste-nav";
  const ctx = await abrirContextoPersistente({ pasta, visivel: true, env: {}, chromium, existe: () => false });
  assert.strictEqual(ctx, "ctx");
  assert.deepStrictEqual(chamadas.map((c) => c.channel), ["msedge", "chrome"]);
  for (const c of chamadas) {
    assert.deepStrictEqual(c.ignoreDefaultArgs, ["--enable-automation"]);
    assert.ok(c.args.includes("--disable-blink-features=AutomationControlled"));
    assert.ok(!(c.args || []).includes("--no-sandbox"));
  }
});

const OUTRO_BRAVE = String.raw`D:\Brave\brave.exe`;
const CAMINHO_RUIM = String.raw`D:\X\brave.exe`;
const BRAVE_PF = String.raw`C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe`;
const BRAVE_LOCAL = String.raw`C:\Users\ana\AppData\Local\BraveSoftware\Brave-Browser\Application\brave.exe`;
const ENV_WIN = { ProgramFiles: String.raw`C:\Program Files`, LOCALAPPDATA: String.raw`C:\Users\ana\AppData\Local` };

test("acharBrave: Program Files, depois %LOCALAPPDATA%; fora do Windows ou sem Brave não acha", () => {
  assert.strictEqual(acharBrave(ENV_WIN, (c) => c === BRAVE_PF, "win32"), BRAVE_PF);
  assert.strictEqual(acharBrave(ENV_WIN, (c) => c === BRAVE_LOCAL, "win32"), BRAVE_LOCAL);
  assert.strictEqual(acharBrave(ENV_WIN, () => true, "win32"), BRAVE_PF); // os dois existem: vale o primeiro
  assert.strictEqual(acharBrave(ENV_WIN, () => false, "win32"), null);
  assert.strictEqual(acharBrave(ENV_WIN, () => true, "linux"), null);
});

/** Chromium falso: guarda as opções de cada tentativa; `falham` lista o que "não está instalado". */
function chromiumFalso(falham = []) {
  const tentativas = [];
  return {
    tentativas,
    launchPersistentContext: async (_pasta, o) => {
      tentativas.push(o);
      const id = o.executablePath || o.channel;
      if (falham.includes(id)) throw new Error("Executable doesn't exist");
      return "ctx";
    }
  };
}
const pastaTeste = () => require("node:os").tmpdir() + "/sessao-teste-brave";

test("navegador: executavel do .env tem prioridade e é a única tentativa", async () => {
  const chromium = chromiumFalso();
  await abrirContextoPersistente({ pasta: pastaTeste(), visivel: true, executavel: OUTRO_BRAVE, env: ENV_WIN, chromium, existe: () => true, plataforma: "win32" });
  assert.deepStrictEqual(chromium.tentativas.map((t) => t.executablePath), [OUTRO_BRAVE]);
  assert.strictEqual(chromium.tentativas[0].channel, undefined);
});

test("navegador: BROWSER_EXECUTABLE_PATH em process.env também vale; caminho inexistente dá erro claro, sem cair para outro", async () => {
  const chromium = chromiumFalso([CAMINHO_RUIM]);
  await assert.rejects(
    () => abrirContextoPersistente({ pasta: pastaTeste(), visivel: true, env: { BROWSER_EXECUTABLE_PATH: CAMINHO_RUIM }, chromium }),
    /BROWSER_EXECUTABLE_PATH/
  );
  assert.strictEqual(chromium.tentativas.length, 1);
});

test("navegador: sem caminho no .env, usa o Brave instalado antes de Edge e Chrome; se o Brave falha, cai para Edge", async () => {
  const chromium = chromiumFalso([BRAVE_PF]);
  const ctx = await abrirContextoPersistente({ pasta: pastaTeste(), visivel: true, env: ENV_WIN, chromium, existe: (c) => c === BRAVE_PF, plataforma: "win32" });
  assert.strictEqual(ctx, "ctx");
  assert.deepStrictEqual(chromium.tentativas.map((t) => t.executablePath || t.channel), [BRAVE_PF, "msedge"]);
});

test("navegador: sem Brave instalado, tenta Edge e depois Chrome; opções sem --no-sandbox e sem --enable-automation", async () => {
  const chromium = chromiumFalso(["msedge"]);
  await abrirContextoPersistente({ pasta: pastaTeste(), visivel: true, env: ENV_WIN, chromium, existe: () => false, plataforma: "win32" });
  assert.deepStrictEqual(chromium.tentativas.map((t) => t.executablePath || t.channel), ["msedge", "chrome"]);
  for (const t of chromium.tentativas) {
    assert.deepStrictEqual(t.ignoreDefaultArgs, ["--enable-automation"]);
    assert.ok(!(t.args || []).includes("--no-sandbox"));
  }
});

test("loginAssistido repassa o executavel do config à abertura", async () => {
  const f = navegadorFalso();
  await loginAssistido({ config: { ...CONFIG, navegador: { executavel: OUTRO_BRAVE } }, saida: () => {}, abrir: f.abrir, entrada: new PassThrough() });
  assert.deepStrictEqual(f.aberturas, [{ pasta: CONFIG.pastas.sessaoNavegador, visivel: true, executavel: OUTRO_BRAVE }]);
});

test("A sessão usa UMA pasta fixa .brave-profile na raiz do projeto (não do terminal), nunca temporária, com ou sem BROWSER_USER_DATA_DIR no .env", () => {
  const path = require("node:path");
  const os = require("node:os");
  const { montarConfig, SESSAO_NAVEGADOR } = require("../../../pipeline/config");
  const esperado = path.resolve(__dirname, "..", "..", "..", ".brave-profile");
  assert.strictEqual(SESSAO_NAVEGADOR, esperado);
  const antes = process.cwd();
  process.chdir(os.tmpdir()); // terminal aberto em outra pasta: a Sessão é a mesma
  try {
    assert.strictEqual(montarConfig({}).pastas.sessaoNavegador, esperado);
    assert.strictEqual(montarConfig({ BROWSER_USER_DATA_DIR: "C:/tmp/outra", OUTPUT_DIR: "C:/tmp/saida" }).pastas.sessaoNavegador, esperado);
  } finally { process.chdir(antes); }
});

test("launchBraveContext é a única porta: --login e --only-apply a usam e, sem pasta, caem na Sessão fixa", async () => {
  const { launchBraveContext } = require("../../../pipeline/apply/sessao");
  const { SESSAO_NAVEGADOR } = require("../../../pipeline/config");
  assert.strictEqual(launchBraveContext, abrirContextoPersistente);
  const usadas = [];
  const chromium = { launchPersistentContext: async (pasta) => { usadas.push(pasta); return {}; } };
  const fs = require("node:fs");
  const mk = fs.mkdirSync; // a pasta real não deve ser criada pelo teste
  fs.mkdirSync = () => {};
  try { await launchBraveContext({ visivel: true, env: {}, chromium, existe: () => false }); } finally { fs.mkdirSync = mk; }
  assert.deepStrictEqual(usadas, [SESSAO_NAVEGADOR]);
});

test("login: cookie de sessão (sem validade, como o da Gupy) ganha validade; quem já tem validade fica como está", async () => {
  const { persistirCookiesDeSessao } = require("../../../pipeline/apply/sessao");
  const gravados = [];
  const contexto = {
    cookies: async () => [
      { name: "sessao", value: "x", domain: "portal.gupy.io", path: "/", expires: -1 },
      { name: "fixo", value: "y", domain: "infojobs.com.br", path: "/", expires: Math.floor(Date.now() / 1000) + 3600 }
    ],
    addCookies: async (c) => { gravados.push(...c); }
  };
  assert.strictEqual(await persistirCookiesDeSessao(contexto, 30), 1);
  assert.deepStrictEqual(gravados.map((c) => c.name), ["sessao"]);
  assert.ok(gravados[0].expires > Date.now() / 1000 + 29 * 86400);
  assert.strictEqual(await persistirCookiesDeSessao({}), 0); // contexto sem a API (ou já fechado): não quebra
  assert.strictEqual(await persistirCookiesDeSessao({ cookies: async () => { throw new Error("fechado"); }, addCookies: async () => {} }), 0);
});

test("login: ao apertar ENTER, torna persistentes os cookies de sessão antes de fechar", async () => {
  const f = navegadorFalso({ fechaSozinho: false });
  const ordem = [];
  f.contexto.cookies = async () => { ordem.push("lê"); return [{ name: "s", value: "x", domain: "portal.gupy.io", path: "/", expires: -1 }]; };
  f.contexto.addCookies = async () => { ordem.push("grava"); };
  const close = f.contexto.close;
  f.contexto.close = async () => { ordem.push("fecha"); await close(); };
  const entrada = new PassThrough();
  const rodando = loginAssistido({ config: CONFIG, saida: () => {}, abrir: f.abrir, entrada });
  await new Promise((r) => setTimeout(r, 30));
  entrada.write("\n");
  await rodando;
  assert.ok(ordem.indexOf("grava") !== -1 && ordem.indexOf("grava") < ordem.lastIndexOf("fecha"), ordem.join(","));
});
