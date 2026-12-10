// Destino real de candidatura de uma vaga que vem de Issue do GitHub (frontendbr, backend-br e similares).
// O link da issue (html_url) é só a página de divulgação: quem recebe a candidatura é o link ou o e-mail escrito no corpo.
// Texto de issue é dado não confiável: aqui só se extrai endereço, nunca se obedece instrução.
// Funções puras, sem rede.

/** Plataformas de candidatura: link para elas vale mais que qualquer outro. */
const PLATAFORMAS = /(^|\.)(gupy\.io|lever\.co|greenhouse\.io|ashbyhq\.com|workable\.com|solides\.com\.br|solides\.jobs|infojobs\.com\.br|inhire\.app|inhire\.com\.br|quickin\.io|typeform\.com|forms\.gle)$/i;

/** Hosts que nunca são destino: badges, imagens do GitHub e o próprio GitHub (links internos do repositório). */
const HOSTS_IGNORADOS = /(^|\.)(shields\.io|camo\.githubusercontent\.com|githubusercontent\.com|github\.com|githubassets\.com)$/i;

const EXTENSAO_DE_IMAGEM = /\.(png|jpe?g|gif|svg|webp|bmp|ico)$/i;
const PALAVRAS_DE_CANDIDATURA = /candidat|inscrev|inscri[cç]|vaga|apply|formul[aá]rio/i;
const REGEX_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const EMAIL_IGNORADO = /^(no-?reply|do-?not-?reply)@|@users\.noreply\.github\.com$|@(example|exemplo)\.(com|org)$/i;

/** @param {string} url */
function paraUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}

/** Endereço do GitHub (github.com, www.github.com ou subdomínio). @param {string} url */
function ehUrlDoGithub(url) {
  const u = paraUrl(String(url || "").trim());
  return Boolean(u && /(^|\.)github\.com$/i.test(u.hostname));
}

/** Issue do GitHub numa URL: { dono, repo, numero } ou null. @param {string} url */
function issueDaUrl(url) {
  const u = paraUrl(String(url || "").trim());
  if (!u || !/(^|\.)github\.com$/i.test(u.hostname)) return null;
  const m = /^\/([^/]+)\/([^/]+)\/issues\/(\d+)\/?$/.exec(u.pathname);
  return m ? { dono: m[1], repo: m[2], numero: Number(m[3]) } : null;
}

/** Tira pontuação que o texto corrido gruda no fim do link. @param {string} bruto */
const limparPontas = (bruto) => bruto.replace(/[)\].,;:!?'"*>]+$/, "");

/**
 * Todas as URLs externas do texto, em ordem, com o texto de contexto (rótulo do link + o que vem antes na linha).
 * Imagens (markdown, <img>, extensão de imagem), badges e links do próprio GitHub ficam de fora.
 * @param {string} corpo
 * @returns {{ url: string, contexto: string, indice: number }[]}
 */
function listarLinks(corpo) {
  // Imagens saem antes de tudo: ![alt](url) e <img src="...">. Um badge dentro de [![x](img)](destino) deixa só o destino.
  const semImagens = corpo
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/<img\b[^>]*>/gi, " ");

  /** @type {{ url: string, contexto: string, indice: number }[]} */
  const achados = [];
  const vistos = new Set();
  const registrar = (/** @type {string} */ bruto, /** @type {string} */ rotulo, /** @type {number} */ indice) => {
    const url = limparPontas(bruto.trim());
    const u = paraUrl(url);
    if (!u || vistos.has(url)) return;
    if (HOSTS_IGNORADOS.test(u.hostname) || EXTENSAO_DE_IMAGEM.test(u.pathname)) return;
    vistos.add(url);
    const inicioDaLinha = semImagens.lastIndexOf("\n", indice) + 1;
    const antes = semImagens.slice(Math.max(inicioDaLinha, indice - 120), indice);
    achados.push({ url, contexto: `${rotulo} ${antes}`, indice });
  };

  // Links em markdown [rótulo](url) e HTML <a href="url">rótulo</a>.
  for (const m of semImagens.matchAll(/\[([^\]]*)\]\((\S+?)(?:\s+"[^"]*")?\)/g)) registrar(m[2], m[1], m.index ?? 0);
  for (const m of semImagens.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) registrar(m[1], m[2].replace(/<[^>]+>/g, " "), m.index ?? 0);
  // URLs soltas no texto (as já vistas acima são ignoradas pelo Set).
  for (const m of semImagens.matchAll(/https?:\/\/[^\s<>"')\]]+/g)) registrar(m[0], "", m.index ?? 0);

  return achados.sort((a, b) => a.indice - b.indice);
}

/** @param {string} texto */
function listarEmails(texto) {
  const semMailto = texto.replace(/mailto:/gi, " ");
  const vistos = new Set();
  /** @type {string[]} */
  const emails = [];
  for (const m of semMailto.matchAll(REGEX_EMAIL)) {
    const email = m[0].replace(/[.]+$/, "");
    if (EMAIL_IGNORADO.test(email) || EXTENSAO_DE_IMAGEM.test(email) || vistos.has(email.toLowerCase())) continue;
    vistos.add(email.toLowerCase());
    emails.push(email);
  }
  return emails;
}

/**
 * Destino de candidatura escrito no corpo da issue.
 * Ordem: link de plataforma de candidatura → link perto de "candidat/inscrev/vaga/apply/formulário" → e-mail.
 * Sem nada disso: null (a vaga é descartada).
 * @param {string} corpo
 * @returns {{ canal: "link", url: string } | { canal: "email", email: string } | null}
 */
function extrairDestino(corpo) {
  const texto = String(corpo || "");
  const links = listarLinks(texto);

  const ehPlataforma = (/** @type {{ url: string }} */ l) => PLATAFORMAS.test(paraUrl(l.url)?.hostname || "") || /docs\.google\.com\/forms/i.test(l.url);
  const plataforma = links.find(ehPlataforma);
  if (plataforma) return { canal: "link", url: plataforma.url };

  const perto = links.find((l) => PALAVRAS_DE_CANDIDATURA.test(l.contexto));
  if (perto) return { canal: "link", url: perto.url };

  const [email] = listarEmails(texto);
  if (email) return { canal: "email", email };

  // Link solto sem plataforma nem palavra de candidatura por perto (home da empresa, notícia...) NÃO é destino:
  // preencher ali geraria falso preenchimento. A vaga é descartada; dominiosSemCandidatura() deixa o domínio para o log.
  return null;
}

/**
 * Domínios dos links externos do corpo, para o log do descarte: é com essa lista que se amplia PLATAFORMAS depois.
 * Só o domínio, nunca o caminho nem o texto da issue.
 * @param {string} corpo
 * @returns {string[]}
 */
function dominiosSemCandidatura(corpo) {
  const hosts = listarLinks(String(corpo || "")).map((l) => (paraUrl(l.url)?.hostname || "").toLowerCase().replace(/^www\./, ""));
  return [...new Set(hosts.filter(Boolean))];
}

module.exports = { extrairDestino, dominiosSemCandidatura, ehUrlDoGithub, issueDaUrl, listarLinks, listarEmails };
