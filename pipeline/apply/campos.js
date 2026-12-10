// Reconhecer Campo e escolher valor (A7 a A10). Funções puras: recebem descrições de campos e devolvem decisões.
// Os Sinônimos vêm só de content/mapeamento.js (P24); aqui não há palavra de campo nenhuma, só a regra de casar.
require("../../content/mapeamento.js"); // define globalThis.MAPEAMENTO_CAMPOS, MAPEAMENTO_VALORES e MAPEAMENTO_ACEITES
const { normalizar, escapar } = require("../radar/texto");

const { MAPEAMENTO_CAMPOS, MAPEAMENTO_VALORES, MAPEAMENTO_ACEITES } = /** @type {any} */ (globalThis);

/** Normaliza e troca separadores por espaço. @param {string} t */
const limpar = (t) => normalizar(t).replace(/[_\-./:*()]+/g, " ").replace(/\s+/g, " ").trim();
/** O texto "dataNascimento" também vale como "data nascimento"; "GitHub" continua valendo como "github". @param {string} t @returns {string[]} */
const variantes = (t) => [...new Set([limpar(t), limpar(String(t ?? "").replace(/([a-z])([A-Z])/g, "$1 $2"))])];
/** @param {string} original @param {string} palavra */
const contem = (original, palavra) => variantes(original).some((v) => v !== "" && v.includes(limpar(palavra)));

/**
 * Reconhece o Campo pela ordem label, name, id, placeholder (o primeiro texto que casa vence; dentro dele, a primeira entrada do Mapeamento).
 * @param {string[]} textos
 * @returns {string | null}
 */
function reconhecerCampo(textos) {
  for (const original of textos) {
    if (!limpar(original)) continue;
    const achado = MAPEAMENTO_CAMPOS.find((/** @type {any} */ item) => item.palavras.some((/** @type {string} */ p) => contem(original, p)));
    if (achado) return achado.campo;
  }
  return null;
}

/**
 * Pergunta fechada com resposta fixa (indicação, vínculo atual, origem da vaga)? O primeiro texto que casa vence.
 * @param {string[]} textos
 * @returns {{ campo: string, tipo: "radio" | "combobox", resposta?: string, preferencias?: string[] } | null}
 */
function respostaFixa(textos) {
  const regras = /** @type {any[]} */ (globalThis.MAPEAMENTO_RESPOSTAS_FIXAS);
  for (const original of textos) {
    if (!limpar(original)) continue;
    const achada = regras.find((r) => r.palavras.some((/** @type {string} */ p) => contem(original, p)));
    if (achada) return achada;
  }
  return null;
}

/** O texto é de um Aceite (termos, privacidade, veracidade)? (P26) @param {string[]} textos */
function ehAceite(textos) {
  return textos.some((original) => MAPEAMENTO_ACEITES.some((/** @type {string} */ p) => contem(original, p)));
}

/** @param {string} valor @returns {string[]} formas equivalentes do valor (inclui ele mesmo) */
function formasDoValor(valor) {
  const v = limpar(valor);
  const grupo = MAPEAMENTO_VALORES.find((/** @type {string[]} */ g) => g.map(limpar).includes(v));
  return [...new Set([v, ...(grupo ? grupo.map(limpar) : [])])];
}

/** @param {string} texto @param {string} forma */
const contemPalavra = (texto, forma) => new RegExp(`(^| )${escapar(forma)}( |$)`).test(texto);

/**
 * P25: a ÚNICA opção cujo texto ou valor corresponde ao dado (ou a um sinônimo). Igualdade vence "contém palavra";
 * zero ou mais de uma correspondência devolve null (nunca chuta).
 * @param {{ texto: string, valor: string }[]} opcoes @param {string} dado
 * @returns {number | null} índice da opção
 */
function escolherOpcao(opcoes, dado) {
  const formas = formasDoValor(dado);
  if (formas.length === 0 || !formas[0]) return null;
  const candidatas = opcoes.map((o, i) => ({ i, t: limpar(o.texto), v: limpar(o.valor) })).filter((o) => o.t !== "" || o.v !== "");
  const exatas = candidatas.filter((o) => formas.includes(o.t) || formas.includes(o.v));
  if (exatas.length === 1) return exatas[0].i;
  if (exatas.length > 1) return null;
  const parciais = candidatas.filter((o) => formas.some((f) => f.length >= 3 && (contemPalavra(o.t, f) || contemPalavra(o.v, f))));
  return parciais.length === 1 ? parciais[0].i : null;
}

/**
 * Valores por campo do Mapeamento, a partir do Perfil e dos Dados Complementares. Campo sem dado não aparece (nada é suposto).
 * @param {any} perfil @param {Record<string, string | undefined>} complementares
 * @returns {Record<string, string>}
 */
function montarDados(perfil, complementares) {
  const id = perfil.identificacao;
  const formacao = perfil.formacao[0] || {};
  const experiencia = perfil.experiencias.find((/** @type {any} */ e) => e.tipo !== "projeto") || {};
  /** @type {Record<string, string | null | undefined>} */
  const bruto = {
    nome: id.nome, email: id.email, telefone: id.telefone, cidade: id.cidade, estado: id.estado,
    linkedin: id.linkedin, portfolio: id.portfolio || id.github,
    instituicao: formacao.instituicao, curso: [formacao.grau, formacao.curso].filter(Boolean).join(" em ") || formacao.curso,
    empresa: String(experiencia.organizacao || "").split(" - ")[0].trim() || undefined, cargo: experiencia.titulo,
    habilidades: [...perfil.habilidades.tecnicas, ...perfil.habilidades.ferramentas].join(", "),
    idiomas: perfil.habilidades.idiomas.join(", "),
    ...complementares
  };
  return Object.fromEntries(Object.entries(bruto).filter(([, v]) => typeof v === "string" && v.trim() !== ""));
}

/** @param {string} t */
const token = (t) => limpar(t).split(/[^a-z0-9]+/).filter(Boolean);

/**
 * Campo que guarda só um PEDAÇO do dado (DDD separado do número, dia/mês/ano em três caixas), reconhecido pelo maxlength e pelos nomes.
 * Devolve o pedaço, `null` se é um pedaço mas não dá para saber qual (não digita nada) ou `undefined` se não é campo parcial.
 * @param {string | null} campo @param {string} valor @param {{ maxLength?: number, textos?: string[], temDdd?: boolean }} ctx
 * @returns {string | null | undefined}
 */
function valorParcial(campo, valor, { maxLength = 0, textos = [], temDdd = false } = {}) {
  if (!maxLength) return undefined;
  const digitos = String(valor).replace(/\D/g, "");
  if (campo === "telefone" && temDdd) {
    const local = digitos.length > 11 ? digitos.replace(/^0?(55)?/, "") : digitos.replace(/^0+/, "");
    if (maxLength <= 3) return local.slice(0, 2); // DDD
    return local.slice(2) || null; // número, sem o DDD
  }
  if (campo === "dataNascimento" && maxLength <= 4 && /^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    const [ano, mes, dia] = valor.split("-");
    const palavras = textos.flatMap(token);
    if (palavras.some((p) => ["aaaa", "yyyy", "year", "ano"].includes(p))) return ano;
    if (palavras.some((p) => ["mm", "month", "mes"].includes(p))) return mes;
    if (palavras.some((p) => ["dd", "day", "dia"].includes(p))) return dia;
    return null;
  }
  return undefined;
}

/** AAAA-MM-DD → DD/MM/AAAA. @param {string} iso */
const dataBrasileira = (iso) => iso.split("-").reverse().join("/");

/** Valor no formato que o `input` aceita (date pede ISO; texto, DD/MM/AAAA). @param {string} campo @param {string} valor @param {string} tipo @param {{ ddi?: boolean }} [opcoes] `ddi`: o campo de telefone tem "+" na frente e pede o código do país */
function formatarValor(campo, valor, tipo, { ddi = false } = {}) {
  // Telefone internacional (campo com "+" na frente, que espera o código do país): sem o 55, o "61" do DDD vira o código do país.
  if (campo === "telefone" && ddi) {
    const digitos = String(valor).replace(/\D/g, "").replace(/^0+/, "");
    return /^55\d{10,11}$/.test(digitos) ? digitos : `55${digitos}`;
  }
  if (campo === "dataNascimento" && /^\d{4}-\d{2}-\d{2}$/.test(valor)) return tipo === "date" ? valor : dataBrasileira(valor);
  return valor;
}

module.exports = { valorParcial, reconhecerCampo, respostaFixa, ehAceite, escolherOpcao, montarDados, formatarValor, limpar };
