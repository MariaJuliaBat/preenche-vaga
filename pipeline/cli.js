#!/usr/bin/env node
// CLI do Pipeline de Candidatura. Este é o único lugar do projeto com permissão (controlada
// por AUTO_SUBMIT) para enviar candidaturas. A extensão em content/ e popup/ nunca envia.
//
//   npm run pipeline                    completo: radar → currículo → candidatura
//   npm run pipeline -- --only-radar    só o Radar
//   npm run pipeline -- --only-cv       só o gerador de currículo
//   npm run pipeline -- --only-cv --force   regera o currículo de todas as vagas "Se candidatar", sobrescrevendo
//   npm run pipeline -- --only-apply    só a candidatura (3 vagas por vez)
//   npm run pipeline -- --only-apply --limit 1   só a primeira vaga
//   npm run pipeline -- --dry-run       simula: não envia e não escreve na planilha
//   npm run pipeline -- --login         abre o Brave com uma aba por plataforma (Gupy, InfoJobs, LinkedIn, Sólides) para você entrar
//   npm run pipeline -- --login gupy    só um portal (gupy | indeed | infojobs)
const { parseArgs } = require("node:util");
const { ETAPAS, lerArquivoEnv, montarConfig, validar } = require("./config");
const logs = require("./logs");
const { resultadoVazio, formatarResumo } = require("./resumo");
const { criarEtapaRadar } = require("./radar/etapa");
const { criarEtapaCurriculo } = require("./curriculo/etapa");
const { loginAssistido } = require("./apply/sessao");
const { criarEtapaCandidatura } = require("./apply/etapa");
const { corrigirPlanilhaGithub } = require("./github-planilha");

const AJUDA = `Uso: npm run pipeline -- [opções]

  --only-radar   roda só o Radar de Vagas
  --only-cv      roda só o gerador de currículo (gera de novo o PDF que sumiu de output/cvs/, mesmo marcado na planilha)
  --force        com --only-cv: regera os currículos de todas as vagas "Se candidatar", sobrescrevendo PDFs e a planilha
  --only-apply   roda só o preenchimento/envio
  --limit <n>    com --only-apply: quantas vagas abrir nesta execução, uma por vez (padrão 3)
  --por-site     com --only-apply: uma vaga de cada site (Gupy, InfoJobs, LinkedIn, Sólides, outros), em vez de --limit
  --dry-run      simula tudo: não envia candidatura e não escreve na planilha
  --login [site] abre o navegador visível (sem nome: uma aba para Gupy, InfoJobs, LinkedIn e Sólides; ou só gupy, indeed, infojobs)
                 para você entrar à mão. Espera você apertar ENTER aqui (ou fechar o navegador) e salva o login em .brave-profile/.
                 O --only-apply usa essa mesma pasta. Use sozinho.
  --fix-github-sheet  corrige na aba Vagas as linhas que ainda apontam para uma issue do GitHub: consulta a issue, troca pela URL real
                 de candidatura, marca "Envio manual por e-mail" ou descarta (vaga encerrada / sem link). Idempotente; usa GITHUB_TOKEN se houver.
                 Use sozinho (aceita só --dry-run junto).
  -h, --help     mostra esta ajuda

Sem opções de etapa, roda o pipeline completo. Configuração em .env (veja .env.example).
AUTO_SUBMIT=false é o padrão: o pipeline preenche mas não envia.`;

// Cada etapa entra aqui quando for implementada; até lá, só avisa. Contrato: executar(contexto) → void,
// somando em contexto.resultado.
/** @type {Record<string, (contexto: any) => Promise<void>>} */
const IMPLEMENTADAS = { radar: criarEtapaRadar(), curriculo: criarEtapaCurriculo(), candidatura: criarEtapaCandidatura() };

/**
 * @param {string[]} argv
 * @returns {{ etapas: string[], dryRun: boolean, force: boolean, limite: number | null, porSite: boolean, ajuda: boolean, login: { portal: string | null } | null, corrigirGithub: boolean }}
 */
function lerArgumentos(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      "only-radar": { type: "boolean" },
      "only-cv": { type: "boolean" },
      "only-apply": { type: "boolean" },
      "dry-run": { type: "boolean" },
      force: { type: "boolean" },
      limit: { type: "string" },
      "por-site": { type: "boolean" },
      login: { type: "boolean" },
      "fix-github-sheet": { type: "boolean" },
      help: { type: "boolean", short: "h" }
    },
    strict: true,
    allowPositionals: true
  });

  // --login aceita no máximo um nome de portal (positional) e não combina com mais nada.
  if (!values.login && positionals.length > 0) throw new Error(`Argumento inesperado: ${positionals[0]}`);
  if (positionals.length > 1) throw new Error("--login aceita um portal por vez.");
  if (values.login && (values["only-radar"] || values["only-cv"] || values["only-apply"] || values["dry-run"] || values.force || values.limit !== undefined || values["fix-github-sheet"])) throw new Error("Use --login sozinho.");
  // --fix-github-sheet é um comando à parte; só aceita --dry-run (mostra o que mudaria, sem escrever).
  if (values["fix-github-sheet"] && (values["only-radar"] || values["only-cv"] || values["only-apply"] || values.force || values.limit !== undefined)) throw new Error("Use --fix-github-sheet sozinho (só aceita --dry-run junto).");

  const escolhidas = [];
  if (values["only-radar"]) escolhidas.push("radar");
  if (values["only-cv"]) escolhidas.push("curriculo");
  if (values["only-apply"]) escolhidas.push("candidatura");
  if (escolhidas.length > 1) throw new Error("Use só uma das opções --only-*.");

  if (values.force && !values["only-cv"]) throw new Error("--force só vale junto com --only-cv.");

  let limite = null;
  if (values.limit !== undefined) {
    if (!values["only-apply"]) throw new Error("--limit só vale junto com --only-apply.");
    if (!/^[1-9][0-9]*$/.test(values.limit.trim())) throw new Error(`--limit deve ser um número inteiro maior que zero (recebi "${values.limit}").`);
    limite = Number.parseInt(values.limit.trim(), 10);
  }

  if (values["por-site"] && !values["only-apply"]) throw new Error("--por-site só vale junto com --only-apply.");
  if (values["por-site"] && values.limit !== undefined) throw new Error("Use --por-site ou --limit, não os dois.");

  return {
    force: Boolean(values.force),
    porSite: Boolean(values["por-site"]),
    limite,
    etapas: escolhidas.length === 1 ? escolhidas : [...ETAPAS],
    dryRun: Boolean(values["dry-run"]),
    ajuda: Boolean(values.help),
    login: values.login ? { portal: positionals[0] || null } : null,
    corrigirGithub: Boolean(values["fix-github-sheet"])
  };
}

/**
 * @param {string[]} argv
 * @param {{ env?: Record<string, string | undefined>, saida?: (texto: string) => void, etapas?: Record<string, (contexto: any) => Promise<void>>, login?: typeof loginAssistido, corrigirGithub?: typeof corrigirPlanilhaGithub }} [io] `etapas` substitui as etapas reais (testes)
 * @returns {Promise<number>} código de saída
 */
async function executar(argv, io = {}) {
  const saida = io.saida || console.log;
  try {
    const args = lerArgumentos(argv);
    if (args.ajuda) {
      saida(AJUDA);
      return 0;
    }

    // process.env vence o .env, como é o costume.
    const env = io.env || { ...lerArquivoEnv(), ...process.env };
    if (args.login) {
      // Login Assistido não precisa de planilha nem de Doc: só da pasta da Sessão.
      await (io.login || loginAssistido)({ config: montarConfig(env), portal: args.login.portal, saida });
      return 0;
    }
    const config = montarConfig(env, { dryRun: args.dryRun, force: args.force, ...(args.limite ? { limit: args.limite } : {}), ...(args.porSite ? { porSite: true } : {}) });
    if (args.corrigirGithub) {
      // Só precisa da planilha e da conta de serviço (as mesmas exigências do Radar).
      const faltando = validar(config, env, ["radar"]);
      if (faltando.length > 0) {
        saida(faltando.join("\n"));
        return 1;
      }
      await (io.corrigirGithub || corrigirPlanilhaGithub)({ config, saida });
      return 0;
    }
    const erros = validar(config, env, args.etapas);
    if (erros.length > 0) {
      saida(erros.join("\n"));
      return 1;
    }

    const resultado = resultadoVazio();
    for (const etapa of args.etapas) {
      const rodar = (io.etapas || IMPLEMENTADAS)[etapa];
      if (!rodar) {
        resultado.etapasNaoImplementadas.push(etapa);
        continue;
      }
      await rodar({ config, resultado, logs, saida });
      resultado.etapasRodadas.push(etapa);
    }

    saida(formatarResumo(resultado, config));
    return 0;
  } catch (erro) {
    saida(`Erro: ${erro instanceof Error ? erro.message : String(erro)}`);
    return 1;
  }
}

if (require.main === module) {
  executar(process.argv.slice(2)).then((codigo) => { process.exitCode = codigo; });
}

module.exports = { executar, lerArgumentos };
