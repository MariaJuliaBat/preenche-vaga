// Código que roda DENTRO da página (via page.evaluate). Só lê e etiqueta; quem decide é o Node (planejar em motor.js).
// Cada função é autocontida: o Playwright a serializa, então ela não pode usar nada de fora.

/**
 * Descreve os campos e a página. Etiqueta cada elemento com data-pv-idx para o Node achá-lo depois.
 * Nada é preenchido, clicado ou enviado aqui.
 */
function coletar() {
  const limpar = (/** @type {string | null | undefined} */ t) => String(t || "").replace(/\s+/g, " ").trim();
  const visivel = (/** @type {Element} */ el) => {
    if (!el.getClientRects().length) return false;
    const estilo = getComputedStyle(el);
    return estilo.visibility !== "hidden" && estilo.display !== "none";
  };
  const rotulos = (/** @type {any} */ el) => [...(el.labels || [])].map((l) => limpar(l.textContent));
  const aria = (/** @type {Element} */ el) => {
    const ids = (el.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean);
    const referenciados = ids.map((i) => limpar(document.getElementById(i)?.textContent));
    return [limpar(el.getAttribute("aria-label")), ...referenciados].filter(Boolean);
  };
  const pergunta = (/** @type {Element} */ el) => {
    const grupo = el.closest("fieldset");
    const legenda = limpar(grupo?.querySelector("legend")?.textContent);
    if (legenda) return legenda;
    const papel = el.closest('[role="radiogroup"],[role="group"]');
    return (papel ? aria(papel)[0] : "") || "";
  };
  const linhas = (/** @type {any} */ n) => String(n?.innerText || "").split("\n").map(limpar).filter(Boolean);
  const textoDaOpcao = (/** @type {any} */ r) => limpar(r.labels?.[0]?.textContent || r.getAttribute("aria-label") || r.textContent || r.value);
  /** Pergunta de um grupo de radios sem legend: a última linha de texto antes da 1ª opção, no menor bloco que contém o grupo todo. */
  const perguntaDoGrupo = (/** @type {any} */ el, /** @type {any[]} */ irmaos) => {
    const opcoes = new Set(irmaos.map(textoDaOpcao));
    let bloco = el.parentElement;
    while (bloco && bloco !== document.body && !irmaos.every((r) => bloco.contains(r))) bloco = bloco.parentElement;
    for (let nivel = 0; bloco && bloco !== document.body && nivel < 3; nivel += 1, bloco = bloco.parentElement) {
      const todas = linhas(bloco);
      const primeira = todas.findIndex((l) => opcoes.has(l));
      const antes = (primeira < 0 ? todas : todas.slice(0, primeira)).filter((l) => l.length >= 8 && l.length <= 200 && !opcoes.has(l));
      if (antes.length) return antes[antes.length - 1];
      const anterior = linhas(bloco.previousElementSibling).filter((l) => l.length >= 8 && l.length <= 200 && !opcoes.has(l));
      if (anterior.length) return anterior[anterior.length - 1];
    }
    return "";
  };
  /** Pergunta de um controle solto (combobox): rótulo do aria ou a última linha de texto antes do próprio controle. */
  const perguntaDoCampo = (/** @type {any} */ el) => {
    const doAria = aria(el).find((t) => t.length >= 8);
    if (doAria) return doAria;
    const proprio = limpar(el.textContent);
    let bloco = el.parentElement;
    for (let nivel = 0; bloco && bloco !== document.body && nivel < 3; nivel += 1, bloco = bloco.parentElement) {
      const todas = linhas(bloco);
      const pos = todas.indexOf(proprio);
      const antes = (pos < 0 ? todas : todas.slice(0, pos)).filter((l) => l.length >= 8 && l.length <= 200);
      // "Qual sua pretensão salarial? *" vence o texto de apoio ("Máx. 1000 caracteres") que vem depois do campo.
      const comPergunta = antes.filter((l) => /\?|\*$/.test(l));
      if (comPergunta.length) return comPergunta[comPergunta.length - 1];
      if (antes.length) return antes[antes.length - 1];
    }
    return "";
  };
  /** Rótulo de um <select> sem <label> ligado: o texto curto do irmão anterior (até 3 níveis acima), sem contar o próprio select. */
  const perguntaDoSelect = (/** @type {any} */ el) => {
    let atual = el;
    for (let nivel = 0; atual && atual !== document.body && nivel < 3; nivel += 1, atual = atual.parentElement) {
      for (let s = atual.previousElementSibling, k = 0; s && k < 2; s = s.previousElementSibling, k += 1) {
        const t = limpar(s.textContent);
        if (t.length >= 3 && t.length <= 80 && !s.querySelector("select")) return t;
      }
    }
    return "";
  };
  const rotuloVisivel = (/** @type {any} */ el) => [...(el.labels || [])].some(visivel);

  // coletar roda várias vezes na mesma página: as etiquetas da chamada anterior saem antes de etiquetar de novo.
  document.querySelectorAll("[data-pv-idx]").forEach((x) => x.removeAttribute("data-pv-idx"));
  document.querySelectorAll("[data-pv-grupo]").forEach((x) => x.removeAttribute("data-pv-grupo"));

  /** @type {any[]} */
  const campos = [];
  let idx = 0;
  for (const el of /** @type {NodeListOf<any>} */ (document.querySelectorAll("input, textarea, select"))) {
    const tipo = el.tagName === "INPUT" ? String(el.type || "text").toLowerCase() : el.tagName.toLowerCase();
    if (["hidden", "submit", "reset", "button", "image", "password"].includes(tipo)) continue;
    // Busca e navegação do próprio site (caixa "cargo" e "cidade" do topo do InfoJobs, por exemplo) nunca são campos da candidatura.
    if (tipo === "search" || el.closest('[role="search"], header, nav, form[action*="search" i], form[action*="busca" i]') || /^(q|s|search\w*|keywords?\w*|busca\w*)$/i.test(String(el.getAttribute("name") || el.id || ""))) continue;
    // Radio/checkbox com o input escondido atrás de um rótulo clicável (visual customizado) também conta; o clique vai no rótulo.
    const escondidoComRotulo = (tipo === "radio" || tipo === "checkbox") && !visivel(el) && rotuloVisivel(el);
    if (el.disabled || el.readOnly || (!visivel(el) && tipo !== "file" && !escondidoComRotulo)) continue; // input de arquivo escondido atrás de um botão estilizado também recebe o PDF
    el.setAttribute("data-pv-idx", String(idx));
    const opcoes = tipo === "select" ? [...el.options].map((/** @type {any} */ o) => ({ texto: limpar(o.textContent), valor: String(o.value) })) : [];
    campos.push({
      idx: idx++,
      tipo,
      ddi: ["tel", "text"].includes(tipo) && /^\+\s*\d{0,3}$/.test(limpar(el.parentElement?.textContent) || limpar(el.previousElementSibling?.textContent)), // "+" colado antes do campo: espera o código do país
      aparece: visivel(el) || escondidoComRotulo, // input de arquivo escondido não prova que o formulário está na tela
      escondido: escondidoComRotulo,
      maxLength: el.maxLength > 0 ? el.maxLength : 0, // campo que guarda só um pedaço (DDD, dia, mês, ano) tem maxlength curto
      papel: false,
      textos: [...rotulos(el), ...aria(el), el.getAttribute("name") || "", el.id || "", el.getAttribute("placeholder") || ""],
      pergunta: tipo === "radio" || tipo === "checkbox"
        ? pergunta(el) || (tipo === "radio" ? perguntaDoGrupo(el, el.name ? [...document.querySelectorAll('input[type="radio"]')].filter((/** @type {any} */ r) => r.name === el.name) : [el]) : "")
        : ["text", "textarea", "number", "tel", "email"].includes(tipo) && !rotulos(el).some(Boolean) && !aria(el).length ? perguntaDoCampo(el)
          : tipo === "select" && !rotulos(el).some(Boolean) && !aria(el).length ? perguntaDoSelect(el) : "", // pergunta num <p> acima do campo, sem <label>
      grupo: tipo === "radio" ? String(el.name || `radio-${idx}`) : "",
      valorOpcao: tipo === "radio" || tipo === "checkbox" ? String(el.value || "") : "",
      rotuloProprio: tipo === "radio" || tipo === "checkbox" ? (rotulos(el)[0] || aria(el)[0] || String(el.value || "")) : "",
      valorAtual: tipo === "select" ? String(el.value) : tipo === "radio" || tipo === "checkbox" ? "" : String(el.value || ""),
      marcado: Boolean(el.checked),
      obrigatorio: Boolean(el.required) || el.getAttribute("aria-required") === "true" || el.closest('[role="radiogroup"]')?.getAttribute("aria-required") === "true",
      opcoes,
      // Opção que a própria página já deixou marcada conta como escolha, MENOS a de espaço reservado ("Selecione", "Não Especificado").
      padraoDoSelect: tipo === "select" && el.selectedIndex >= 0 && Boolean(el.options[el.selectedIndex]?.defaultSelected) && el.value !== ""
        && !/^(selecione|n[aã]o (especificad|informad)|escolha|--)/i.test(limpar(el.options[el.selectedIndex]?.textContent).normalize("NFD").replace(/[̀-ͯ]/g, "")),
      accept: tipo === "file" ? String(el.accept || "") : "", // tipos aceitos: foto (image/*) não é o campo do currículo
    });
  }

  // Radios customizados ([role="radio"], sem input): o grupo é o [role="radiogroup"] (ou o menor bloco que contém as opções irmãs).
  const radiosDePapel = /** @type {any[]} */ ([...document.querySelectorAll('[role="radio"]')]).filter((el) => !el.matches("input") && visivel(el) && el.getAttribute("aria-disabled") !== "true");
  radiosDePapel.forEach((el, i) => {
    const grupoEl = el.closest('[role="radiogroup"]') || el.parentElement;
    const irmaos = radiosDePapel.filter((r) => (r.closest('[role="radiogroup"]') || r.parentElement) === grupoEl);
    if (grupoEl && !grupoEl.hasAttribute("data-pv-grupo")) grupoEl.setAttribute("data-pv-grupo", `papel-${i}`);
    el.setAttribute("data-pv-idx", String(idx));
    campos.push({
      idx: idx++, tipo: "radio", aparece: true, escondido: false, papel: true,
      textos: aria(el),
      pergunta: (grupoEl && aria(grupoEl)[0]) || perguntaDoGrupo(el, irmaos),
      grupo: String(grupoEl?.getAttribute("data-pv-grupo") || `papel-${i}`),
      valorOpcao: String(el.getAttribute("data-value") || el.getAttribute("value") || ""),
      rotuloProprio: aria(el)[0] || limpar(el.textContent),
      valorAtual: "", marcado: el.getAttribute("aria-checked") === "true",
      obrigatorio: el.getAttribute("aria-required") === "true" || grupoEl?.getAttribute("aria-required") === "true",
      opcoes: [], padraoDoSelect: false
    });
  });

  // Dropdown customizado: [role="combobox"], botão com aria-haspopup ou botão aria-expanded com "Escolha/Selecione uma opção".
  for (const el of /** @type {NodeListOf<any>} */ (document.querySelectorAll('[role="combobox"], button[aria-haspopup], button[aria-expanded]'))) {
    if (el.hasAttribute("data-pv-idx") || el.matches("input, select, textarea") || !visivel(el) || el.disabled || el.getAttribute("aria-disabled") === "true") continue;
    const atual = limpar(el.textContent || el.value);
    if (el.getAttribute("role") !== "combobox" && !el.hasAttribute("aria-haspopup") && !/^(escolha|selecione)/i.test(atual)) continue; // accordion e menu não são campo
    const perguntaDoDropdown = perguntaDoCampo(el);
    el.setAttribute("data-pv-idx", String(idx));
    campos.push({
      idx: idx++, tipo: "combobox", aparece: true, escondido: false, papel: true,
      textos: aria(el),
      pergunta: perguntaDoDropdown, grupo: "", valorOpcao: "", rotuloProprio: "",
      valorAtual: /^(escolha|selecione)/i.test(atual) ? "" : atual, // "Escolha uma opção" é o placeholder, não valor
      marcado: false,
      // "(Opcional)" na pergunta vence; sem marca de obrigatório (aria-required ou *), o Pipeline não bloqueia: o erro da página, se vier, para o avanço.
      obrigatorio: !/opcional/i.test(perguntaDoDropdown) && (el.getAttribute("aria-required") === "true" || /\*/.test(perguntaDoDropdown)),
      opcoes: [], padraoDoSelect: false
    });
  }

  const botoes = [];
  let b = 0;
  for (const el of /** @type {NodeListOf<any>} */ (document.querySelectorAll('button, input[type="submit"]'))) {
    if (!visivel(el)) continue;
    el.setAttribute("data-pv-btn", String(b));
    botoes.push({ idx: b++, texto: limpar(el.tagName === "INPUT" ? el.value : el.textContent), tipo: String(el.type || ""), desabilitado: Boolean(el.disabled) });
  }

  const formularios = [...document.forms].map((f) => limpar(f.innerText));
  return {
    host: location.hostname,
    campos,
    botoes,
    temSenha: [...document.querySelectorAll('input[type="password"]')].some(visivel),
    temCaptcha: Boolean(document.querySelector('iframe[src*="captcha" i], .g-recaptcha, .h-captcha, [data-sitekey], #captcha, [id*="captcha" i]')),
    textoVisivel: limpar(document.body?.innerText).slice(0, 30000),
    textoFormularios: limpar(formularios.join(" ")).slice(0, 30000)
  };
}

/**
 * Formulário genérico: acha o botão ou link que ABRE a candidatura ("Candidatar-se", "Inscrever-se", "Apply", "Enviar currículo")
 * e o etiqueta com data-pv-inicio. Nunca escolhe botão de tipo submit. Só etiqueta: o clique é do Node.
 * @returns {string | null} texto do botão achado
 */
function marcarBotaoDeInicio() {
  const limpar = (/** @type {string | null | undefined} */ t) => String(t || "").replace(/\s+/g, " ").trim();
  const sem = (/** @type {string} */ t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const INICIO = /^(candidatar[- ]?(se|me)|candidatura completa|candidate[- ]?se|quero (me )?candidatar|me candidatar|inscrever[- ]?se|inscreva[- ]?se|quero me inscrever|apply( now| for this (job|position|role))?|easy apply|enviar (o |meu )?curriculo)\b/;
  // "Candidatura rápida/simplificada" costuma enviar o perfil na hora, sem revisão: nunca é escolhida (a "completa" abre o formulário).
  const NEGADO = /voltar|cancelar|salvar|compartilhar|share|alerta|rapida|simplificada/;
  for (const el of /** @type {NodeListOf<any>} */ (document.querySelectorAll('a[href], button, [role="button"], input[type="button"]'))) {
    if (!el.getClientRects().length || getComputedStyle(el).visibility === "hidden" || el.disabled) continue;
    if (String(el.type || "").toLowerCase() === "submit" && el.form) continue; // submit DENTRO de um formulário pode enviar; botão solto do anúncio não
    // Ícone de fonte colado no texto ("edit_documentCandidatura completa"): tira o nome do ícone, que vem em minúsculas com "_" antes da primeira maiúscula.
    const texto = limpar(el.tagName === "INPUT" ? el.value : el.textContent).replace(/^[a-z]+(?:_[a-z]+)*(?=[A-Z])/, "");
    const t = sem(texto);
    if (!t || t.length > 40 || NEGADO.test(t) || !INICIO.test(t)) continue;
    el.removeAttribute("target"); // abre na mesma aba: a aba que o Pipeline acompanha
    el.setAttribute("data-pv-inicio", "1");
    return texto;
  }
  return null;
}

/**
 * Banner de cookies: acha o botão "Aceitar", "Permitir todos" ou "Continuar" DENTRO de um banner de cookies/consentimento e o etiqueta
 * com data-pv-cookie. "Continuar" sozinho na página é botão de etapa, não de cookie: por isso o container precisa falar de cookies.
 * Só etiqueta: o clique é do Node.
 * @returns {boolean}
 */
function marcarBotaoDeCookies() {
  const sem = (/** @type {string} */ t) => t.replace(/\s+/g, " ").trim().normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const BOTAO = /^(aceitar( todos)?( os| nossos)?( cookies)?|permitir todos( os cookies)?|continuar|accept( all)?( cookies)?|allow all( cookies)?|aceito|concordo|entendi)$/;
  const BANNER = '[id*="cookie" i], [class*="cookie" i], [id*="consent" i], [class*="consent" i], [id*="lgpd" i], [class*="lgpd" i], [aria-label*="cookie" i], [role="dialog"], [role="alertdialog"]';
  for (const el of /** @type {NodeListOf<any>} */ (document.querySelectorAll('button, [role="button"], a'))) {
    if (!el.getClientRects().length || getComputedStyle(el).visibility === "hidden" || el.disabled) continue;
    if (!BOTAO.test(sem(el.textContent || el.value || ""))) continue;
    const banner = el.closest(BANNER);
    if (!banner || !/cookie|privacidade|lgpd/.test(sem(banner.textContent || ""))) continue;
    document.querySelectorAll("[data-pv-cookie]").forEach((x) => x.removeAttribute("data-pv-cookie"));
    el.setAttribute("data-pv-cookie", "1");
    return true;
  }
  return false;
}

/**
 * CTA inicial da Gupy: botão, link ou [role="button"] visível cujo texto casa /candidat(ar|a)-se/i
 * ("Candidatar-se", "Candidata-se", "Candidatar-se para a vaga"). Nunca escolhe botão de tipo submit. Etiqueta com data-pv-inicio.
 * @returns {string | null} texto do CTA achado
 */
function marcarCtaDaGupy() {
  const limpar = (/** @type {string | null | undefined} */ t) => String(t || "").replace(/\s+/g, " ").trim();
  for (const el of /** @type {NodeListOf<any>} */ (document.querySelectorAll('button, a, [role="button"]'))) {
    const estilo = getComputedStyle(el);
    if (!el.getClientRects().length || estilo.visibility === "hidden" || estilo.display === "none") continue;
    if (el.disabled || el.getAttribute("aria-disabled") === "true" || String(el.type || "").toLowerCase() === "submit") continue;
    const texto = limpar(el.textContent);
    if (!texto || texto.length > 60 || !/candidat(ar|a)-se/i.test(texto)) continue;
    el.removeAttribute("target"); // abre na mesma aba: a aba que o Pipeline acompanha
    document.querySelectorAll("[data-pv-inicio]").forEach((x) => x.removeAttribute("data-pv-inicio"));
    el.setAttribute("data-pv-inicio", "1");
    return texto;
  }
  return null;
}

/** Tem modal visível ([role="dialog"], [aria-modal="true"]) ou o texto "Vamos continuar sua candidatura"? Só lê. */
function sondarTransicao() {
  const visivel = (/** @type {Element} */ el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden" && getComputedStyle(el).display !== "none";
  return {
    modal: [...document.querySelectorAll('[role="dialog"], [aria-modal="true"]')].some(visivel),
    texto: /vamos continuar sua candidatura/i.test(document.body?.innerText || "")
  };
}

/**
 * Botão "Continuar" visível (button, a, [role="button"], input de botão): dentro do modal ativo (`usarModal`) ou na página inteira.
 * Nunca escolhe botão de envio final (/enviar candidatura|finalizar|concluir/). Etiqueta com data-pv-continuar; só etiqueta.
 * @param {boolean} usarModal
 * @returns {{ texto: string, desabilitado: boolean } | null}
 */
function marcarContinuar(usarModal) {
  const visivel = (/** @type {Element} */ el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden" && getComputedStyle(el).display !== "none";
  const raiz = usarModal ? [...document.querySelectorAll('[role="dialog"], [aria-modal="true"]')].find(visivel) : document;
  if (!raiz) return null;
  for (const el of /** @type {NodeListOf<any>} */ (raiz.querySelectorAll('button, a, [role="button"], input[type="submit"], input[type="button"]'))) {
    if (!visivel(el)) continue;
    const texto = String((el.tagName === "INPUT" ? el.value : el.textContent) || "").replace(/\s+/g, " ").trim();
    if (!texto || texto.length > 40 || !/continuar/i.test(texto) || /salvar/i.test(texto) || /enviar candidatura|finalizar|concluir/i.test(texto)) continue; // "Salvar e continuar" é outra etapa (avancarEtapaDaGupy)
    document.querySelectorAll("[data-pv-continuar]").forEach((x) => x.removeAttribute("data-pv-continuar"));
    el.setAttribute("data-pv-continuar", "1");
    return { texto, desabilitado: Boolean(el.disabled) || el.getAttribute("aria-disabled") === "true" };
  }
  return null;
}

/**
 * Campos de e-mail e de CPF VAZIOS e visíveis do modal: etiqueta com data-pv-campo="email" | "cpf". Só etiqueta e diz quais existem.
 * @param {boolean} usarModal
 * @returns {{ email: boolean, cpf: boolean }}
 */
function marcarCamposDoModal(usarModal) {
  const visivel = (/** @type {Element} */ el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden" && getComputedStyle(el).display !== "none";
  const raiz = usarModal ? [...document.querySelectorAll('[role="dialog"], [aria-modal="true"]')].find(visivel) : document;
  const achados = { email: false, cpf: false };
  if (!raiz) return achados;
  document.querySelectorAll("[data-pv-campo]").forEach((x) => x.removeAttribute("data-pv-campo"));
  for (const el of /** @type {NodeListOf<any>} */ (raiz.querySelectorAll("input"))) {
    const tipo = String(el.type || "text").toLowerCase();
    if (["hidden", "checkbox", "radio", "file", "password", "submit", "button"].includes(tipo)) continue;
    if (el.disabled || el.readOnly || !visivel(el) || el.value) continue;
    const texto = [...(el.labels || [])].map((l) => l.textContent).concat([el.getAttribute("aria-label"), el.name, el.id, el.getAttribute("placeholder")]).join(" ");
    const qual = tipo === "email" || /e-?mail/i.test(texto) ? "email" : /cpf/i.test(texto) ? "cpf" : null;
    if (!qual || achados[qual]) continue;
    el.setAttribute("data-pv-campo", qual);
    achados[qual] = true;
  }
  return achados;
}

/** Nomes (rótulo, name ou id; nunca valores) dos campos visíveis e vazios do escopo: o que falta para o "Continuar" liberar. @param {boolean} usarModal @returns {string[]} */
function camposFaltantes(usarModal) {
  const visivel = (/** @type {Element} */ el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden" && getComputedStyle(el).display !== "none";
  const raiz = usarModal ? [...document.querySelectorAll('[role="dialog"], [aria-modal="true"]')].find(visivel) : document;
  if (!raiz) return [];
  /** @type {string[]} */ const nomes = [];
  for (const el of /** @type {NodeListOf<any>} */ (raiz.querySelectorAll("input, textarea, select"))) {
    const tipo = String(el.type || "text").toLowerCase();
    if (["hidden", "submit", "button", "checkbox", "radio", "file", "password"].includes(tipo) || el.disabled || !visivel(el) || el.value) continue;
    const rotulo = [...(el.labels || [])].map((l) => String(l.textContent).trim()).find(Boolean) || el.getAttribute("aria-label") || el.name || el.id || tipo;
    nomes.push(String(rotulo).replace(/\s+/g, " ").slice(0, 40));
  }
  return nomes.slice(0, 6);
}

/**
 * Dropdown aberto: a primeira opção ([role="option"] visível) que contém uma das `preferencias`, na ordem dada. Etiqueta com data-pv-opcao.
 * @param {string[]} preferencias
 * @returns {string | null} texto da opção achada
 */
function marcarOpcaoPreferida(preferencias) {
  const sem = (/** @type {string} */ t) => String(t || "").replace(/\s+/g, " ").trim().normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const opcoes = /** @type {any[]} */ ([...document.querySelectorAll('[role="option"]')]).filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden");
  document.querySelectorAll("[data-pv-opcao]").forEach((x) => x.removeAttribute("data-pv-opcao"));
  for (const pref of preferencias) {
    const achada = opcoes.find((el) => sem(el.textContent).includes(sem(pref)));
    if (achada) { achada.setAttribute("data-pv-opcao", "1"); return String(achada.textContent).replace(/\s+/g, " ").trim(); }
  }
  return null;
}

/**
 * Botão "Salvar e continuar" ou "Responder agora" (button, a, [role="button"] visível): etapa INTERMEDIÁRIA, nunca envio. Recusa texto de envio final
 * (/enviar candidatura|finalizar|concluir candidatura/). Etiqueta com data-pv-salvar; só etiqueta.
 * @returns {{ texto: string, desabilitado: boolean } | null}
 */
function marcarSalvarEContinuar() {
  for (const el of /** @type {NodeListOf<any>} */ (document.querySelectorAll('button, a, [role="button"], input[type="submit"], input[type="button"]'))) {
    const estilo = getComputedStyle(el);
    if (!el.getClientRects().length || estilo.visibility === "hidden" || estilo.display === "none") continue;
    const texto = String((el.tagName === "INPUT" ? el.value : el.textContent) || "").replace(/\s+/g, " ").trim();
    if (!texto || texto.length > 40 || !/salvar e continuar|responder agora|avan[cç]ar|pr[oó]ximo/i.test(texto) || /enviar candidatura|finalizar|concluir candidatura/i.test(texto)) continue;
    document.querySelectorAll("[data-pv-salvar]").forEach((x) => x.removeAttribute("data-pv-salvar"));
    el.setAttribute("data-pv-salvar", "1");
    return { texto, desabilitado: Boolean(el.disabled) || el.getAttribute("aria-disabled") === "true" };
  }
  return null;
}

/** Mensagens de erro visíveis da etapa: [role="alert"], campos aria-invalid e elementos com "error/erro/invalid" na classe. Só texto, nunca valores. @returns {string[]} */
function lerErrosDaEtapa() {
  const visivel = (/** @type {Element} */ el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden" && getComputedStyle(el).display !== "none";
  const limpar = (/** @type {string | null | undefined} */ t) => String(t || "").replace(/\s+/g, " ").trim();
  /** @type {Set<string>} */ const erros = new Set();
  for (const el of /** @type {NodeListOf<any>} */ (document.querySelectorAll('[role="alert"], [aria-invalid="true"], [class*="error" i], [class*="erro" i], [class*="invalid" i], [data-error="true"]'))) {
    if (!visivel(el)) continue;
    const texto = limpar(el.textContent);
    if (el.getAttribute("aria-invalid") === "true") erros.add(`campo inválido: ${limpar([...(el.labels || [])].map((/** @type {any} */ l) => l.textContent).join(" ") || el.getAttribute("aria-label") || el.name || el.id || "(sem nome)").slice(0, 60)}`);
    // Texto de apoio e aviso ("Máx. 1000 caracteres", "As respostas não poderão ser editadas depois.") vêm em elementos de alerta ou com
    // "error" na classe, mas NÃO são erro: só conta o que fala de erro de verdade.
    else if (texto && texto.length <= 200 && !/^m[aá]x\.?\s|poder[aã]o ser editadas|caracteres restantes/i.test(texto) && /obrigat|inv[aá]lid|preench|selecione|informe|erro|incorret|n[aã]o foi poss[ií]vel|tente novamente/i.test(texto)) erros.add(texto);
  }
  return [...erros];
}

/** Título visível da tela (primeiro h1/h2/heading), para a trilha de transições. @returns {string} */
function tituloDaTela() {
  const visivel = (/** @type {Element} */ el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden" && getComputedStyle(el).display !== "none";
  const el = /** @type {any[]} */ ([...document.querySelectorAll('h1, h2, [role="heading"]')]).find(visivel);
  return String(el?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80);
}

/**
 * Descrição estruturada da tela (o Pipeline salva junto do print quando para): títulos, botões, campos e erros. Só rótulos e
 * estado; nunca o VALOR de um campo. Fica em output/ (fora do Git), nunca vai a modelo nem a planilha.
 */
function descreverTela() {
  const visivel = (/** @type {Element} */ el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden" && getComputedStyle(el).display !== "none";
  const limpar = (/** @type {string | null | undefined} */ t) => String(t || "").replace(/\s+/g, " ").trim();
  const nomeDe = (/** @type {any} */ el) => limpar([...(el.labels || [])].map((l) => l.textContent).join(" ") || el.getAttribute("aria-label") || el.name || el.id || el.getAttribute("placeholder") || "").slice(0, 80);
  const titulos = /** @type {any[]} */ ([...document.querySelectorAll('h1, h2, h3, [role="heading"], legend')]).filter(visivel).map((e) => limpar(e.textContent).slice(0, 120)).filter(Boolean).slice(0, 10);
  // Widgets do próprio portal (ajuda, acessibilidade, contador de novidades) não são botões da etapa: ficam fora para não poluir a leitura.
  const widget = /^(\?|\d+\+?|recursos assistivos|acess[ií]vel em libras)$/i;
  const botoes = /** @type {any[]} */ ([...document.querySelectorAll('button, a[href], [role="button"], input[type="submit"], input[type="button"]')]).filter(visivel)
    .map((e) => ({ texto: limpar(e.tagName === "INPUT" ? e.value : e.textContent).slice(0, 60), desabilitado: Boolean(e.disabled) || e.getAttribute("aria-disabled") === "true" }))
    .filter((b) => b.texto && !widget.test(b.texto)).slice(0, 25);
  const campos = /** @type {any[]} */ ([...document.querySelectorAll('input, textarea, select, [role="combobox"], [role="radio"]')]).filter((e) => visivel(e) || e.matches('input[type="radio"], input[type="checkbox"]')).map((e) => ({
    tipo: e.getAttribute("role") || (e.tagName === "INPUT" ? String(e.type || "text") : e.tagName.toLowerCase()),
    nome: nomeDe(e) || limpar(e.textContent).slice(0, 80),
    obrigatorio: Boolean(e.required) || e.getAttribute("aria-required") === "true",
    preenchido: e.matches('input[type="radio"], input[type="checkbox"]') ? Boolean(e.checked) : e.getAttribute("aria-checked") === "true" || Boolean(e.value)
  })).slice(0, 40);
  const textosDeAlerta = /** @type {any[]} */ ([...document.querySelectorAll('[role="alert"], [class*="error" i], [class*="erro" i], [aria-invalid="true"]')]).filter(visivel).map((e) => limpar(e.textContent).slice(0, 160)).filter(Boolean);
  const ehErro = (/** @type {string} */ t) => !/^m[aá]x\.?\s|poder[aã]o ser editadas|caracteres restantes/i.test(t) && /obrigat|inv[aá]lid|preench|selecione|informe|erro|incorret|n[aã]o foi poss[ií]vel|tente novamente/i.test(t);
  const erros = textosDeAlerta.filter(ehErro).slice(0, 8);
  const avisos = textosDeAlerta.filter((t) => !ehErro(t)).slice(0, 8); // texto de apoio e avisos: não são erro
  // A página ainda está montando (spinner, barra de progresso, aria-busy)? Foi o que deixou o Pipeline sem campo nenhum para ler.
  const carregando = [...document.querySelectorAll('[aria-busy="true"], [role="progressbar"], [class*="spinner" i], [class*="loading" i], [class*="loader" i]')].some(visivel);
  return {
    titulos, botoes, campos, erros, avisos, carregando,
    dialogosVisiveis: [...document.querySelectorAll('[role="dialog"], [aria-modal="true"]')].filter(visivel).length,
    textoInicial: limpar(document.body?.innerText).slice(0, 500)
  };
}

/** Quais campos estão inválidos (obrigatório vazio etc.): só nomes, nunca valores. */
function camposInvalidos() {
  return [...document.querySelectorAll(":invalid")]
    .filter((e) => e.tagName !== "FORM" && e.tagName !== "FIELDSET")
    .map((e) => String(e.getAttribute("name") || e.id || e.tagName.toLowerCase()).slice(0, 60));
}

module.exports = { coletar, camposInvalidos, marcarBotaoDeInicio, marcarBotaoDeCookies, marcarCtaDaGupy, sondarTransicao, marcarContinuar, marcarCamposDoModal, camposFaltantes, marcarOpcaoPreferida, marcarSalvarEContinuar, lerErrosDaEtapa, tituloDaTela, descreverTela };
