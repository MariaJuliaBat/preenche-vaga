// Sessão persistente (A1 a A6): perfil do navegador em .brave-profile/ (pasta fixa), para o login feito uma vez valer nas
// execuções automáticas. O Pipeline abre a janela; a Candidata faz o login. Senha nunca passa por aqui (A2).
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");
const { SESSAO_NAVEGADOR } = require("../config");

/** Portais com login assistido e domínio permitido na candidatura. LinkedIn fica de fora (risco para a conta). O Trampos saiu da lista padrão. */
const PORTAIS = Object.freeze({
  gupy: { nome: "Gupy", dominios: ["gupy.io"], login: "https://portal.gupy.io" },
  indeed: { nome: "Indeed", dominios: ["indeed.com"], login: "https://secure.indeed.com/auth" },
  infojobs: { nome: "InfoJobs", dominios: ["infojobs.com.br"], login: "https://login.infojobs.com.br/Candidate" }
});

/** Abas abertas por `--login` sem portal: uma por plataforma que o Pipeline usa. LinkedIn só tem login aqui; a candidatura automática não vai a ele. */
const ABAS_DE_LOGIN = Object.freeze([
  { nome: "Gupy", url: "https://portal.gupy.io/" },
  { nome: "InfoJobs", url: "https://www.infojobs.com.br/" },
  { nome: "LinkedIn", url: "https://www.linkedin.com/login" },
  { nome: "Sólides", url: "https://vagas.solides.com.br/" }
]);

const MENSAGEM_DE_LOGIN = "Faça login nas abas abertas e pressione ENTER aqui no terminal (ou feche o navegador) para salvar a sessão...";

/** @param {string} portal */
const portalConhecido = (portal) => Object.hasOwn(PORTAIS, portal);

/**
 * Portal dono do endereço (ou null: formulário web padrão).
 * @param {string} url
 */
function portalDaUrl(url) {
  let host = "";
  try { host = new URL(url).hostname.toLowerCase(); } catch { return null; }
  const achado = Object.entries(PORTAIS).find(([, p]) => p.dominios.some((d) => host === d || host.endsWith(`.${d}`)));
  return achado ? achado[0] : null;
}

const JA_ABERTO = /ProcessSingleton|already in use|SingletonLock|profile.*(in use|locked)|Target page, context or browser has been closed/i; // o último: o Chrome entrega ao processo que já usa o perfil e sai
const SEM_NAVEGADOR = /Executable doesn't exist|not found|is not installed|distribution/i;

/**
 * Brave nos caminhos padrão do Windows, se estiver instalado.
 * @param {Record<string, string | undefined>} env @param {(caminho: string) => boolean} existe @param {string} plataforma
 */
function acharBrave(env = process.env, existe = fs.existsSync, plataforma = process.platform) {
  if (plataforma !== "win32") return null;
  const candidatos = [
    path.win32.join(env.ProgramFiles || "C:\\Program Files", "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
    env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, "BraveSoftware", "Brave-Browser", "Application", "brave.exe")
  ].filter(Boolean);
  return /** @type {string[]} */ (candidatos).find((c) => existe(c)) || null;
}

/**
 * Abre o navegador REAL do sistema com a Sessão (o Chromium de teste é bloqueado pelo login da Gupy).
 * Ordem: BROWSER_EXECUTABLE_PATH (ou PDF_BROWSER_PATH) → Brave instalado → Edge → Chrome.
 * Sem --no-sandbox e sem --enable-automation.
 * É a ÚNICA porta de entrada do navegador: --login e --only-apply passam por aqui, na mesma pasta absoluta (SESSAO_NAVEGADOR).
 * @param {{ pasta?: string, visivel: boolean, executavel?: string, env?: Record<string, string | undefined>, chromium?: any, existe?: (caminho: string) => boolean, plataforma?: string }} opcoes
 */
async function launchBraveContext({ pasta = SESSAO_NAVEGADOR, visivel, executavel, env = process.env, chromium = require("playwright-core").chromium, existe = fs.existsSync, plataforma = process.platform }) {
  fs.mkdirSync(pasta, { recursive: true });
  const base = { headless: !visivel, viewport: visivel ? null : { width: 1280, height: 900 }, acceptDownloads: false, ignoreDefaultArgs: ["--enable-automation"], args: ["--disable-blink-features=AutomationControlled"] };
  /** @type {Record<string, any>[]} */
  const escolhido = executavel || env.BROWSER_EXECUTABLE_PATH || env.PDF_BROWSER_PATH; // executavel vem do .env (config); process.env é o plano B
  const brave = escolhido ? null : acharBrave(env, existe, plataforma);
  const tentativas = escolhido
    ? [{ executablePath: escolhido }]
    : [...(brave ? [{ executablePath: brave }] : []), { channel: "msedge" }, { channel: "chrome" }];
  /** @type {unknown} */
  let ultimo = null;
  for (const t of tentativas) {
    try {
      return await chromium.launchPersistentContext(pasta, { ...base, ...t });
    } catch (erro) {
      const msg = erro instanceof Error ? erro.message : String(erro);
      if (JA_ABERTO.test(msg)) throw new Error("A Sessão já está aberta em outra janela: feche a janela de login (ou o outro navegador do Pipeline) e tente de novo.");
      if (!SEM_NAVEGADOR.test(msg)) throw erro;
      ultimo = erro;
    }
  }
  throw new Error(`Não achei Brave, Edge nem Chrome (defina BROWSER_EXECUTABLE_PATH no .env com o caminho do executável). ${ultimo instanceof Error ? ultimo.message.split("\n")[0] : ""}`);
}

const abrirContextoPersistente = launchBraveContext; // nome antigo, mesmo código

/**
 * Espera o ENTER do terminal. Fim da entrada (stdin fechado, como no Dashboard) NÃO conta: só uma linha enviada.
 * @param {NodeJS.ReadableStream} entrada
 */
function esperarEnter(entrada) {
  const rl = readline.createInterface({ input: entrada });
  /** @type {() => void} */
  let cancelar = () => {};
  const promessa = new Promise((resolve) => { rl.once("line", () => resolve(undefined)); cancelar = () => rl.close(); });
  return { promessa, cancelar: () => cancelar() };
}

/**
 * Cookie de sessão (sem validade, como o da Gupy) morre quando o navegador fecha, e o login se perde. Regrava esses cookies com
 * validade para o Chromium gravá-los no disco. Só mexe em quem não tem validade; nunca lê nem guarda valor fora do próprio perfil.
 * @param {any} contexto @param {number} [dias]
 * @returns {Promise<number>} quantos cookies foram tornados persistentes
 */
async function persistirCookiesDeSessao(contexto, dias = 30) {
  if (typeof contexto?.cookies !== "function" || typeof contexto?.addCookies !== "function") return 0;
  try {
    const deSessao = (await contexto.cookies()).filter((/** @type {any} */ c) => !c.expires || c.expires < 0);
    if (deSessao.length === 0) return 0;
    const validade = Math.floor(Date.now() / 1000) + dias * 24 * 60 * 60;
    await contexto.addCookies(deSessao.map((/** @type {any} */ c) => ({ ...c, expires: validade })));
    return deSessao.length;
  } catch { return 0; } // janela já fechada ou cookie recusado: o próximo ciclo tenta de novo
}

/**
 * Login Assistido (A1): janela visível na pasta fixa da Sessão. Sem portal, abre uma aba por plataforma (ABAS_DE_LOGIN).
 * Não fecha sozinho e não tem tempo limite: espera o ENTER no terminal ou a janela ser fechada. Com ENTER, fecha o
 * navegador de forma limpa para os cookies irem ao disco antes de encerrar.
 * @param {{ config: any, portal?: string | null, saida?: (t: string) => void, abrir?: (o: { pasta: string, visivel: boolean, executavel?: string }) => Promise<any>, entrada?: NodeJS.ReadableStream }} args
 */
async function loginAssistido({ config, portal = null, saida = console.log, abrir = launchBraveContext, entrada = process.stdin }) {
  if (portal && !portalConhecido(portal)) {
    throw new Error(`Portal desconhecido "${portal}". Use ${Object.keys(PORTAIS).join(" ou ")}, ou --login sem argumento para abrir todas as plataformas.`);
  }
  const alvo = portal ? PORTAIS[/** @type {keyof typeof PORTAIS} */ (portal)] : null;
  const abas = alvo ? [{ nome: alvo.nome, url: alvo.login }] : ABAS_DE_LOGIN;
  const executavel = config.navegador?.executavel;
  const contexto = await abrir({ pasta: config.pastas.sessaoNavegador, visivel: true, ...(executavel ? { executavel } : {}) });
  const fechou = new Promise((resolve) => contexto.on("close", () => resolve("fechou")));
  const primeira = contexto.pages()[0] || await contexto.newPage();
  for (const [i, aba] of abas.entries()) {
    const pagina = i === 0 ? primeira : await contexto.newPage();
    await pagina.goto(aba.url, { waitUntil: "commit", timeout: 30000 }).catch((erro) => { // aba lenta ou fora do ar não impede as outras
      saida(`Não consegui abrir ${aba.nome} (${aba.url}): ${erro instanceof Error ? erro.message.split("\n")[0] : String(erro)}. Digite o endereço na aba.`);
    });
  }
  await primeira.bringToFront?.(); // a última aba aberta ficaria na frente: volta para a primeira (Gupy)
  saida(`Janela aberta em: ${abas.map((a) => a.nome).join(", ")}. Sessão em ${config.pastas.sessaoNavegador}`);
  saida(MENSAGEM_DE_LOGIN);
  const enter = esperarEnter(entrada);
  // Enquanto a janela está aberta, torna persistentes os cookies de sessão (Gupy): se a pessoa só fechar a janela, o login já está salvo.
  const guardiao = setInterval(() => { persistirCookiesDeSessao(contexto); }, 2000);
  await Promise.race([fechou, enter.promessa.then(() => "enter")]);
  clearInterval(guardiao);
  enter.cancelar();
  await persistirCookiesDeSessao(contexto); // ENTER: última passada antes de fechar (janela fechada: não faz nada)
  await contexto.close().catch(() => {}); // ENTER ou janela fechada: close() explícito, é aqui que os cookies vão para o disco
  saida("Sessão salva.");
}

module.exports = { PORTAIS, ABAS_DE_LOGIN, MENSAGEM_DE_LOGIN, portalConhecido, portalDaUrl, acharBrave, persistirCookiesDeSessao, launchBraveContext, abrirContextoPersistente, loginAssistido };
