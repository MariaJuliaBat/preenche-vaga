// Motor de preenchimento do Auto-Apply (A7 a A11, A14 a A22, A24 e A25). Uma página por vez:
//   coletar (na página) → travas → planejar (puro) → aplicar → validar → [enviar] → Recibo.
// `planejar` é pura e decide TUDO sobre o que vai ser escrito ou marcado; o resto só executa o plano.
// Texto de label, pergunta e opção é comparado com o Mapeamento e nunca interpretado como instrução (A18).
const fs = require("node:fs");
const path = require("node:path");
const { coletar, camposInvalidos, marcarBotaoDeInicio, marcarBotaoDeCookies, marcarCtaDaGupy, sondarTransicao, marcarContinuar, marcarCamposDoModal, camposFaltantes, marcarOpcaoPreferida, marcarSalvarEContinuar, lerErrosDaEtapa, tituloDaTela, descreverTela } = require("./pagina");
const { ehTelaDeLogin } = require("./login");
const { preencherPerfilDaSolides, habilidadesSemNivel } = require("./solides");
const { valorParcial, reconhecerCampo, respostaFixa, ehAceite, escolherOpcao, formatarValor, limpar } = require("./campos");
const { acharInjecao, pedidoSuspeito, falaDeCaptcha, hostPermitido, vagaEncerrada, jaInscrita } = require("./travas");

/**
 * @typedef {{ motivo: string, campo?: string }} Motivo
 * @typedef {{ resultado: "enviada" | "pendencia" | "simulada" | "ja_inscrita", motivos: Motivo[], preenchidos: number, recibo: string | null, protocolo: string | null, tela?: string | null, trilha?: string[] }} ResultadoDaPagina
 * `tela`: caminho do JSON com a descrição da tela onde o Pipeline parou (junto do print em `recibo`).
 */

/** Nome do Campo para logs: só o rótulo, nunca o valor (A23). @param {string[]} textos */
const nomeDoCampo = (textos) => (textos.map((t) => String(t || "").trim()).find(Boolean) || "(sem nome)").slice(0, 60);
/** @param {string[]} textos */
const ehCampoDeCv = (textos) => textos.some((t) => /curricul|\bcv\b|resume|anex|arquivo|upload/.test(limpar(t)));

/** Aviso de que a etapa não pode ser editada depois de salva: qualquer tela assim é irreversível. */
const AVISO_DE_EDICAO_BLOQUEADA = /n[aã]o poder[aã]o ser editadas|n[aã]o ser[aá] poss[ií]vel editar|n[aã]o poder[aá] alterar/i;
/** Pergunta de disponibilidade de horário/jornada: só se responde com regra explícita no perfil (horarioDisponivel). Texto já sem acento. */
const PERGUNTA_DE_DISPONIBILIDADE = /disponibilidade para atuar|horario|segunda a sexta/;
/** Dados que nunca aparecem no resumo impresso para revisão. */
const CAMPOS_SIGILOSOS = new Set(["cpf", "email", "telefone", "dataNascimento"]);

/** Sem regra explícita? (pergunta de disponibilidade de horário e o perfil não tem horarioDisponivel reconhecido para ela) @param {string[]} textos @param {Record<string, string>} dados */
const semRegraDeDisponibilidade = (textos, dados) =>
  PERGUNTA_DE_DISPONIBILIDADE.test(limpar(textos.filter(Boolean).join(" "))) && !(reconhecerCampo(textos) === "horarioDisponivel" && dados.horarioDisponivel);

/**
 * Decide o que fazer com cada campo. Pura: sem página, sem rede, sem escrita.
 * @param {ReturnType<typeof coletar>} coleta
 * @param {{ dados: Record<string, string>, temCv: boolean, ignorarAnexo?: boolean }} contexto
 * `emAberto`: perguntas deixadas de propósito sem resposta (disponibilidade sem regra). `resumo`: "pergunta -> resposta" do que será preenchido, sem dados sigilosos.
 * @returns {{ acoes: any[], motivos: Motivo[], emAberto: string[], resumo: { pergunta: string, resposta: string | null, acao?: any }[] }}
 */
function planejar(coleta, { dados, temCv, ignorarAnexo = false }) {
  /** @type {any[]} */ const acoes = [];
  /** @type {Motivo[]} */ const motivos = [];
  const pendencia = (/** @type {string} */ motivo, /** @type {string} */ campo) => motivos.push({ motivo, campo });
  /** @type {string[]} */ const emAberto = [];
  /** @type {{ pergunta: string, resposta: string | null, acao?: any }[]} */ const resumo = [];
  /** @type {Map<string, any[]>} */ const grupos = new Map();
  // Campo de foto (só imagem) nunca recebe o PDF do currículo: fora da conta dos campos de arquivo.
  const soImagem = (/** @type {any} */ c) => /image\//i.test(c.accept || "") && !/pdf|doc/i.test(c.accept || "");
  const arquivos = coleta.campos.filter((/** @type {any} */ c) => c.tipo === "file" && !soImagem(c));
  let cvAnexado = false;
  // Telefone dividido: existe uma caixa curta (DDD) além da do número.
  const temDdd = coleta.campos.some((/** @type {any} */ c) => c.maxLength > 0 && c.maxLength <= 3 && reconhecerCampo([...c.textos, c.pergunta]) === "telefone");

  for (const c of coleta.campos) {
    if (!["radio", "file", "checkbox"].includes(c.tipo) && !c.valorAtual?.trim() && semRegraDeDisponibilidade([c.pergunta, ...c.textos], dados)) { emAberto.push(nomeDoCampo([c.pergunta, ...c.textos])); continue; }
    if (c.tipo === "radio") {
      grupos.set(c.grupo, [...(grupos.get(c.grupo) || []), c]);
    } else if (c.tipo === "file") {
      if (soImagem(c)) continue; // foto
      const ehCv = ehCampoDeCv(c.textos) || /pdf|doc/i.test(c.accept || "") || arquivos.length === 1;
      if (ehCv && !cvAnexado) {
        if (temCv) { acoes.push({ tipo: "anexar", idx: c.idx }); cvAnexado = true; } else if (!ignorarAnexo) pendencia("CV não encontrado", nomeDoCampo(c.textos));
      } else if (c.obrigatorio) pendencia("anexo obrigatório sem arquivo", nomeDoCampo(c.textos));
    } else if (c.tipo === "checkbox") {
      const textos = [c.rotuloProprio, c.pergunta, ...c.textos];
      if (ehAceite(textos)) { pendencia("aceite de termos", nomeDoCampo([c.rotuloProprio, c.pergunta, ...c.textos])); continue; } // P26/A15: nunca marca
      if (c.marcado) continue;
      const campo = reconhecerCampo(textos);
      const dado = campo ? dados[campo] : undefined;
      if (dado && ["sim", "yes", "true"].includes(limpar(dado))) acoes.push({ tipo: "marcar", idx: c.idx, textosParaTrava: textos });
      else if (c.obrigatorio) pendencia("campo obrigatório sem dado", nomeDoCampo(textos));
    } else if (c.tipo === "combobox") {
      // Dropdown customizado. Só a origem da vaga tem regra; o resto, se for obrigatório, é Pendência. Opcional vazio não bloqueia.
      if (c.valorAtual.trim()) continue;
      const fixa = respostaFixa([c.pergunta, ...c.textos]);
      if (fixa?.tipo === "combobox") { const a = { tipo: "combobox", idx: c.idx, preferencias: fixa.preferencias, obrigatorio: c.obrigatorio }; acoes.push(a); resumo.push({ pergunta: nomeDoCampo([c.pergunta, ...c.textos]), resposta: null, acao: a }); }
      else if (c.obrigatorio) pendencia("campo obrigatório sem dado", nomeDoCampo([c.pergunta, ...c.textos]));
    } else if (c.tipo === "select") {
      if (c.padraoDoSelect) continue;
      const fixa = respostaFixa([c.pergunta, ...c.textos]);
      if (fixa?.tipo === "combobox") {
        // <select> nativo com a pergunta de origem da vaga: a primeira preferência que existir.
        let escolhidaDaOrigem = null;
        for (const pref of fixa.preferencias || []) { escolhidaDaOrigem = escolherOpcao(c.opcoes, pref); if (escolhidaDaOrigem !== null) break; }
        if (escolhidaDaOrigem !== null) { acoes.push({ tipo: "selecionar", idx: c.idx, opcao: escolhidaDaOrigem }); resumo.push({ pergunta: nomeDoCampo([c.pergunta, ...c.textos]), resposta: c.opcoes[escolhidaDaOrigem]?.texto || null }); }
        else if (c.obrigatorio) pendencia("opção sem correspondência única", nomeDoCampo([c.pergunta, ...c.textos]));
        continue;
      }
      const campo = reconhecerCampo([...c.textos, c.pergunta]);
      const dado = campo ? dados[campo] : undefined;
      const escolhida = dado ? escolherOpcao(c.opcoes, dado) : null;
      if (escolhida !== null) { acoes.push({ tipo: "selecionar", idx: c.idx, opcao: escolhida }); if (!CAMPOS_SIGILOSOS.has(String(campo))) resumo.push({ pergunta: nomeDoCampo([c.pergunta, ...c.textos]), resposta: c.opcoes[escolhida]?.texto || null }); }
      else if (c.obrigatorio) pendencia(dado ? "opção sem correspondência única" : "campo obrigatório sem dado", nomeDoCampo(c.textos));
    } else {
      if (c.valorAtual.trim()) continue; // A9: não sobrescreve o que já está lá
      const campo = reconhecerCampo([...c.textos, c.pergunta]); // pergunta por último: label, name, id e placeholder vêm antes
      const dado = campo ? dados[campo] : undefined;
      if (/pesquis[ae]|interessad/.test(limpar([...c.textos, c.pergunta].join(" ")))) continue; // caixa de busca/filtro ("Pesquise uma habilidade", "cargos de interesse"): nunca é campo do currículo
      if (dado) {
        const parcial = valorParcial(campo, dado, { maxLength: c.maxLength, textos: [...c.textos, c.pergunta], temDdd });
        const valor = parcial !== undefined ? parcial : formatarValor(/** @type {string} */ (campo), dado, c.tipo, { ddi: Boolean(c.ddi) });
        // Nunca digita um valor que não cabe no campo (ficaria cortado, como "(6" no DDD): sem pedaço certo, deixa em aberto.
        if (valor === null || (c.maxLength > 0 && String(valor).length > c.maxLength)) {
          if (c.obrigatorio) pendencia("campo dividido sem regra", nomeDoCampo(c.textos));
          continue;
        }
        acoes.push({ tipo: "preencher", idx: c.idx, valor });
        if (!CAMPOS_SIGILOSOS.has(String(campo))) resumo.push({ pergunta: nomeDoCampo([c.pergunta, ...c.textos]), resposta: String(valor) });
      }
      else if (c.obrigatorio) pendencia(c.tipo === "textarea" && !campo ? "pergunta aberta" : "campo obrigatório sem dado", nomeDoCampo(c.textos)); // A16: nunca inventa
    }
  }

  for (const radios of grupos.values()) {
    const [primeiro] = radios;
    const pergunta = nomeDoCampo([primeiro.pergunta, primeiro.grupo]);
    const textosDoGrupo = [primeiro.pergunta, primeiro.grupo];
    if (!radios.some((/** @type {any} */ r) => r.marcado) && semRegraDeDisponibilidade(textosDoGrupo, dados)) { emAberto.push(pergunta); continue; }
    const obrigatorio = radios.some((/** @type {any} */ r) => r.obrigatorio);
    if (ehAceite(textosDoGrupo) || (radios.length === 1 && ehAceite([primeiro.rotuloProprio]))) { pendencia("aceite de termos", pergunta); continue; }
    if (radios.some((/** @type {any} */ r) => r.marcado)) continue;
    // Indicação e vínculo atual com a empresa: "Não", sempre (resposta fixa). O resto segue o Mapeamento; sem dado, nunca chuta.
    const fixa = respostaFixa(textosDoGrupo);
    const campo = fixa ? null : reconhecerCampo(textosDoGrupo);
    const dado = fixa?.tipo === "radio" ? fixa.resposta : campo ? dados[campo] : undefined;
    const escolhida = dado ? escolherOpcao(radios.map((/** @type {any} */ r) => ({ texto: r.rotuloProprio, valor: r.valorOpcao })), dado) : null;
    if (escolhida !== null) resumo.push({ pergunta, resposta: String(radios[escolhida].rotuloProprio || "") || null });
    if (escolhida !== null) acoes.push({ tipo: "marcar", idx: radios[escolhida].idx, via: radios[escolhida].papel ? "clique" : radios[escolhida].escondido ? "rotulo" : "check", textosParaTrava: [...textosDoGrupo, radios[escolhida].rotuloProprio] });
    else if (obrigatorio) pendencia(dado ? "opção sem correspondência única" : "campo obrigatório sem dado", pergunta);
  }
  return { acoes, motivos, emAberto, resumo };
}

/**
 * Executa o plano. Marcar passa por uma segunda checagem de Aceite: mesmo que o plano erre, o clique não acontece (P26).
 * @param {any} page @param {any[]} acoes @param {string | null} cvPath
 * @returns {Promise<{ feitos: number, motivos: Motivo[] }>}
 */
async function aplicar(page, acoes, cvPath) {
  /** @type {Motivo[]} */ const motivos = [];
  let feitos = 0;
  for (const a of acoes) {
    const alvo = page.locator(`[data-pv-idx="${a.idx}"]`);
    try {
      if (a.tipo === "preencher") await alvo.fill(a.valor, { timeout: 5000 });
      else if (a.tipo === "selecionar") await alvo.selectOption({ index: a.opcao }, { timeout: 5000 });
      else if (a.tipo === "marcar") {
        if (ehAceite(a.textosParaTrava || [])) throw new Error("trava de Aceite (P26)");
        if (a.via === "clique") await alvo.click({ timeout: 3000 }); // [role="radio"]
        else if (a.via === "rotulo") await alvo.evaluate((/** @type {any} */ el) => (el.labels?.[0] || el).click()); // input escondido atrás do rótulo
        else await alvo.check({ timeout: 3000 }).catch(() => alvo.check({ force: true, timeout: 3000 }));
        if (a.via) { // confirma que ficou marcado
          await page.waitForTimeout?.(150);
          const marcado = a.via === "clique" ? (await alvo.getAttribute("aria-checked")) === "true" : await alvo.isChecked();
          if (!marcado) { motivos.push({ motivo: "não consegui preencher o campo", campo: "marcar" }); continue; }
        }
      } else if (a.tipo === "combobox") {
        await alvo.click({ timeout: 3000 });
        await page.waitForTimeout?.(300);
        const opcao = await page.evaluate(marcarOpcaoPreferida, a.preferencias || []);
        if (!opcao) {
          await page.keyboard.press("Escape"); // nenhuma das opções conhecidas: fecha e segue
          if (a.obrigatorio) motivos.push({ motivo: "campo obrigatório sem opção conhecida", campo: "dropdown" });
          continue;
        }
        await page.locator('[data-pv-opcao="1"]').first().click({ timeout: 3000 });
        a.respostaFinal = opcao;
      } else if (a.tipo === "anexar" && cvPath) {
        await alvo.setInputFiles(cvPath, { timeout: 5000 });
        const nome = path.basename(cvPath);
        const aceito = await page.evaluate(
          ({ idx, nome: n }) => document.querySelector(`[data-pv-idx="${idx}"]`)?.files?.[0]?.name === n || document.body.innerText.includes(n),
          { idx: a.idx, nome }
        );
        if (!aceito) { motivos.push({ motivo: "upload não confirmado", campo: "currículo" }); continue; }
      }
      feitos += 1;
    } catch {
      motivos.push({ motivo: "não consegui preencher o campo", campo: a.tipo });
    }
  }
  return { feitos, motivos };
}

const CONFIRMACAO = "candidatura\\s+(foi\\s+)?(enviada|realizada|recebida|conclu[ií]da)|inscri[cç][aã]o\\s+(foi\\s+)?(enviada|realizada|recebida|conclu[ií]da|confirmada)|obrigad[oa]\\s+por\\s+(se\\s+)?(candidatar|se\\s+inscrever)|recebemos\\s+(a\\s+sua|sua)\\s+(candidatura|inscri)";
const BOTAO_ENVIAR = /enviar|candidatar|submit|finalizar|concluir|aplicar/;
const BOTAO_NEGADO = /voltar|cancelar|rascunho|salvar|limpar/;
const BOTAO_PROXIMA_ETAPA = /proxim|continuar|avancar|next/;

/**
/** Tem formulário de candidatura na tela? Anexo, ou pelo menos dois campos de texto (um campo de busca ou de newsletter não conta). @param {any} coleta */
const temFormularioDeCandidatura = (coleta) =>
  coleta.campos.some((/** @type {any} */ c) => c.tipo === "file" && c.aparece) || coleta.campos.filter((/** @type {any} */ c) => c.aparece && ["text", "email", "tel", "textarea"].includes(c.tipo)).length >= 2;

/**
 * A tela já é uma etapa da candidatura? Só vale campo editável da etapa (o coletar ignora campo travado ou somente leitura) ou botão de avanço
 * mapeado ("Salvar e continuar", "Responder agora"). Um <form> genérico (busca, newsletter, casca da SPA) NÃO torna a etapa pronta.
 * @param {any} coleta
 */
const etapaPronta = (coleta) =>
  temFormularioDeCandidatura(coleta) ||
  coleta.campos.some((/** @type {any} */ c) => c.aparece && ["radio", "checkbox", "select", "combobox", "textarea"].includes(c.tipo)) ||
  coleta.botoes.some((/** @type {any} */ b) => ETAPA_INTERMEDIARIA.test(b.texto));

/** Espera a SPA montar a tela (spinner, aria-busy) e ter algum texto: sem isto a coleta lê uma casca vazia. Devolve o que viu. @param {any} page @param {number} ms */
async function esperarRenderizar(page, ms) {
  const limite = Date.now() + ms;
  /** @type {any} */ let tela = null;
  for (;;) {
    tela = await page.evaluate(descreverTela).catch(() => null);
    if (tela && !tela.carregando && (tela.botoes.length > 0 || tela.campos.length > 0 || tela.textoInicial.length > 40)) return { pronta: true, tela };
    if (Date.now() >= limite) return { pronta: false, tela };
    await (page.waitForTimeout ? page.waitForTimeout(250) : new Promise((r) => setTimeout(r, 250)));
  }
}

/** Registra uma transição na trilha (título visível, botão achado, motivo de saída do loop). @param {any} page @param {(linha: string) => void} anotar @param {string} passo @param {string} detalhe */
async function trilhar(page, anotar, passo, detalhe) {
  const titulo = await page.evaluate(tituloDaTela).catch(() => "");
  anotar(`${passo}: tela "${titulo || "(sem título)"}" — ${detalhe}`);
}

/**
 * page.evaluate que sobrevive a uma navegação em andamento ("Execution context was destroyed"): espera a página assentar e tenta de novo (até 3 vezes).
 * Outros erros passam adiante. @param {any} page @param {(...args: any[]) => any} fn @param {any} [arg]
 */
async function avaliar(page, fn, arg) {
  for (let tentativa = 0; ; tentativa += 1) {
    try {
      return await page.evaluate(fn, arg);
    } catch (erro) {
      if (tentativa >= 3 || !/context was destroyed|navigation/i.test(String(erro?.message || ""))) throw erro;
      await page.waitForLoadState("domcontentloaded", { timeout: 8000 }).catch(() => {});
      await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout?.(500);
    }
  }
}

/** Clica no botão que abre a candidatura (nunca em botão submit) e espera a página assentar (inclusive navegação que começa depois do clique). @param {any} page */
async function abrirInicioDaCandidatura(page) {
  // Banner de cookies (site da empresa, em inglês ou português) cobre o botão: aceita antes de procurar "Candidatar-se"/"Apply".
  if (await page.evaluate(marcarBotaoDeCookies).catch(() => false)) {
    await page.locator('[data-pv-cookie="1"]').first().click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout?.(500);
  }
  const achou = await avaliar(page, marcarBotaoDeInicio);
  if (!achou) return false;
  const urlAntes = page.url();
  await page.locator('[data-pv-inicio="1"]').first().click({ timeout: 5000 }).catch(() => {});
  await page.waitForURL?.((/** @type {URL} */ u) => u.href !== urlAntes, { timeout: 3000 }).catch(() => {}); // sem mudança de URL: era modal ou troca na própria página
  await page.waitForLoadState("domcontentloaded", { timeout: 8000 }).catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout?.(800); // modal que abre sem navegar
  return true;
}

const ESPERA_DO_CTA_MS = 10000;
const PASSO_DA_ESPERA_MS = 500;

/**
 * Gupy: espera a página estabilizar, fecha banner de cookies, acha o CTA "Candidatar-se" (button, a ou [role="button"]; até 10 s),
 * rola até ele, clica e espera a navegação ou a mudança do DOM. Não preenche nada e nunca clica em botão de envio.
 * @param {any} page
 * @param {{ esperaMs?: number }} [opcoes]
 * @returns {Promise<{ motivo: string, jaInscrita?: boolean } | null>} Pendência (ou "já inscrita"), ou null se abriu (ou o formulário já estava na tela)
 */
async function abrirCandidaturaDaGupy(page, { esperaMs = ESPERA_DO_CTA_MS } = {}) {
  const pausa = (/** @type {number} */ ms) => (page.waitForTimeout ? page.waitForTimeout(ms) : new Promise((r) => setTimeout(r, ms)));
  const fecharCookies = async () => {
    if (!(await page.evaluate(marcarBotaoDeCookies).catch(() => false))) return;
    await page.locator('[data-pv-cookie="1"]').first().click({ timeout: 3000 }).catch(() => {});
    await pausa(300);
  };

  await page.waitForLoadState("domcontentloaded", { timeout: 8000 }).catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});

  const limite = Date.now() + esperaMs;
  /** @type {string | null} */ let cta = null;
  for (;;) {
    await fecharCookies(); // o banner pode aparecer depois da página "assentar"
    const texto = await page.evaluate(() => document.body?.innerText || "").catch(() => "");
    if (vagaEncerrada(texto)) return { motivo: "vaga encerrada" };
    if (jaInscrita(texto)) return { motivo: "já inscrita", jaInscrita: true };
    cta = await page.evaluate(marcarCtaDaGupy);
    if (cta) break;
    if (temFormularioDeCandidatura(await avaliar(page, coletar))) return null; // já está na etapa de preenchimento: não há CTA a clicar
    if (Date.now() >= limite) break;
    await pausa(PASSO_DA_ESPERA_MS);
  }
  if (!cta) return { motivo: "botão Candidatar-se não encontrado" };

  const alvo = page.locator('[data-pv-inicio="1"]').first();
  await alvo.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
  const antes = { url: page.url(), tamanho: await page.evaluate(() => document.body?.innerText.length || 0).catch(() => 0) };
  try {
    await alvo.click({ timeout: 5000 });
  } catch {
    return { motivo: "não consegui clicar em Candidatar-se" };
  }
  // Redirecionou (login, etapas) ou o DOM mudou (modal, nova etapa)?
  await page.waitForFunction(
    ({ url, tamanho }) => location.href !== url || Math.abs((document.body?.innerText.length || 0) - tamanho) > 20,
    antes, { timeout: 8000 }
  ).catch(() => {});
  await page.waitForLoadState("domcontentloaded", { timeout: 8000 }).catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  await pausa(500);
  return null;
}

const MAX_PASSOS_DE_TRANSICAO = 3;
/** Botão de etapa intermediária da Gupy: tela só com ele (ex.: "Perguntas criadas pela empresa" -> "Responder agora") já é formulário, não transição. */
const ETAPA_INTERMEDIARIA = /salvar e continuar|responder agora|avan[cç]ar|pr[oó]ximo/i;
const ESPERA_DE_TRANSICAO_MS = 8000;
const ESPERA_DO_CONTINUAR_MS = 5000;
const FINAL_DE_ENVIO = /enviar candidatura|finalizar|concluir/i;

/** Modal ativo (na página ou num iframe) e se o texto "Vamos continuar sua candidatura" aparece. @param {any} page */
async function sondarEscopos(page) {
  /** @type {{ frame: any, modal: boolean, texto: boolean }} */
  const achado = { frame: page.mainFrame ? page.mainFrame() : page, modal: false, texto: false };
  const frames = page.frames ? page.frames() : [page];
  for (const frame of frames) {
    const s = await frame.evaluate(sondarTransicao).catch(() => null); // iframe que sumiu no meio: ignora
    if (!s) continue;
    if (s.texto) achado.texto = true;
    if (s.modal && !achado.modal) { achado.modal = true; achado.frame = frame; }
  }
  return achado;
}

/**
 * Espera até `ms` por mudança de URL, modal ([role="dialog"], [aria-modal="true"]) ou o texto "Vamos continuar sua candidatura" (frames incluídos).
 * @param {any} page @param {string} urlAntes @param {number} ms @param {(ms: number) => Promise<any>} pausa
 * @returns {Promise<{ frame: any, modal: boolean, texto: boolean } | null>} null se nada mudou
 */
async function esperarTransicao(page, urlAntes, ms, pausa) {
  const limite = Date.now() + ms;
  for (;;) {
    const escopo = await sondarEscopos(page);
    if (escopo.modal || escopo.texto) return escopo;
    if (page.url() !== urlAntes) return escopo; // mudou de URL: o botão, se houver, está na página
    if (Date.now() >= limite) return null;
    await pausa(250);
  }
}

/**
 * Tela "Vamos continuar sua candidatura" (e passos parecidos) depois do CTA inicial: no máximo 3 passos. Em cada um espera até 8 s pela
 * transição, acha o "Continuar" (primeiro no modal, depois na página; iframes incluídos), preenche e-mail e CPF vazios do modal e clica.
 * CPF só com valor configurado (APPLY_CPF ou Dados Complementares); sem valor, para na hora com Pendência em vez de esperar.
 * "Continuar" que não libera em 5 s vira Pendência com o motivo (campo faltante ou login). Nunca clica em envio final.
 * @param {any} page
 * @param {{ email?: string, cpf?: string, esperaMs?: number, esperaContinuarMs?: number, anotar?: (linha: string) => void }} opcoes
 * @returns {Promise<Motivo | null>} Pendência, ou null para seguir ao formulário principal
 */
async function passarPelaTelaDeContinuacao(page, { email = "", cpf = "", esperaMs = ESPERA_DE_TRANSICAO_MS, esperaContinuarMs = ESPERA_DO_CONTINUAR_MS, anotar = () => {} }) {
  const pausa = (/** @type {number} */ ms) => (page.waitForTimeout ? page.waitForTimeout(ms) : new Promise((r) => setTimeout(r, ms)));

  for (let passo = 0; passo < MAX_PASSOS_DE_TRANSICAO; passo += 1) {
    if (await page.evaluate(marcarBotaoDeCookies).catch(() => false)) {
      await page.locator('[data-pv-cookie="1"]').first().click({ timeout: 3000 }).catch(() => {});
      await pausa(300);
    }
    const urlAntes = page.url();
    if (ehTelaDeLogin(urlAntes)) { await trilhar(page, anotar, `passo ${passo + 1}`, "tela de login: saio do loop"); return null; } // o login é tratado logo depois, com o motivo real
    // A SPA da Gupy primeiro mostra uma casca com spinner: espera montar antes de decidir qualquer coisa.
    const renderizou = await esperarRenderizar(page, esperaMs);
    if (!renderizou.pronta) anotar(`passo ${passo + 1}: a tela continuou carregando depois de ${Math.round(esperaMs / 1000)} s`);
    let escopo = await sondarEscopos(page);
    if (!escopo.modal && !escopo.texto) {
      const coleta = await avaliar(page, coletar);
      // Etapa pronta = campo editável da etapa atual ou botão de avanço mapeado (não basta existir um formulário qualquer).
      if (etapaPronta(coleta)) { await trilhar(page, anotar, `passo ${passo + 1}`, "etapa pronta (campo editável ou botão de avanço): saio do loop"); return null; }
      escopo = await esperarTransicao(page, urlAntes, esperaMs, pausa);
      if (!escopo) { await trilhar(page, anotar, `passo ${passo + 1}`, "nada mudou na espera por transição: saio do loop"); return null; } // quem decide é a coleta normal
    }

    // "Continuar": primeiro no modal ativo, depois em qualquer lugar da página (frames na ordem: principal primeiro).
    /** @type {any} */ let frameDoBotao = null;
    let noModal = false;
    /** @type {{ texto: string, desabilitado: boolean } | null} */ let botao = null;
    if (escopo.modal) {
      botao = await escopo.frame.evaluate(marcarContinuar, true).catch(() => null);
      if (botao) { frameDoBotao = escopo.frame; noModal = true; }
    }
    if (!botao) {
      for (const frame of page.frames ? page.frames() : [page]) {
        botao = await frame.evaluate(marcarContinuar, false).catch(() => null);
        if (botao) { frameDoBotao = frame; break; }
      }
    }
    if (!botao) { await trilhar(page, anotar, `passo ${passo + 1}`, "sem botão Continuar: saio do loop"); return null; } // sem "Continuar": segue para o formulário
    await trilhar(page, anotar, `passo ${passo + 1}`, `botão encontrado: "${botao.texto.slice(0, 40)}"${botao.desabilitado ? " (desabilitado)" : ""}`);

    if (noModal) {
      const campos = await frameDoBotao.evaluate(marcarCamposDoModal, true).catch(() => ({ email: false, cpf: false }));
      if (campos.email) {
        if (!email) return { motivo: "e-mail pedido na tela de continuação e sem valor no Perfil", campo: "e-mail" };
        await frameDoBotao.locator('[data-pv-campo="email"]').first().fill(email, { timeout: 5000 }).catch(() => {});
      }
      if (campos.cpf) {
        // Pausa avisando (a etapa imprime a Pendência no terminal), nunca espera para sempre. O CPF não vai para log nem motivo.
        if (!cpf) return { motivo: "CPF pedido na tela de continuação e sem valor configurado (defina APPLY_CPF no .env ou o CPF nos Dados Complementares)", campo: "CPF" };
        await frameDoBotao.locator('[data-pv-campo="cpf"]').first().fill(cpf, { timeout: 5000 }).catch(() => {});
      }
    }

    // O botão pode liberar depois do preenchimento: até 5 s.
    const limite = Date.now() + esperaContinuarMs;
    while (botao.desabilitado && Date.now() < limite) {
      await pausa(250);
      botao = (await frameDoBotao.evaluate(marcarContinuar, noModal).catch(() => null)) || botao;
    }
    if (botao.desabilitado) {
      if (ehTelaDeLogin(page.url())) return { motivo: "login necessário: Continuar não liberou e a Gupy está na tela de login" };
      const faltantes = await frameDoBotao.evaluate(camposFaltantes, noModal).catch(() => []);
      return faltantes.length > 0
        ? { motivo: "Continuar desabilitado: campo faltante", campo: faltantes.join(", ") }
        : { motivo: "Continuar desabilitado: campo faltante ou login" };
    }
    if (FINAL_DE_ENVIO.test(botao.texto)) return { motivo: "botão de envio final recusado", campo: botao.texto.slice(0, 40) }; // dupla checagem: nunca envia por aqui

    const tamanhoAntes = await page.evaluate(() => document.body?.innerText.length || 0).catch(() => 0);
    const modalAntes = escopo.modal;
    const alvo = frameDoBotao.locator('[data-pv-continuar="1"]').first();
    await alvo.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
    try {
      await alvo.click({ timeout: 5000 });
    } catch {
      return { motivo: "não consegui clicar em Continuar" };
    }

    // Mudou algo (URL, texto da página, modal sumiu, iframe saiu)? Se não, para: clicar de novo repetiria o mesmo botão.
    const fim = Date.now() + esperaMs;
    let mudou = false;
    while (!mudou && Date.now() < fim) {
      await pausa(250);
      const agora = await sondarEscopos(page);
      const tamanhoAgora = await page.evaluate(() => document.body?.innerText.length || 0).catch(() => tamanhoAntes);
      mudou = page.url() !== urlAntes || Math.abs(tamanhoAgora - tamanhoAntes) > 20 || (modalAntes && !agora.modal) || Boolean(frameDoBotao.isDetached?.()) || await botaoSumiu(frameDoBotao, '[data-pv-continuar="1"]');
    }
    if (!mudou) { await trilhar(page, anotar, `passo ${passo + 1}`, "cliquei em Continuar e a tela não mudou"); return { motivo: "Continuar clicado e a tela não mudou: sigo daqui você", campo: botao.texto.slice(0, 40) }; }
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  }
  // Passou dos 3 passos: se a tela não é uma etapa pronta, o loop acabou por limite e não por chegar ao formulário.
  await esperarRenderizar(page, esperaMs);
  if (!etapaPronta(await avaliar(page, coletar))) {
    await trilhar(page, anotar, "limite", `${MAX_PASSOS_DE_TRANSICAO} passos de transição esgotados sem chegar a uma etapa pronta`);
    return { motivo: `limite de ${MAX_PASSOS_DE_TRANSICAO} passos de transição sem chegar ao formulário` };
  }
  return null;
}

const MAX_ETAPAS_INTERMEDIARIAS = 4;
/** @param {string} url */
const ehLinkedin = (url) => { try { return /(^|\.)linkedin\.com$/.test(new URL(url).hostname.toLowerCase()); } catch { return false; } };
/** Etapas do cadastro de currículo da Sólides (perfil.vagas.solides.com.br): "Avançar" só troca de etapa, nunca envia a candidatura. @param {string} url */
const ehPerfilDaSolides = (url) => { try { return new URL(url).hostname.toLowerCase() === "perfil.vagas.solides.com.br"; } catch { return false; } };
const MOTIVO_DE_REVISAO = "preenchi as perguntas da empresa: confira e clique em Salvar e continuar (a Gupy não deixa editar depois)";

/** Retrato barato da página para saber se algo mudou depois de um clique: URL + tamanho e começo do texto. @param {any} page */
const assinaturaDaPagina = (page) => page.evaluate(() => {
  const texto = document.body?.innerText || "";
  const titulo = document.querySelector("h1, h2, [role=heading]")?.textContent || "";
  const campos = document.querySelectorAll("input, textarea, select").length;
  return `${location.href}|${texto.length}|${texto.slice(0, 160)}|${texto.slice(-160)}|${titulo.trim()}|${campos}`;
}).catch(() => "");

/** O botão que o motor etiquetou e clicou sumiu do DOM? A SPA da Gupy troca de etapa re-renderizando, às vezes com texto parecido. @param {any} frame @param {string} seletor */
const botaoSumiu = async (frame, seletor) => (await frame.locator(seletor).count().catch(() => 1)) === 0;

/**
 * Clica em "Salvar e continuar" (etapa intermediária, nunca envio): no máximo 4 vezes por candidatura.
 * Para na hora, com a aba aberta, se: o botão não libera em 5 s, o clique não muda URL nem DOM (não repete o clique), ou aparece
 * mensagem de erro (pergunta obrigatória sem regra). Botão de envio final (/enviar candidatura|finalizar|concluir candidatura/) nunca é escolhido.
 * @param {any} page
 * `temCampoEditavel`: a etapa tinha campo editável (o coletar ignora campo travado). Só nesse caso o Pipeline para para conferência antes de salvar;
 * etapa só com campos já salvos e travados (nada a revisar) segue.
 * @param {{ avancos: number, temCampoEditavel?: boolean, esperaMs?: number, esperaBotaoMs?: number, anotar?: (linha: string) => void }} opcoes
 * @returns {Promise<"avancou" | Motivo | null>} null = não há "Salvar e continuar" nesta tela
 */
async function avancarEtapaDaGupy(page, { avancos, temCampoEditavel = true, esperaMs = ESPERA_DE_TRANSICAO_MS, esperaBotaoMs = ESPERA_DO_CONTINUAR_MS, anotar = () => {} }) {
  const pausa = (/** @type {number} */ ms) => (page.waitForTimeout ? page.waitForTimeout(ms) : new Promise((r) => setTimeout(r, ms)));
  /** @type {{ texto: string, desabilitado: boolean } | null} */
  let botao = await page.evaluate(marcarSalvarEContinuar);
  if (!botao) { await trilhar(page, anotar, `etapa ${avancos + 1}`, "nenhum botão Salvar e continuar / Responder agora"); return null; }
  await trilhar(page, anotar, `etapa ${avancos + 1}`, `botão encontrado: "${botao.texto.slice(0, 40)}"${botao.desabilitado ? " (desabilitado)" : ""}`);
  if (avancos >= MAX_ETAPAS_INTERMEDIARIAS) return { motivo: "formulário com mais de 4 etapas: preenchi até aqui, siga você" };
  if (FINAL_DE_ENVIO.test(botao.texto) || /concluir candidatura/i.test(botao.texto)) return { motivo: "botão de envio final recusado", campo: botao.texto.slice(0, 40) };
  // "As respostas não poderão ser editadas depois": salvar não tem volta. Preenche e PARA aqui, com a aba aberta, para a pessoa conferir.
  // ("Responder agora", que só abre as perguntas, passa.)
  if (temCampoEditavel && !/responder agora/i.test(botao.texto) && await page.evaluate((fonte) => new RegExp(fonte, "i").test(document.body?.innerText || ""), AVISO_DE_EDICAO_BLOQUEADA.source).catch(() => false)) return { motivo: MOTIVO_DE_REVISAO };

  const limite = Date.now() + esperaBotaoMs;
  while (botao.desabilitado && Date.now() < limite) {
    await pausa(250);
    botao = (await page.evaluate(marcarSalvarEContinuar)) || botao;
  }
  if (botao.desabilitado) {
    if (ehTelaDeLogin(page.url())) return { motivo: "login necessário: Salvar e continuar não liberou e a Gupy está na tela de login" };
    const faltantes = await page.evaluate(camposFaltantes, false).catch(() => []);
    return { motivo: "Salvar e continuar desabilitado: campo faltante", ...(faltantes.length ? { campo: faltantes.join(", ") } : {}) };
  }

  const antes = await assinaturaDaPagina(page);
  const errosAntes = await page.evaluate(lerErrosDaEtapa).catch(() => []);
  const alvo = page.locator('[data-pv-salvar="1"]').first();
  await alvo.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
  try {
    await alvo.click({ timeout: 5000 });
  } catch {
    return { motivo: "não consegui clicar em Salvar e continuar" };
  }

  const fim = Date.now() + esperaMs;
  let mudou = false;
  while (!mudou && Date.now() < fim) {
    await pausa(250);
    mudou = (await assinaturaDaPagina(page)) !== antes || await botaoSumiu(page, '[data-pv-salvar="1"]');
  }
  if (!mudou) { await trilhar(page, anotar, `etapa ${avancos + 1}`, "cliquei e a página não mudou"); return { motivo: "Salvar e continuar não avançou: a página não mudou depois do clique" }; } // não repete o clique
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});

  const erros = await page.evaluate(lerErrosDaEtapa).catch(() => []);
  if (erros.length > errosAntes.length) return { motivo: "erro depois de Salvar e continuar: pergunta obrigatória sem resposta", campo: String(erros.find((/** @type {string} */ e) => !errosAntes.includes(e)) || erros[0]).slice(0, 80) };
  await trilhar(page, anotar, `etapa ${avancos + 1}`, "avançou");
  return "avancou";
}

/** Trava de CAPTCHA e de login obrigatório (A5, A17). @param {any} coleta @returns {Motivo[] | null} */
function bloqueioDaPagina(coleta) {
  if (coleta.temSenha) return [{ motivo: "login expirado" }]; // A5: nunca tenta logar
  if (coleta.temCaptcha || falaDeCaptcha(coleta.textoVisivel)) return [{ motivo: "captcha ou verificação em duas etapas" }]; // A17
  return null;
}

/**
 * `generico` (link que não é de Portal): em vez de recusar domínio fora da lista, abre a candidatura (botão "Candidatar-se", "Apply"...)
 * e preenche os campos visíveis pelo mesmo Mapeamento. Só CAPTCHA e login obrigatório viram Pendência por aqui; em domínio fora da lista
 * o formulário é preenchido, mas NUNCA enviado (A20 vale para o envio).
 * @param {any} page
 * `portal: "gupy"`: antes de coletar, fecha o banner de cookies e clica no CTA "Candidatar-se" (abrirCandidaturaDaGupy).
 * @param {{ dados: Record<string, string>, cvPath: string | null, enviar: boolean, dryRun: boolean, recibo: { pasta: string, base: string }, dominiosPermitidos: string[], generico?: boolean, perfil?: any, aguardarPessoaMs?: number, portal?: string | null, esperaDoCtaMs?: number, esperaTransicaoMs?: number, esperaContinuarMs?: number, cpf?: string, empresa?: string, cargo?: string, pesquisarSalario?: (vaga: { empresa: string, cargo: string }) => Promise<{ valor: number, fonte: string, detalhe: string } | null>, aoAnotar?: (linha: string) => void }} opcoes
 * @returns {Promise<ResultadoDaPagina>}
 */
async function candidatarNaPagina(page, { dados, cvPath, enviar, dryRun, recibo, dominiosPermitidos, generico = false, perfil = null, aguardarPessoaMs = 0, portal = null, esperaDoCtaMs, esperaTransicaoMs, esperaContinuarMs, cpf = "", empresa = "", cargo = "", pesquisarSalario, aoAnotar }) {
  let preenchidos = 0;
  /** @type {string[]} */ const trilha = [];
  const anotar = (/** @type {string} */ linha) => { trilha.push(linha); aoAnotar?.(linha); };
  const foto = async (/** @type {string} */ sufixo) => {
    try {
      fs.mkdirSync(recibo.pasta, { recursive: true });
      const arquivo = path.join(recibo.pasta, `${recibo.base}-${sufixo}.png`);
      await page.screenshot({ path: arquivo, fullPage: true });
      return arquivo;
    } catch { return null; }
  };
  /** Descrição da tela (títulos, botões, campos, erros; sem valores) ao lado do print: é o que permite entender onde parou. */
  const salvarTela = async (/** @type {string} */ sufixo) => {
    try {
      const tela = await page.evaluate(descreverTela);
      const endereco = new URL(page.url());
      fs.mkdirSync(recibo.pasta, { recursive: true });
      const arquivo = path.join(recibo.pasta, `${recibo.base}-${sufixo}.tela.json`);
      fs.writeFileSync(arquivo, JSON.stringify({ pagina: `${endereco.origin}${endereco.pathname}`, ...tela }, null, 2), "utf8"); // sem query string: pode ter token
      return arquivo;
    } catch { return null; }
  };
  const parar = async (/** @type {Motivo[]} */ motivos) => ({ resultado: /** @type {"pendencia"} */ ("pendencia"), motivos, preenchidos, recibo: await foto("pendencia"), protocolo: null, tela: await salvarTela("pendencia"), trilha });

  if (!generico && !hostPermitido(page.url(), dominiosPermitidos)) return parar([{ motivo: "domínio fora da lista", campo: new URL(page.url()).hostname }]);

  if (portal === "gupy") {
    const pendencia = await abrirCandidaturaDaGupy(page, esperaDoCtaMs ? { esperaMs: esperaDoCtaMs } : {});
    if (pendencia?.jaInscrita) return { resultado: /** @type {"ja_inscrita"} */ ("ja_inscrita"), motivos: [], preenchidos: 0, recibo: await foto("ja-inscrita"), protocolo: null }; // a Gupy diz que já existe candidatura: nada a fazer
    if (pendencia) return parar([pendencia]);
    // "Vamos continuar sua candidatura" (até 3 passos) antes de procurar o formulário principal.
    const naContinuacao = await passarPelaTelaDeContinuacao(page, {
      email: dados.email, cpf: cpf || dados.cpf, anotar,
      ...(esperaTransicaoMs ? { esperaMs: esperaTransicaoMs } : {}), ...(esperaContinuarMs ? { esperaContinuarMs } : {})
    });
    if (naContinuacao) return parar([naContinuacao]);
    await esperarRenderizar(page, esperaTransicaoMs || ESPERA_DE_TRANSICAO_MS); // casca da SPA com spinner: só coleta depois de montar
    // Depois do clique: o motivo real, não um genérico. Login e CAPTCHA primeiro, depois domínio e etapa.
    if (ehTelaDeLogin(page.url())) return parar([{ motivo: "login necessário: a Gupy pediu login depois de Candidatar-se" }]);
    if (!hostPermitido(page.url(), dominiosPermitidos)) return parar([{ motivo: "domínio fora da lista", campo: new URL(page.url()).hostname }]);
  }

  // Vaga que não aceita mais candidaturas (qualquer portal ou site): para na hora, antes de procurar campo ou botão.
  if (vagaEncerrada(await avaliar(page, () => document.body?.innerText || "").catch(() => ""))) return parar([{ motivo: "vaga encerrada" }]);

  let coleta = await avaliar(page, coletar);
  let bloqueio = bloqueioDaPagina(coleta);
  if (bloqueio) return parar(bloqueio);
  if (portal === "gupy" && !coleta.campos.some((/** @type {any} */ c) => c.aparece) && !coleta.botoes.some((/** @type {any} */ b) => ETAPA_INTERMEDIARIA.test(b.texto))) return parar([{ motivo: "etapa da candidatura não mapeada: nenhum campo reconhecido na tela" }]);
  const abriu = generico && !temFormularioDeCandidatura(coleta) && await abrirInicioDaCandidatura(page);
  if (abriu) {
    coleta = await avaliar(page, coletar);
    bloqueio = bloqueioDaPagina(coleta);
    if (bloqueio) return parar(bloqueio);
  } else if (generico && !temFormularioDeCandidatura(coleta) && ehLinkedin(page.url()) && coleta.botoes.some((/** @type {any} */ b) => /candidatura simplificada|easy apply/i.test(limpar(b.texto)))) {
    // A candidatura simplificada abre um fluxo próprio dentro do LinkedIn, que restringe automação nas contas: o clique é da pessoa.
    return parar([{ motivo: "LinkedIn: candidatura simplificada é por sua conta (o LinkedIn restringe automação); a aba fica aberta" }]);
  }

  // Gupy: "Dados adicionais" e outras etapas intermediárias ("Salvar e continuar", no máximo 4). Qualquer outro portal roda esta volta uma vez só.
  let avancos = 0;
  /** @type {{ valor: number, fonte: string, detalhe: string } | null} */ let salarioUsado = null;
  for (;;) {
    // A18/A19/A21: antes de escrever qualquer coisa, olha todos os textos como DADO.
    const textosDosCampos = coleta.campos.flatMap((/** @type {any} */ c) => [...c.textos, c.pergunta, c.rotuloProprio, ...c.opcoes.map((/** @type {any} */ o) => o.texto)]).filter(Boolean);
    const trecho = acharInjecao([...textosDosCampos, coleta.textoFormularios]);
    if (trecho) return parar([{ motivo: "texto suspeito", campo: trecho.slice(0, 80) }]);
    if (pedidoSuspeito(textosDosCampos)) return parar([{ motivo: "pedido suspeito (pagamento ou dado bancário)" }]);

    // Pretensão salarial (pergunta da empresa): média pesquisada para a empresa e o cargo; sem pesquisa, vale o dado do Complementar.
    // Campo já preenchido (pela pessoa ou por uma tentativa anterior) nunca é sobrescrito.
    const campoSalarial = coleta.campos.find((/** @type {any} */ c) => ["text", "textarea", "number", "tel"].includes(c.tipo) && c.aparece && !c.valorAtual.trim() && reconhecerCampo([...c.textos, c.pergunta]) === "pretensaoSalarial");
    let dadosDaEtapa = dados;
    if (campoSalarial && pesquisarSalario) {
      const achado = await pesquisarSalario({ empresa, cargo }).catch(() => null); // sem rede ou sem chave: segue com o dado do Complementar
      if (achado) { dadosDaEtapa = { ...dados, pretensaoSalarial: String(achado.valor) }; salarioUsado = achado; }
    }
    // Cadastro da Sólides: o motor preenche experiências e formações do Perfil, então não anexa o PDF (o "Importe o seu currículo" é opcional e traz formações sem o ano, que ficam em vermelho e travam o Avançar).
    const plano = planejar(coleta, { dados: dadosDaEtapa, temCv: Boolean(cvPath) && !ehPerfilDaSolides(page.url()), ignorarAnexo: ehPerfilDaSolides(page.url()) });
    const feito = await aplicar(page, plano.acoes, cvPath);
    preenchidos += feito.feitos;
    // Cadastro de currículo da Sólides: resumo, experiência, formação, endereço e pretensão (o que o planejador genérico não cobre).
    if (ehPerfilDaSolides(page.url()) && perfil) {
      const extra = await preencherPerfilDaSolides(page, { perfil, dados, anotar, pesquisarSalario, empresa, cargo });
      preenchidos += extra.feitos;
      feito.motivos.push(...extra.motivos);
      let semNivel = habilidadesSemNivel(coleta);
      if (semNivel.length > 0 && aguardarPessoaMs > 0) {
        // O cadastro da Sólides só guarda o que foi digitado quando alguém salva: parar aqui perderia o que já foi preenchido. Espera a pessoa marcar.
        anotar(`Sólides: marque na janela o nível de ${semNivel.length} habilidade(s) (espero até ${Math.round(aguardarPessoaMs / 60000)} min e continuo sozinho).`);
        const fim = Date.now() + aguardarPessoaMs;
        while (semNivel.length > 0 && Date.now() < fim) {
          await page.waitForTimeout(2000);
          coleta = await avaliar(page, coletar);
          semNivel = habilidadesSemNivel(coleta);
        }
      }
      if (semNivel.length > 0) feito.motivos.push({ motivo: "nível de habilidade pedido pela vaga (eliminatório): defina você", campo: semNivel.slice(0, 12).join(", ") });
    }
    // Tela irreversível (aviso de edição bloqueada): o que ficou preenchido e o que ficou em aberto vão para o terminal, para revisão rápida.
    const irreversivel = AVISO_DE_EDICAO_BLOQUEADA.test(String(coleta.textoVisivel || ""));
    for (const pergunta of plano.emAberto) anotar(`deixei em aberto (disponibilidade/horário sem regra no perfil): ${pergunta}`);
    const resumirTela = () => {
      if (!irreversivel) return;
      for (const r of plano.resumo) anotar(`resposta: ${r.pergunta} -> ${r.acao?.respostaFinal || r.resposta || "(preenchido)"}`);
    };
    const motivos = [...plano.motivos, ...feito.motivos];
    if (motivos.length > 0) { resumirTela(); return parar(motivos); } // A14: já preencheu tudo que pôde; A22: com Pendência, nunca envia

    const invalidos = await page.evaluate(camposInvalidos);
    if (invalidos.length > 0) {
      resumirTela();
      // Pergunta de disponibilidade deixada em aberto de propósito: o motivo diz isso, em vez de um "inválido" genérico.
      if (plano.emAberto.length > 0) return parar([{ motivo: "disponibilidade/horário sem regra no perfil: responda você", campo: plano.emAberto.join(", ").slice(0, 120) }]);
      return parar([{ motivo: "campos obrigatórios inválidos", campo: invalidos.slice(0, 8).join(", ") }]);
    }

    if (dryRun) return { resultado: "simulada", motivos: [], preenchidos, recibo: await foto("simulada"), protocolo: null }; // A27: dry-run vence
    if (portal === "gupy" || ehPerfilDaSolides(page.url())) {
      const passo = await avancarEtapaDaGupy(page, { avancos, temCampoEditavel: coleta.campos.some((/** @type {any} */ c) => c.aparece), anotar, esperaMs: esperaTransicaoMs, esperaBotaoMs: esperaContinuarMs });
      if (passo === "avancou") {
        avancos += 1;
        if (ehTelaDeLogin(page.url())) return parar([{ motivo: "login necessário: a Gupy pediu login depois de Salvar e continuar" }]);
        if (!hostPermitido(page.url(), dominiosPermitidos)) return parar([{ motivo: "domínio fora da lista", campo: new URL(page.url()).hostname }]);
        await esperarRenderizar(page, esperaTransicaoMs || ESPERA_DE_TRANSICAO_MS);
        coleta = await avaliar(page, coletar);
        bloqueio = bloqueioDaPagina(coleta);
        if (bloqueio) return parar(bloqueio);
        continue; // próxima etapa: preenche pelo mesmo plano; pergunta obrigatória sem regra vira Pendência na hora
      }
      if (passo) {
        // Valor pesquisado (dado público, não do Complementar) vai junto do aviso: é o que a pessoa precisa conferir antes de salvar.
        if (passo.motivo === MOTIVO_DE_REVISAO) resumirTela();
        if (passo.motivo === MOTIVO_DE_REVISAO && salarioUsado) return parar([{ ...passo, campo: `pretensão salarial R$ ${salarioUsado.valor} (${salarioUsado.fonte === "cache" ? "média pesquisada antes" : "média pesquisada"})` }]);
        return parar([passo]);
      }
    }
    break; // sem etapa intermediária: segue para o envio (que continua dependendo de AUTO_SUBMIT)
  }
  if (!enviar) return parar([{ motivo: "envio desligado (AUTO_SUBMIT=false)" }]); // A22
  if (!hostPermitido(page.url(), dominiosPermitidos)) return parar([{ motivo: "domínio fora da lista: preenchi, confira e envie você", campo: new URL(page.url()).hostname }]); // A20: genérico nunca envia fora da lista

  coleta = await avaliar(page, coletar);
  const candidatos = coleta.botoes.filter((/** @type {any} */ b) => {
    const t = limpar(b.texto);
    return !b.desabilitado && !BOTAO_NEGADO.test(t) && (b.tipo === "submit" || BOTAO_ENVIAR.test(t));
  });
  const doTipoSubmit = candidatos.filter((/** @type {any} */ b) => b.tipo === "submit");
  const escolhido = candidatos.length === 1 ? candidatos[0] : doTipoSubmit.length === 1 ? doTipoSubmit[0] : null;
  if (!escolhido) {
    const emEtapas = coleta.botoes.some((/** @type {any} */ b) => BOTAO_PROXIMA_ETAPA.test(limpar(b.texto)));
    return parar([{ motivo: emEtapas ? "formulário em várias etapas: preenchi esta, siga você" : candidatos.length > 1 ? "mais de um botão de envio" : "botão de envio não encontrado" }]);
  }

  const jaConfirmava = new RegExp(CONFIRMACAO, "i").test(coleta.textoVisivel);
  const urlAntes = page.url();
  await page.locator(`[data-pv-btn="${escolhido.idx}"]`).click({ timeout: 5000 }).catch(() => {});
  const confirmou = await page
    .waitForFunction((fonte) => new RegExp(fonte, "i").test(document.body.innerText), CONFIRMACAO, { timeout: 8000 })
    .then(() => !jaConfirmava)
    .catch(() => false);
  if (!confirmou && !(jaConfirmava && page.url() !== urlAntes)) return parar([{ motivo: "envio não confirmado na tela" }]);

  const texto = await page.evaluate(() => document.body.innerText).catch(() => "");
  const protocolo = /protocolo[:\s#nº°]*([A-Z0-9-]{4,})/i.exec(texto)?.[1] || null;
  return { resultado: "enviada", motivos: [], preenchidos, recibo: await foto("recibo"), protocolo };
}

module.exports = { planejar, aplicar, candidatarNaPagina, nomeDoCampo };
