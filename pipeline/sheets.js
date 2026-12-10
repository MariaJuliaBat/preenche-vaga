// Módulo 1 e 5: leitura, deduplicação e escrita na Planilha de Controle (Google Sheets, aba "Vagas").
// Fala com a API REST do Sheets via fetch, autenticando com a Service Account. O cliente é injetável,
// então os testes usam um cliente falso e nunca tocam na rede.
const { criarObterToken } = require("./google-auth");
const { PLANILHA } = require("./config");

const ESCOPO = "https://www.googleapis.com/auth/spreadsheets";
const BASE = "https://sheets.googleapis.com/v4/spreadsheets";

/** @param {string} texto */
const normalizar = (texto) => String(texto ?? "")
  .toLocaleLowerCase("pt-BR")
  .normalize("NFD")
  .replace(/[̀-ͯ]/g, "")
  .trim();

/**
 * Forma canônica de uma URL de vaga, para comparar duplicatas: sem #fragmento, sem parâmetros utm, gclid e fbclid,
 * host em minúsculas, sem "/" final.
 * @param {string} url
 */
function normalizarUrl(url) {
  const texto = String(url ?? "").trim();
  if (!texto) return "";
  try {
    const u = new URL(texto);
    u.hash = "";
    for (const chave of [...u.searchParams.keys()]) {
      if (/^utm_/i.test(chave) || ["gclid", "fbclid"].includes(chave.toLowerCase())) u.searchParams.delete(chave);
    }
    u.searchParams.sort();
    const caminho = u.pathname.replace(/\/+$/, "");
    return `${u.protocol}//${u.host.toLowerCase()}${caminho}${u.search}`;
  } catch {
    return texto.toLowerCase().replace(/\/+$/, "");
  }
}

/** @param {string} aba */
const intervalo = (aba, de, ate) => `'${aba.replace(/'/g, "''")}'!${de}:${ate}`;

/**
 * Cliente mínimo da API REST do Sheets.
 * @param {{ contaDeServico?: string, obterToken?: () => Promise<string>, fetchImpl?: typeof fetch }} opcoes
 */
function criarClienteSheets(opcoes) {
  const fetchImpl = opcoes.fetchImpl || fetch;
  const obterToken = opcoes.obterToken || criarObterToken(String(opcoes.contaDeServico), ESCOPO);

  /** @param {string} metodo @param {string} caminho @param {unknown} [corpo] */
  const chamar = async (metodo, caminho, corpo) => {
    const resposta = await fetchImpl(`${BASE}/${caminho}`, {
      method: metodo,
      headers: {
        Authorization: `Bearer ${await obterToken()}`,
        ...(corpo ? { "Content-Type": "application/json" } : {})
      },
      body: corpo ? JSON.stringify(corpo) : undefined
    });
    if (!resposta.ok) {
      const dica = resposta.status === 403 || resposta.status === 404
        ? " Confira se a planilha foi compartilhada com o e-mail da Service Account."
        : "";
      throw new Error(`Google Sheets respondeu ${resposta.status}.${dica}`);
    }
    return resposta.json();
  };

  return {
    /** @returns {Promise<string[][]>} */
    async obterValores(planilhaId, faixa) {
      const dados = await chamar("GET", `${planilhaId}/values/${encodeURIComponent(faixa)}?majorDimension=ROWS`);
      return dados.values || [];
    },
    // RAW: o texto entra literal. Com USER_ENTERED, um título de vaga começando com "=" viraria fórmula.
    async escreverValores(planilhaId, faixa, valores) {
      await chamar(
        "PUT",
        `${planilhaId}/values/${encodeURIComponent(faixa)}?valueInputOption=RAW`,
        { range: faixa, majorDimension: "ROWS", values: valores }
      );
    }
  };
}

/** @typedef {ReturnType<typeof criarClienteSheets>} ClienteSheets */

/**
 * Lê a aba "Vagas": URLs existentes (coluna C), último número (coluna A) e as linhas livres.
 * Linha livre = coluna C ("Link da vaga") vazia, mesmo que a coluna A já venha pré-numerada.
 * Recusa trabalhar se o cabeçalho da linha 4 não parecer o esperado, para não escrever na aba errada.
 * @param {ClienteSheets} cliente
 * @param {string} planilhaId
 */
async function lerVagas(cliente, planilhaId) {
  const { aba, linhaCabecalho, primeiraLinhaDeVaga } = PLANILHA;

  const [cabecalho = []] = await cliente.obterValores(planilhaId, intervalo(aba, `A${linhaCabecalho}`, `L${linhaCabecalho}`));
  if (!normalizar(cabecalho[2]).includes("link")) {
    throw new Error(
      `A coluna C da linha ${linhaCabecalho} da aba "${aba}" deveria ser "Link da vaga" (achei "${cabecalho[2] ?? ""}"). `
      + "Confira GOOGLE_SHEET_URL e a estrutura da planilha."
    );
  }

  const linhas = await cliente.obterValores(planilhaId, intervalo(aba, `A${primeiraLinhaDeVaga}`, "L"));
  const urlsExistentes = new Set();
  let ultimoNumero = 0;
  /** @type {{ linha: number, numero: number | null }[]} */
  const livres = [];

  linhas.forEach((linha, i) => {
    const [numero = "", , link = ""] = linha;
    const n = Number.parseInt(String(numero).trim(), 10);
    if (Number.isFinite(n) && n > ultimoNumero) ultimoNumero = n;
    const url = normalizarUrl(link);
    if (url) urlsExistentes.add(url);
    else livres.push({ linha: primeiraLinhaDeVaga + i, numero: Number.isFinite(n) ? n : null });
  });

  return {
    urlsExistentes,
    ultimoNumero,
    livres,
    // Depois das linhas lidas, para quando as livres acabarem.
    linhaAposDados: primeiraLinhaDeVaga + linhas.length,
    proximaLinha: livres.length > 0 ? livres[0].linha : primeiraLinhaDeVaga + linhas.length
  };
}

/**
 * @typedef {object} Vaga
 * @property {string} titulo
 * @property {string} url
 * @property {string} empresa
 * @property {string} site "Gupy", "Trampos.co"...
 * @property {"enviada" | "pendente"} situacao
 * @property {string} [prazo] vazio vira "Assim que possível"
 * @property {string} [motivoPendencia] usado na coluna K quando pendente
 * @property {string} [observacoes]
 */

/**
 * Monta a linha A..L, exatamente no mapeamento combinado.
 * @param {Vaga} vaga
 * @param {number} numero
 */
function montarLinha(vaga, numero) {
  const enviada = vaga.situacao === "enviada";
  return [
    numero,                                                        // A número sequencial
    vaga.titulo,                                                   // B título
    vaga.url,                                                      // C link individual
    vaga.empresa,                                                  // D empresa
    `Busca automática - ${vaga.site}`,                             // E origem
    "",                                                            // F
    "",                                                            // G
    "Sim",                                                         // H
    enviada ? "Candidatura enviada" : "Se candidatar",             // I
    vaga.prazo || "Assim que possível",                            // J
    enviada
      ? "Candidatura enviada - CV adaptado"
      : vaga.motivoPendencia || "Aguardando revisão - CV gerado",  // K
    vaga.observacoes || ""                                         // L
  ];
}

/**
 * Registra vagas na planilha: descarta as que já existem (ou repetidas no lote) e preenche, em ordem, as linhas
 * com a coluna C vazia (a partir da 5). Se a coluna A já veio pré-numerada, mantém o número dela (e não a reescreve,
 * para não quebrar fórmula); senão usa o próximo número depois do maior existente.
 * Com escreverPlanilha=false (--dry-run) não escreve.
 * @param {ClienteSheets} cliente
 * @param {{ planilhaId: string, escreverPlanilha: boolean }} opcoes
 * @param {Vaga[]} vagas
 */
async function registrarVagas(cliente, opcoes, vagas) {
  const { urlsExistentes, ultimoNumero, livres, linhaAposDados, proximaLinha } = await lerVagas(cliente, opcoes.planilhaId);

  const vistas = new Set(urlsExistentes);
  const novas = [];
  const duplicadas = [];
  for (const vaga of vagas) {
    const url = normalizarUrl(vaga.url);
    if (!url || vistas.has(url)) {
      duplicadas.push(vaga);
      continue;
    }
    vistas.add(url);
    novas.push(vaga);
  }

  let proximoNumero = ultimoNumero;
  const destinos = novas.map((vaga, i) => {
    const espaco = livres[i] || { linha: linhaAposDados + (i - livres.length), numero: null };
    const preNumerada = espaco.numero !== null;
    const numero = preNumerada ? /** @type {number} */ (espaco.numero) : ++proximoNumero;
    return { linha: espaco.linha, preNumerada, valores: montarLinha(vaga, numero) };
  });

  const linhas = destinos.map((d) => d.valores);
  const resultado = { escritas: linhas.length, duplicadas, linhaInicial: proximaLinha, linhas, gravado: false };
  if (linhas.length === 0 || !opcoes.escreverPlanilha) return resultado;

  const { aba } = PLANILHA;
  for (const d of destinos) {
    // Pré-numerada: grava só B..L, preservando a coluna A como está na planilha.
    const de = d.preNumerada ? "B" : "A";
    await cliente.escreverValores(
      opcoes.planilhaId,
      intervalo(aba, `${de}${d.linha}`, `L${d.linha}`),
      [d.preNumerada ? d.valores.slice(1) : d.valores]
    );
  }
  return { ...resultado, gravado: true };
}

/** Texto da coluna K depois que o currículo sob medida foi gerado. Sem caminho de arquivo: a planilha pode ser compartilhada. */
const TEXTO_CV_GERADO = "CV gerado - aguardando revisão";

/** Vaga cujo único destino é um e-mail: a CLI nunca abre navegador para ela, a Candidata envia à mão. */
const STATUS_ENVIO_EMAIL = "Envio manual por e-mail";
/** Sufixo da coluna K quando o currículo da vaga de e-mail já foi gerado (a marca de e-mail continua valendo). */
const SUFIXO_CV_GERADO = " - CV gerado";
const STATUS_VAGA_ENCERRADA = "Descartada (vaga encerrada)";
const STATUS_SEM_LINK = "Descartada (sem link de candidatura)";
/** Pendência da Etapa candidatura para linha que ainda aponta para o GitHub (falta o link real). */
const STATUS_LINK_DO_GITHUB = "Pendência: link do GitHub, falta extrair o link real de candidatura (rode --fix-github-sheet)";

/** Coluna K já marcada com o currículo gerado (sozinha ou como sufixo da marca de e-mail). @param {string} motivo */
const cvJaMarcado = (motivo) => /^cv gerado/.test(normalizar(motivo)) || normalizar(motivo).endsWith(normalizar(SUFIXO_CV_GERADO));

/**
 * Todas as linhas de vaga da aba, com o número da linha na planilha.
 * @param {ClienteSheets} cliente
 * @param {string} planilhaId
 */
async function lerLinhasDeVagas(cliente, planilhaId) {
  const { aba, primeiraLinhaDeVaga } = PLANILHA;
  const linhas = await cliente.obterValores(planilhaId, intervalo(aba, `A${primeiraLinhaDeVaga}`, "L"));
  return linhas.map((l, i) => ({
    linha: primeiraLinhaDeVaga + i,
    titulo: String(l[1] ?? ""),
    url: String(l[2] ?? ""),
    empresa: String(l[3] ?? ""),
    situacao: String(l[8] ?? ""),
    motivo: String(l[10] ?? ""),
    observacoes: String(l[11] ?? "")
  }));
}

/**
 * Vagas da planilha que ainda precisam de currículo: coluna I = "Se candidatar", com link, e coluna K que não começa com "CV gerado".
 * @param {ClienteSheets} cliente
 * @param {string} planilhaId
 */
async function lerPendentesDeCurriculo(cliente, planilhaId) {
  const linhas = await lerLinhasDeVagas(cliente, planilhaId);
  // Quem já tem CV ("CV gerado...") ou já parou numa Pendência de candidatura não precisa de currículo de novo.
  return linhas.filter((l) => normalizar(l.situacao) === "se candidatar" && l.url.trim() !== "" && !/^(cv gerado|pendencia|descartada)/.test(normalizar(l.motivo)) && !cvJaMarcado(l.motivo));
}

/**
 * Vagas elegíveis a currículo: "Se candidatar", com link e sem Pendência de candidatura. `cvMarcado` diz se a coluna K já tem "CV gerado".
 * Quem decide se gera de novo (PDF sumiu da pasta, --force) é a Etapa curriculo.
 * @param {ClienteSheets} cliente
 * @param {string} planilhaId
 */
async function lerElegiveisParaCurriculo(cliente, planilhaId) {
  const linhas = await lerLinhasDeVagas(cliente, planilhaId);
  return linhas
    .filter((l) => normalizar(l.situacao) === "se candidatar" && l.url.trim() !== "" && !/^(pendencia|descartada)/.test(normalizar(l.motivo)))
    .map((l) => ({ ...l, cvMarcado: cvJaMarcado(l.motivo) }));
}

/**
 * Escreve "CV gerado - aguardando revisão" na coluna K da linha da vaga (achada pela URL normalizada).
 * @param {ClienteSheets} cliente
 * @param {string} planilhaId
 * @param {string} url
 * @returns {Promise<boolean>} false se a vaga não está na planilha
 */
async function marcarCurriculoGerado(cliente, planilhaId, url) {
  const alvo = (await lerLinhasDeVagas(cliente, planilhaId)).find((l) => normalizarUrl(l.url) === normalizarUrl(url));
  if (!alvo) return false;
  const { aba } = PLANILHA;
  // Vaga de e-mail mantém a marca de envio manual: sobrescrever faria a linha parecer uma candidatura comum.
  const eEmail = /^envio manual/.test(normalizar(alvo.motivo));
  const texto = eEmail ? `${STATUS_ENVIO_EMAIL}${SUFIXO_CV_GERADO}` : TEXTO_CV_GERADO;
  await cliente.escreverValores(planilhaId, intervalo(aba, `K${alvo.linha}`, `K${alvo.linha}`), [[texto]]);
  return true;
}

/** Status (coluna K) de uma vaga que o filtro de perfil/local/PcD da candidatura recusou antes de abrir o navegador. */
const STATUS_DESCARTADA = "Descartada (filtro)";

/**
 * Vagas para a Etapa candidatura: coluna I = "Se candidatar" e com link. Quem já está "Candidatura enviada" não volta (A28),
 * e quem o filtro já descartou (coluna K "Descartada (filtro)") também não.
 * @param {ClienteSheets} cliente
 * @param {string} planilhaId
 */
async function lerVagasParaCandidatar(cliente, planilhaId) {
  const linhas = await lerLinhasDeVagas(cliente, planilhaId);
  // A mesma vaga repetida em outra linha: se uma delas já foi candidatada, nenhuma volta para a fila.
  const feitas = linhas.filter(linhaJaCandidatada);
  const jaFeitas = new Set(feitas.map((l) => normalizarUrl(l.url)).filter(Boolean));
  // Mesma vaga com outro link (Gupy e LinkedIn, por exemplo): mesma empresa e mesmo título.
  const chave = (/** @type {{ empresa: string, titulo: string }} */ l) => (normalizar(l.empresa) && normalizar(l.titulo) ? `${normalizar(l.empresa)}|${normalizar(l.titulo)}` : "");
  const vagasFeitas = new Set(feitas.map(chave).filter(Boolean));
  // "Envio manual por e-mail" também fica de fora: não há formulário para abrir.
  return linhas.filter((l) => normalizar(l.situacao) === "se candidatar" && l.url.trim() !== "" && !/^(descartada|envio manual)/.test(normalizar(l.motivo))
    && !linhaJaCandidatada(l) && !jaFeitas.has(normalizarUrl(l.url)) && !vagasFeitas.has(chave(l)));
}

/** Coluna I ou K dizendo que a candidatura já existe ("Candidatura enviada", "Enviada", "Já inscrita (confirmado na Gupy)", "Aplicada"...). */
const JA_CANDIDATADA = /^(candidatura (ja )?(foi )?(enviada|realizada)|enviada|ja inscrit[oa]|inscrit[oa]|aplicada|candidatad[oa])/;
/** @param {{ situacao: string, motivo: string }} l */
const linhaJaCandidatada = (l) => JA_CANDIDATADA.test(normalizar(l.situacao)) || JA_CANDIDATADA.test(normalizar(l.motivo));

/**
 * Escritas por número de linha (usadas pelo --fix-github-sheet, que já leu as linhas). Todas em RAW.
 * @param {ClienteSheets} cliente @param {string} planilhaId @param {number} linha @param {"C" | "K" | "L"} coluna @param {string} valor
 */
async function escreverCelula(cliente, planilhaId, linha, coluna, valor) {
  await cliente.escreverValores(planilhaId, intervalo(PLANILHA.aba, `${coluna}${linha}`, `${coluna}${linha}`), [[valor]]);
}

/** Coluna L: acrescenta um trecho, sem repetir se já está lá. @param {string} atual @param {string} trecho */
function acrescentarObservacao(atual, trecho) {
  const partes = String(atual ?? "").split(" | ").map((x) => x.trim()).filter(Boolean);
  return (partes.includes(trecho) ? partes : [...partes, trecho]).join(" | ");
}

/**
 * Escreve "Descartada (filtro)" na coluna K da linha da vaga (achada pela URL normalizada). Não mexe em I, J nem L.
 * @param {ClienteSheets} cliente
 * @param {string} planilhaId
 * @param {string} url
 * @returns {Promise<boolean>} false se a vaga não está na planilha
 */
async function marcarDescartada(cliente, planilhaId, url) {
  const alvo = (await lerLinhasDeVagas(cliente, planilhaId)).find((l) => normalizarUrl(l.url) === normalizarUrl(url));
  if (!alvo) return false;
  const { aba } = PLANILHA;
  await cliente.escreverValores(planilhaId, intervalo(aba, `K${alvo.linha}`, `K${alvo.linha}`), [[STATUS_DESCARTADA]]);
  return true;
}

/**
 * Coluna L: mantém o texto que já estava e acrescenta, ao final, " | CV: <arquivo> | Recibo: <arquivo>" (A26).
 * Se já havia um sufixo CV:/Recibo: de uma Tentativa anterior, ele é substituído, não repetido.
 * @param {string} atual
 * @param {{ cv?: string | null, recibo?: string | null }} caminhos caminhos relativos a output/ (nada de diretório do usuário)
 */
function montarObservacoes(atual, { cv, recibo }) {
  const mantidos = String(atual ?? "").split(" | ").map((x) => x.trim()).filter((x) => x && !/^(CV|Recibo):/i.test(x));
  return [...mantidos, ...(cv ? [`CV: ${cv}`] : []), ...(recibo ? [`Recibo: ${recibo}`] : [])].join(" | ");
}

/**
 * Atualiza a linha da vaga depois de uma Tentativa: I (Candidatura enviada | Se candidatar), K (status) e L (observações + caminhos).
 * @param {ClienteSheets} cliente
 * @param {string} planilhaId
 * @param {string} url
 * @param {{ enviada: boolean, status: string, cv?: string | null, recibo?: string | null }} novo
 * @returns {Promise<boolean>} false se a vaga não está na planilha
 */
async function atualizarCandidatura(cliente, planilhaId, url, { enviada, status, cv, recibo }) {
  // Todas as linhas com esta URL (a mesma vaga pode aparecer duas vezes): nenhuma fica elegível de novo.
  const alvos = (await lerLinhasDeVagas(cliente, planilhaId)).filter((l) => normalizarUrl(l.url) === normalizarUrl(url));
  if (alvos.length === 0) return false;
  const { aba } = PLANILHA;
  for (const alvo of alvos) {
    await cliente.escreverValores(planilhaId, intervalo(aba, `I${alvo.linha}`, `I${alvo.linha}`), [[enviada ? "Candidatura enviada" : "Se candidatar"]]);
    await cliente.escreverValores(planilhaId, intervalo(aba, `K${alvo.linha}`, `L${alvo.linha}`), [[status, montarObservacoes(alvo.observacoes, { cv, recibo })]]);
  }
  return true;
}

module.exports = {
  normalizarUrl, criarClienteSheets, lerVagas, montarLinha, registrarVagas,
  lerLinhasDeVagas, linhaJaCandidatada, lerPendentesDeCurriculo, lerElegiveisParaCurriculo, marcarCurriculoGerado, TEXTO_CV_GERADO,
  lerVagasParaCandidatar, montarObservacoes, atualizarCandidatura, marcarDescartada, STATUS_DESCARTADA,
  STATUS_ENVIO_EMAIL, SUFIXO_CV_GERADO, STATUS_VAGA_ENCERRADA, STATUS_SEM_LINK, STATUS_LINK_DO_GITHUB,
  escreverCelula, acrescentarObservacao, cvJaMarcado
};
