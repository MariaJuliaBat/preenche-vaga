// Etapa "candidatura" da CLI (docs/specs/auto-apply.md). Para cada vaga da planilha com "Se candidatar":
// abre a página com a Sessão da Candidata, preenche, anexa o PDF DESTA vaga e só envia se AUTO_SUBMIT=true fora do --dry-run
// e sem nenhuma trava (A22). Pendência guarda a prova em output/receipts/ e o motivo em output/logs/pendencias.jsonl.
// Uma vaga com problema não derruba as outras (A29).
const path = require("node:path");
const { extrairIdGoogle } = require("../config");
const { lerTextoDoc } = require("../google-docs");
const { criarClienteSheets, lerVagasParaCandidatar, atualizarCandidatura, marcarDescartada, normalizarUrl, STATUS_LINK_DO_GITHUB, STATUS_VAGA_ENCERRADA } = require("../sheets");
const { ehUrlDoGithub } = require("../radar/destino");
const { classificar } = require("../radar/classificar");
const { obterPerfil } = require("../perfil");
const { lerComplementares } = require("../perfil/complementares");
const { cvDaVaga } = require("../curriculo/manifesto");
const { slug } = require("../curriculo/etapa");
const { montarDados } = require("./campos");
const { candidatarNaPagina } = require("./motor");
const { PORTAIS, portalDaUrl, launchBraveContext } = require("./sessao");
const { ehTelaDeLogin, aguardarLogin } = require("./login");
const { criarPesquisadorDeSalario } = require("./salario");
const { criarClienteGemini } = require("../agente/gemini");

/** Coluna K de uma vaga em que a Gupy mostra que a candidatura já existia (feita antes, pela própria pessoa). */
const STATUS_JA_INSCRITA = "Já inscrita (confirmado na Gupy)";

/**
 * Ordem da fila por chance de dar certo: 0 nunca tentada; 1 já foi preenchida e só parou no envio desligado; 2 outras Pendências;
 * 3 parou em CAPTCHA ou login (quase sem chance sozinha). O LinkedIn (exige login e bloqueia automação) vem depois de TODOS os outros sites. Estável.
 * @template {{ motivo: string, url: string }} V @param {V[]} vagas @returns {V[]}
 */
function ordenarPorChance(vagas) {
  const grupo = (/** @type {V} */ v) => {
    const k = String(v.motivo || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (!/^pendencia/.test(k)) return 0;
    if (/envio desligado/.test(k)) return 1;
    return /captcha|login/.test(k) ? 3 : 2;
  };
  const peso = (/** @type {V} */ v) => grupo(v) + (/(^|\.)linkedin\.com/i.test(v.url.replace(/^https?:\/\//i, "")) ? 10 : 0);
  return vagas.map((v, i) => ({ v, i })).sort((a, b) => peso(a.v) - peso(b.v) || a.i - b.i).map((x) => x.v);
}

/** Site da vaga, para o --por-site. @param {string} url */
function siteDaVaga(url) {
  let host = "";
  try { host = new URL(url).hostname.toLowerCase(); } catch { return "outro"; }
  if (/(^|\.)gupy\.io$/.test(host)) return "gupy";
  if (/(^|\.)infojobs\.com\.br$/.test(host)) return "infojobs";
  if (/(^|\.)linkedin\.com$/.test(host)) return "linkedin";
  if (/(^|\.)solides\.com\.br$/.test(host)) return "solides";
  return "outro";
}

/** Caminho relativo à pasta de saída, com "/": nada do diretório do usuário vai para a planilha (A26). */
const relativoASaida = (/** @type {any} */ config, /** @type {string} */ arquivo) =>
  path.join(path.basename(config.pastas.saida), path.relative(config.pastas.saida, arquivo)).split(path.sep).join("/");

/** Motivos do filtro da planilha que descartam a vaga antes de abrir o navegador: PcD, presencial fora de Brasília-DF e área fora do foco. */
const MOTIVOS_DO_FILTRO = new Set(["PcD", "local", "área"]);

/** Pendência que NÃO deixa a aba aberta: nada foi preenchido para revisar (CAPTCHA, login, erro, texto suspeito). */
const SEM_REVISAO = /captcha|login|página não abriu|erro ao preencher|texto suspeito|pedido suspeito/;

/**
 * Mesma classificação do Radar (PcD, local, área), sobre o que a planilha guarda: título e observações (modalidade/local).
 * Só descarta o que o filtro recusa com certeza; sem informação, a vaga segue.
 * @param {{ titulo: string, url: string, empresa: string, observacoes: string }} vaga
 * @param {any} config
 * @returns {{ motivo: string, detalhe: string } | null}
 */
function recusadaPeloFiltro(vaga, config) {
  const c = classificar(
    { titulo: vaga.titulo, url: vaga.url, empresa: vaga.empresa, descricao: vaga.observacoes, fonte: "planilha" },
    { hoje: new Date(), vigenciaDias: config.radar?.vigenciaDias ?? 20, incluirPcd: Boolean(config.radar?.incluirPcd) }
  );
  return c.resultado === "descarte" && MOTIVOS_DO_FILTRO.has(String(c.motivo)) ? { motivo: String(c.motivo), detalhe: c.detalhe || "" } : null;
}

/** @param {{ motivo: string, campo?: string }[]} motivos */
const resumoDosMotivos = (motivos) => motivos.map((m) => (m.campo ? `${m.motivo} (${m.campo})` : m.motivo)).join("; ");

/**
 * @param {{
 *   lerTexto?: () => Promise<string>,
 *   clienteSheets?: any,
 *   abrir?: (o: { pasta?: string, visivel: boolean }) => Promise<any>,
 *   candidatar?: typeof candidatarNaPagina,
 *   lerComplementares?: typeof lerComplementares,
 *   aguardarLogin?: typeof aguardarLogin,
 *   pesquisarSalario?: ReturnType<typeof criarPesquisadorDeSalario>
 * }} [deps] injeção para testes
 */
function criarEtapaCandidatura(deps = {}) {
  return async function etapaCandidatura(/** @type {{ config: any, resultado: any, logs: any, saida?: (t: string) => void }} */ { config, resultado, logs, saida }) {
    const lerTexto = deps.lerTexto
      || (() => lerTextoDoc({ docId: extrairIdGoogle(config.googleDocCvBaseUrl), contaDeServico: config.contaDeServico }));
    const { perfil, avisos } = await obterPerfil({ lerTexto, pastaSaida: config.pastas.saida }); // P21: sem Perfil, a Etapa para
    resultado.avisosPerfil.push(...avisos);

    const complementares = (deps.lerComplementares || lerComplementares)(config.dadosComplementares);
    if (!complementares.existe) resultado.avisosPerfil.push("Sem secrets/dados-complementares.json: CPF, nascimento etc. ficam vazios e campos obrigatórios viram Pendência.");
    const dados = montarDados(perfil, complementares.dados);

    const planilhaId = extrairIdGoogle(config.googleSheetUrl);
    const cliente = deps.clienteSheets || criarClienteSheets({ contaDeServico: config.contaDeServico });
    const avisar = saida || console.log;
    // Registro local de vagas já enviadas ou já inscritas: vale mesmo que a planilha não tenha sido atualizada (--dry-run, falha de escrita, edição à mão).
    const jaFeitas = new Set(logs.ler(config.pastas.logs, "candidaturas").map((e) => normalizarUrl(String(e.url || ""))).filter(Boolean));
    const lidasNaPlanilha = await lerVagasParaCandidatar(cliente, planilhaId);
    const lidas = lidasNaPlanilha.filter((v) => !jaFeitas.has(normalizarUrl(v.url)));
    for (const v of lidasNaPlanilha.filter((x) => jaFeitas.has(normalizarUrl(x.url)))) {
      avisar(`Pulada (já candidatada, pelo registro local): "${v.titulo}".`);
      if (config.escreverPlanilha) await atualizarCandidatura(cliente, planilhaId, v.url, { enviada: true, status: STATUS_JA_INSCRITA });
    }
    if (lidas.length === 0) {
      resultado.avisosPerfil.push("Nenhuma vaga com \"Se candidatar\" na planilha para a candidatura.");
      return;
    }

    // Filtro ANTES de abrir qualquer página: vaga PcD, presencial fora de Brasília-DF ou de área descartada nem chega ao navegador.
    /** @type {typeof lidas} */ const aceitas = [];
    for (const vaga of lidas) {
      const recusa = recusadaPeloFiltro(vaga, config);
      if (!recusa) { aceitas.push(vaga); continue; }
      avisar(`Descartada (filtro): "${vaga.titulo}" (${recusa.motivo}${recusa.detalhe ? `: ${recusa.detalhe}` : ""}).`);
      if (config.escreverPlanilha) { // --dry-run não escreve na planilha nem no log
        logs.registrar(config.pastas.logs, "descartes", { titulo: vaga.titulo, url: vaga.url, fonte: "planilha (candidatura)", motivo: recusa.motivo, detalhe: recusa.detalhe });
        await marcarDescartada(cliente, planilhaId, vaga.url);
      }
    }

    // Trava do GitHub: link de issue é só o anúncio, nunca o formulário. Não abre aba; vira Pendência explicando que falta o link real.
    // Sai da lista ANTES do --limit, para não gastar a cota das vagas que podem ser abertas.
    /** @type {typeof lidas} */ const paraAbrir = [];
    for (const vaga of aceitas) {
      if (!ehUrlDoGithub(vaga.url)) { paraAbrir.push(vaga); continue; }
      avisar(`Bloqueada (GitHub): "${vaga.titulo}" aponta para github.com, falta extrair o link real de candidatura. Rode npm run pipeline -- --fix-github-sheet.`);
      resultado.pendencias += 1;
      resultado.candidaturas.push({ titulo: vaga.titulo, resultado: "pendencia", motivos: ["link do GitHub: falta extrair o link real"], portal: "GitHub (bloqueado)" });
      // --dry-run não escreve; e quem já está marcada assim não regrava a planilha nem o log a cada execução.
      if (config.escreverPlanilha && vaga.motivo !== STATUS_LINK_DO_GITHUB) {
        logs.registrar(config.pastas.logs, "pendencias", { titulo: vaga.titulo, url: vaga.url, fonte: "GitHub", motivo: "link do GitHub: falta extrair o link real", detalhe: "", motivos: [{ motivo: "link do GitHub: falta extrair o link real" }], recibo: null });
        await atualizarCandidatura(cliente, planilhaId, vaga.url, { enviada: false, status: STATUS_LINK_DO_GITHUB, cv: null, recibo: null });
      }
    }

    // Uma vaga por vez e só --limit por execução (padrão 3). Quem nunca foi tentada passa na frente de quem já parou em Pendência.
    const limite = config.apply?.limite ?? 3;
    const porSite = Boolean(config.apply?.porSite);
    const ordenadas = ordenarPorChance(paraAbrir);
    // A cota (--limit) só é gasta por vaga realmente trabalhada: a que a Gupy mostra como "já inscrita" não conta e a fila segue para a próxima.
    const vagas = ordenadas;
    if (vagas.length === 0) {
      resultado.avisosPerfil.push("Nenhuma vaga \"Se candidatar\" passou no filtro de perfil, local e PcD.");
      return;
    }

    // Pretensão salarial: média pesquisada (Gemini com busca na web) para empresa + cargo; só nome da empresa e título da vaga saem daqui.
    const salario = config.apply?.salario;
    const pesquisarSalario = deps.pesquisarSalario || criarPesquisadorDeSalario({
      config,
      cliente: salario?.pesquisar && salario.gemini?.apiKey ? criarClienteGemini(salario.gemini) : null // sem chave ou desligado: só o cache responde
    });
    const dominiosDosPortais = Object.values(PORTAIS).flatMap((p) => p.dominios);
    const candidatar = deps.candidatar || candidatarNaPagina;
    const visivel = !config.apply.headless;
    const contexto = await (deps.abrir || launchBraveContext)({ pasta: config.pastas.sessaoNavegador, visivel, ...(config.navegador?.executavel ? { executavel: config.navegador.executavel } : {}) });
    let abertasComPendencia = 0;
    let janelaFechada = false; // a Candidata fechou o navegador durante a espera do login: as vagas restantes ficam como estão

    try {
      let trabalhadas = 0; // vagas que gastaram a cota do --limit (já inscrita não gasta)
      const sitesTrabalhados = new Set(); // --por-site: um por site; quem já foi trabalhada segura o site, já inscrita/encerrada não
      for (const [i, vaga] of vagas.entries()) {
        if (porSite && sitesTrabalhados.has(siteDaVaga(vaga.url))) continue;
        if (!porSite && trabalhadas >= limite) {
          avisar(`${vagas.length - i} vaga(s) ficam para a próxima execução (--limit ${limite}).`);
          break;
        }
        const portal = portalDaUrl(vaga.url);
        /** @type {import("./motor").ResultadoDaPagina} */
        let r;
        let pagina = null;
        const cv = cvDaVaga(config, vaga.url);
        try {
          pagina = await contexto.newPage();
          // Uma segunda tentativa antes de desistir: LinkedIn e sites de empresa às vezes demoram ou recusam a primeira conexão.
          const abrirVaga = async () => {
            await pagina.goto(vaga.url, { waitUntil: "domcontentloaded", timeout: 30000 });
            await pagina.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
          };
          await abrirVaga().catch(async (erro) => {
            if (!/timeout|net::|navigation/i.test(String(erro?.message || ""))) throw erro;
            avisar(`  Não abriu "${vaga.titulo}" de primeira; tentando de novo.`);
            await abrirVaga();
          });
          const hostDaVaga = new URL(vaga.url).hostname.toLowerCase();
          if (typeof pagina.url === "function" && ehTelaDeLogin(pagina.url())) {
            if (!visivel) {
              avisar(`Login necessário em "${vaga.titulo}": com a janela escondida (APPLY_HEADLESS=true) não dá para entrar. Rode npm run pipeline -- --login e tente de novo.`);
              throw new Error("login necessário");
            }
            avisar(`Login necessário em "${vaga.titulo}": entre na janela do navegador que está aberta (não feche). Esta vaga fica em pausa e continua sozinha quando você logar.`);
            if (await (deps.aguardarLogin || aguardarLogin)(pagina) === "fechou") {
              janelaFechada = true;
              throw new Error("login necessário: janela fechada");
            }
            await pagina.goto(vaga.url, { waitUntil: "domcontentloaded", timeout: 30000 });
            await pagina.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
          }
          r = await candidatar(pagina, {
            dados, perfil, aguardarPessoaMs: visivel && !config.dryRun ? 10 * 60 * 1000 : 0, // espera a pessoa em tela que só ela decide (nível de habilidade na Sólides)
            cvPath: cv,
            enviar: config.enviarCandidatura,
            dryRun: config.dryRun,
            recibo: { pasta: config.pastas.recibos, base: `${String(i + 1).padStart(2, "0")}-${slug(vaga.titulo)}` },
            dominiosPermitidos: [hostDaVaga, ...dominiosDosPortais],
            portal,
            cpf: config.apply?.cpf || "",
            empresa: vaga.empresa, cargo: vaga.titulo, pesquisarSalario,
            aoAnotar: (linha) => avisar(`  [Gupy] ${linha}`), // trilha das transições: título da tela, botão achado, motivo de saída
            generico: portal !== "gupy" // fora da Gupy (InfoJobs, Indeed, Sólides e sites de empresa): a página da vaga é só o anúncio, então o motor clica em "Candidatar-se/Candidatar-me" antes de procurar campos
          });
        } catch (erro) {
          // O texto do erro só aparece no terminal (primeira linha, cortada): pode citar a página, então nunca vai para o log nem para a planilha.
          if (!(erro instanceof Error && /^login necessário/.test(erro.message))) avisar(`  [erro] "${vaga.titulo}": ${String(erro instanceof Error ? erro.message : erro).split("\n")[0].slice(0, 160)}`);
          // Nunca coloca o texto do erro no log: pode citar o que a página tinha. Só o tipo do problema.
          r = { resultado: "pendencia", motivos: [{ motivo: erro instanceof Error && /^login necessário/.test(erro.message) ? "login necessário" : erro instanceof Error && /timeout|net::|navigation/i.test(erro.message) ? "página não abriu" : "erro ao preencher a página" }], preenchidos: 0, recibo: null, protocolo: null };
        }

        const recibo = r.recibo ? relativoASaida(config, r.recibo) : null;
        const cvRelativo = cv ? relativoASaida(config, cv) : null;
        const motivos = resumoDosMotivos(r.motivos);
        const encerrada = r.resultado === "pendencia" && /^vaga encerrada/.test(r.motivos[0]?.motivo || "");
        if (r.resultado !== "ja_inscrita" && !encerrada) { trabalhadas += 1; sitesTrabalhados.add(siteDaVaga(vaga.url)); } // já inscrita e vaga encerrada não gastam a cota do --limit
        resultado.candidaturas.push({ titulo: vaga.titulo, resultado: r.resultado, motivos: r.motivos.map((m) => m.motivo), portal: portal || "formulário web" });

        if (r.resultado === "enviada") {
          resultado.enviadas += 1;
          if (config.escreverPlanilha) {
            logs.registrar(config.pastas.logs, "candidaturas", { url: vaga.url, titulo: vaga.titulo, resultado: "enviada" });
            await atualizarCandidatura(cliente, planilhaId, vaga.url, { enviada: true, status: "Candidatura enviada - CV adaptado", cv: cvRelativo, recibo });
          }
        } else if (r.resultado === "simulada") {
          resultado.simuladas += 1; // A27: nada de planilha nem de log de Pendência
        } else if (r.resultado === "ja_inscrita") {
          // A Gupy mostra que a candidatura já existe: não conta como enviada por aqui, não preenche nada, e a linha sai da fila.
          resultado.jaInscritas += 1;
          avisar(`Já inscrita: "${vaga.titulo}" já tem candidatura na Gupy. Marquei na planilha e pulei.`);
          if (config.escreverPlanilha) {
            logs.registrar(config.pastas.logs, "candidaturas", { url: vaga.url, titulo: vaga.titulo, resultado: "ja_inscrita" });
            await atualizarCandidatura(cliente, planilhaId, vaga.url, { enviada: true, status: STATUS_JA_INSCRITA, cv: cvRelativo, recibo });
          }
        } else if (encerrada) {
          // A vaga não aceita mais candidaturas: sai da fila (coluna K "Descartada (vaga encerrada)") e a próxima é aberta.
          avisar(`Vaga encerrada: "${vaga.titulo}" não aceita mais candidaturas. ${config.escreverPlanilha ? "Descartei na planilha e " : ""}passo para a próxima.`);
          if (config.escreverPlanilha) {
            logs.registrar(config.pastas.logs, "descartes", { titulo: vaga.titulo, url: vaga.url, fonte: "planilha (candidatura)", motivo: "vaga encerrada", detalhe: "" });
            await atualizarCandidatura(cliente, planilhaId, vaga.url, { enviada: false, status: STATUS_VAGA_ENCERRADA, cv: cvRelativo, recibo });
          }
        } else {
          resultado.pendencias += 1;
          if (config.escreverPlanilha) {
            logs.registrar(config.pastas.logs, "pendencias", {
              titulo: vaga.titulo, url: vaga.url, fonte: portal ? PORTAIS[/** @type {keyof typeof PORTAIS} */ (portal)].nome : "formulário web",
              motivo: r.motivos[0]?.motivo || "pendência", detalhe: r.motivos.map((m) => m.campo).filter(Boolean).join(", "),
              motivos: r.motivos, recibo, ...(r.trilha?.length ? { trilha: r.trilha } : {}), ...(r.tela ? { tela: relativoASaida(config, r.tela) } : {})
            });
            await atualizarCandidatura(cliente, planilhaId, vaga.url, { enviada: false, status: `Pendência: ${motivos}`.slice(0, 300), cv: cvRelativo, recibo });
          }
        }

        // Só fica aberta a aba que foi PREENCHIDA e espera a revisão (aceite, pergunta aberta...). Pulada, com CAPTCHA, login ou erro: fecha já.
        // Gupy: login, CAPTCHA, etapa não mapeada ou erro NÃO fecham a aba na cara da pessoa. Só "vaga encerrada" fecha (a bloqueada pelo
        // filtro nem chega a abrir). Com --limit 1 ou menos de 3 abas pendentes abertas a aba fica; passou disso, fecha para não encher a janela.
        const motivoReal = r.motivos[0]?.motivo || "";
        if (r.resultado === "pendencia" && !encerrada) {
          const onde = [recibo, r.tela ? relativoASaida(config, r.tela) : null].filter(Boolean).join(" e ");
          avisar(`Pendência em "${vaga.titulo}" [${portal ? PORTAIS[/** @type {keyof typeof PORTAIS} */ (portal)].nome : "formulário web"}]: ${motivos || "pendência"}.${onde ? ` Tela: ${onde}.` : ""}`);
        }
        const ehSolides = /(^|\.)solides\.com\.br$/.test(new URL(vaga.url).hostname.toLowerCase());
        // Aba que nem abriu (about:blank) ou que falhou ao carregar nunca fica: não há nada para revisar nela.
        const abaVazia = /^(página não abriu|erro ao preencher)/.test(motivoReal) || String(typeof pagina?.url === "function" ? pagina.url() : "") === "about:blank";
        const aguardaRevisao = r.resultado === "pendencia" && !encerrada && !abaVazia && visivel && !config.dryRun && (portal === "gupy" || ehSolides || /^LinkedIn: candidatura simplificada/.test(motivoReal)
          ? !/^vaga encerrada/.test(motivoReal) && (limite === 1 || abertasComPendencia < 3)
          : r.preenchidos > 0 && !SEM_REVISAO.test(motivoReal));
        if (aguardaRevisao) abertasComPendencia += 1;
        else await pagina?.close().catch(() => {});
        if (janelaFechada) {
          avisar("Navegador fechado durante o login: parei aqui. As vagas que faltam continuam \"Se candidatar\" na planilha.");
          break;
        }
      }

      if (abertasComPendencia > 0 && !janelaFechada) {
        // Avisa ANTES de esperar: o resumo final só sai depois que a janela fechar.
        avisar(`${abertasComPendencia} aba(s) preenchida(s) aguardam sua revisão: termine à mão e FECHE a janela do navegador para encerrar.`);
        await new Promise((resolve) => { contexto.on("close", resolve); if (contexto.pages().length === 0) resolve(undefined); });
      }
    } finally {
      await contexto.close().catch(() => {});
    }
  };
}

module.exports = { criarEtapaCandidatura, relativoASaida, recusadaPeloFiltro, ordenarPorChance, siteDaVaga };
