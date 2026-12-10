// Detecta que a página caiu numa tela de login e espera a Candidata entrar na janela aberta (nunca pula nem fecha a vaga).
// Só olha o ENDEREÇO da página (host e caminho): não lê campos, textos nem senha (A2).

const PALAVRAS_DE_LOGIN = new Set(["login", "signin", "sign-in", "entrar", "authwall"]);
const ARQUIVO_DE_LOGIN = /^(login|signin|sign-in|entrar)\.(html?|php|aspx?)$/i;

/**
 * "login", "signin", "entrar" ou "authwall" (muro de login do LinkedIn) como primeiro rótulo do domínio (login.infojobs.com.br) ou como segmento inteiro do caminho
 * (portal.gupy.io/candidates/login). "entrar-no-time" dentro de um caminho de vaga não conta.
 * @param {string} url
 */
function ehTelaDeLogin(url) {
  /** @type {URL} */
  let u;
  try { u = new URL(String(url || "")); } catch { return false; }
  if (!/^https?:$/.test(u.protocol)) return false;
  const primeiroRotulo = u.hostname.toLowerCase().split(".")[0];
  if (PALAVRAS_DE_LOGIN.has(primeiroRotulo)) return true;
  return u.pathname.split("/").filter(Boolean).some((s) => PALAVRAS_DE_LOGIN.has(s.toLowerCase()) || ARQUIVO_DE_LOGIN.test(s));
}

/**
 * Espera, sem limite de tempo, a aba sair da tela de login ("logou") ou a janela ser fechada ("fechou").
 * @param {{ url: () => string, isClosed?: () => boolean }} pagina
 * @param {{ intervaloMs?: number }} [opcoes]
 * @returns {Promise<"logou" | "fechou">}
 */
async function aguardarLogin(pagina, { intervaloMs = 2000 } = {}) {
  for (;;) {
    if (pagina.isClosed?.()) return "fechou";
    let atual = "";
    try { atual = pagina.url(); } catch { return "fechou"; }
    if (!ehTelaDeLogin(atual)) return "logou";
    await new Promise((resolve) => setTimeout(resolve, intervaloMs));
  }
}

module.exports = { ehTelaDeLogin, aguardarLogin };
