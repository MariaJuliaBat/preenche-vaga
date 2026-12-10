// --fix-github-sheet: corrige as linhas da aba "Vagas" que ainda apontam para uma Issue do GitHub (link de divulgação,
// não de candidatura). Para cada linha NÃO enviada com github.com/.../issues/N, consulta a issue na API e:
//   issue fechada          → K "Descartada (vaga encerrada)"
//   link externo no corpo  → troca só a coluna C (o CV já gerado e o texto salvo da vaga acompanham a URL nova)
//   só e-mail no corpo     → K "Envio manual por e-mail" e o endereço na coluna L
//   nenhum destino         → K "Descartada (sem link de candidatura)"
// Idempotente: linha já resolvida (URL trocada, "Descartada..." ou "Envio manual...") não é consultada de novo.
// Com --dry-run só mostra o que faria. Nunca envia candidatura e nunca abre navegador.
const { extrairIdGoogle } = require("./config");
const {
  criarClienteSheets, lerLinhasDeVagas, normalizarUrl, escreverCelula, acrescentarObservacao, cvJaMarcado,
  STATUS_ENVIO_EMAIL, SUFIXO_CV_GERADO, STATUS_VAGA_ENCERRADA, STATUS_SEM_LINK, TEXTO_CV_GERADO, STATUS_LINK_DO_GITHUB
} = require("./sheets");
const { extrairDestino, dominiosSemCandidatura, issueDaUrl } = require("./radar/destino");
const { moverCv, cvDaVaga } = require("./curriculo/manifesto");
const { moverVagaSalva } = require("./lote-arquivo");
const logsPadrao = require("./logs");

const STATUS_DUPLICADA = "Descartada (vaga duplicada)";

/** @param {string} texto */
const sem = (texto) => String(texto ?? "").toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

/**
 * @param {{ dono: string, repo: string, numero: number }} issue
 * @param {{ token?: string, fetchImpl?: typeof fetch }} opcoes
 * @returns {Promise<{ state: string, body: string }>}
 */
async function buscarIssue({ dono, repo, numero }, { token, fetchImpl }) {
  const resposta = await (fetchImpl || fetch)(`https://api.github.com/repos/${dono}/${repo}/issues/${numero}`, {
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "pipeline-radar",
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    }
  });
  if (!resposta.ok) {
    const dica = resposta.status === 403 || resposta.status === 429 ? " Limite de requisições? Defina GITHUB_TOKEN no .env." : "";
    throw new Error(`GitHub respondeu ${resposta.status}.${dica}`);
  }
  const dados = await resposta.json();
  return { state: String(dados.state || ""), body: String(dados.body || "") };
}

/**
 * @param {{ config: any, saida?: (t: string) => void, clienteSheets?: any, fetchImpl?: typeof fetch, logs?: typeof logsPadrao }} args
 */
async function corrigirPlanilhaGithub({ config, saida = console.log, clienteSheets, fetchImpl, logs = logsPadrao }) {
  const planilhaId = extrairIdGoogle(config.googleSheetUrl);
  const cliente = clienteSheets || criarClienteSheets({ contaDeServico: config.contaDeServico });
  const gravar = Boolean(config.escreverPlanilha);
  const linhas = await lerLinhasDeVagas(cliente, planilhaId);
  const urlsNaPlanilha = new Set(linhas.map((l) => normalizarUrl(l.url)).filter(Boolean));

  const r = { consultadas: 0, encerradas: 0, urlsTrocadas: 0, porEmail: 0, semLink: 0, duplicadas: 0, falhas: 0 };
  const prefixo = gravar ? "" : "[dry-run] ";

  for (const l of linhas) {
    if (sem(l.situacao) === "candidatura enviada") continue;
    if (/^(descartada|envio manual)/.test(sem(l.motivo))) continue; // já resolvida numa execução anterior
    const issue = issueDaUrl(l.url);
    if (!issue) continue;

    let dados;
    r.consultadas += 1;
    try {
      dados = await buscarIssue(issue, { token: config.radar?.githubToken, fetchImpl });
    } catch (erro) {
      r.falhas += 1;
      saida(`${prefixo}Linha ${l.linha} ("${l.titulo}"): não consegui consultar a issue (${erro instanceof Error ? erro.message : String(erro)}). Deixei como está.`);
      continue;
    }

    if (dados.state !== "open") {
      r.encerradas += 1;
      saida(`${prefixo}Linha ${l.linha} ("${l.titulo}"): issue fechada → ${STATUS_VAGA_ENCERRADA}.`);
      if (gravar) await escreverCelula(cliente, planilhaId, l.linha, "K", STATUS_VAGA_ENCERRADA);
      continue;
    }

    const destino = extrairDestino(dados.body);
    if (!destino) {
      r.semLink += 1;
      saida(`${prefixo}Linha ${l.linha} ("${l.titulo}"): sem link nem e-mail → ${STATUS_SEM_LINK}.`);
      if (gravar) {
        await escreverCelula(cliente, planilhaId, l.linha, "K", STATUS_SEM_LINK);
        // Domínios que sobraram (home da empresa etc.): servem para ampliar a lista de plataformas depois.
        logs.registrar(config.pastas.logs, "descartes", { titulo: l.titulo, url: l.url, fonte: "planilha (--fix-github-sheet)", motivo: "sem link de candidatura", dominios: dominiosSemCandidatura(dados.body) });
      }
      continue;
    }

    if (destino.canal === "email") {
      r.porEmail += 1;
      saida(`${prefixo}Linha ${l.linha} ("${l.titulo}"): só e-mail (${destino.email}) → ${STATUS_ENVIO_EMAIL}.`);
      if (gravar) {
        await escreverCelula(cliente, planilhaId, l.linha, "K", `${STATUS_ENVIO_EMAIL}${cvJaMarcado(l.motivo) ? SUFIXO_CV_GERADO : ""}`);
        await escreverCelula(cliente, planilhaId, l.linha, "L", acrescentarObservacao(l.observacoes, `E-mail: ${destino.email}`));
      }
      continue;
    }

    const nova = normalizarUrl(destino.url);
    if (urlsNaPlanilha.has(nova)) {
      // O mesmo link já está em outra linha: trocar criaria vaga repetida.
      r.duplicadas += 1;
      saida(`${prefixo}Linha ${l.linha} ("${l.titulo}"): o link ${destino.url} já está em outra linha → ${STATUS_DUPLICADA}.`);
      if (gravar) await escreverCelula(cliente, planilhaId, l.linha, "K", STATUS_DUPLICADA);
      continue;
    }
    r.urlsTrocadas += 1;
    urlsNaPlanilha.add(nova);
    saida(`${prefixo}Linha ${l.linha} ("${l.titulo}"): link real → ${destino.url}`);
    if (gravar) {
      await escreverCelula(cliente, planilhaId, l.linha, "C", destino.url);
      // O PDF e o texto da vaga eram achados pela URL da issue: passam a valer para a URL nova.
      moverCv(config, l.url, destino.url);
      moverVagaSalva(config, l.url, destino.url);
      // A coluna C já é o link real: a Pendência "link do GitHub" ficaria mentindo. Só esse texto exato é limpo.
      // Com o PDF da vaga já gerado, a marca volta a ser "CV gerado" (K vazia faria o --only-cv gerar de novo).
      if (l.motivo === STATUS_LINK_DO_GITHUB) await escreverCelula(cliente, planilhaId, l.linha, "K", cvDaVaga(config, destino.url) ? TEXTO_CV_GERADO : "");
    }
  }

  saida(`${prefixo}--fix-github-sheet: ${r.consultadas} issue(s) consultada(s): ${r.urlsTrocadas} com link trocado, ${r.porEmail} por e-mail, ${r.encerradas} encerrada(s), ${r.semLink} sem destino, ${r.duplicadas} duplicada(s), ${r.falhas} falha(s).`);
  return r;
}

module.exports = { corrigirPlanilhaGithub, buscarIssue };
