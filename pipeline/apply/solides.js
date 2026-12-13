// Cadastro de currículo da Sólides (perfil.vagas.solides.com.br): a candidatura só avança depois que o perfil tem resumo,
// experiência, formação, endereço e pretensão salarial. Este módulo preenche essas etapas a partir do Perfil (Currículo Base)
// e dos Dados Complementares. Nunca inventa fato: sem dado, deixa em aberto e devolve Pendência com o nome do campo.
// Nada aqui clica em "Salvar currículo", "Salvar e revisar" ou envia candidatura: salvar o perfil é da pessoa.
// Os dados pessoais (CEP, número, pretensão) nunca vão para o log nem para o terminal (A23).

const MESES = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
const MAX_EXPERIENCIAS = 3;
const MAX_FORMACOES = 2;

/** @param {string | null | undefined} t */
const sem = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/** Aba do cadastro pela URL (?aba=experiencias); sem parâmetro é a primeira ("sobre"). @param {string} url */
function abaDoPerfil(url) {
  try { return new URL(url).searchParams.get("aba") || "sobre"; } catch { return "sobre"; }
}

/** "Out/2026" → "10/2026"; "Atual" e vazio → null. @param {string | null | undefined} texto */
function mesAno(texto) {
  const m = /^\s*([A-Za-zçÇ]{3})[a-z]*\.?\s*\/\s*(\d{4})\s*$/.exec(String(texto || ""));
  const mes = m ? MESES[/** @type {keyof typeof MESES} */ (sem(m[1]).slice(0, 3))] : undefined;
  return m && mes ? `${String(mes).padStart(2, "0")}/${m[2]}` : null;
}

/**
 * "Out/2026 – Atual" ou "Ago/2026 – Set/2026" → início, fim e se é o cargo atual.
 * @param {string | null | undefined} periodo
 * @returns {{ inicio: string, fim: string | null, atual: boolean } | null} null se o período não tem início legível
 */
function lerPeriodo(periodo) {
  const [ini, fim] = String(periodo || "").split(/\s*[–—-]\s*(?=[A-Za-zÀ-ú])/);
  const inicio = mesAno(ini);
  if (!inicio) return null;
  const atual = /atual|presente|hoje/i.test(String(fim || ""));
  return { inicio, fim: atual ? null : mesAno(fim), atual };
}

/** Nível do curso da Sólides ("Graduação", "Pós Graduação"...) a partir do grau do Perfil; null se não dá para ter certeza. @param {string | null | undefined} grau @param {string | null | undefined} curso */
function nivelDaFormacao(grau, curso) {
  const t = sem(`${grau || ""} ${curso || ""}`);
  if (/mba/.test(t)) return "MBA";
  if (/doutorado/.test(t)) return "Doutorado";
  if (/mestrado/.test(t)) return "Mestrado";
  if (/especializacao|pos[- ]?graduacao|pos graduacao/.test(t)) return "Pós Graduação";
  if (/tecnologo/.test(t)) return "Tecnólogo";
  if (/licenciatura|bacharelado|graduacao/.test(t)) return "Graduação";
  if (/tecnico/.test(t)) return "Ensino Técnico";
  return null;
}

/** Resumo profissional só com fatos do Perfil (formação e habilidades técnicas). @param {any} perfil @returns {string} */
function montarResumo(perfil) {
  const f = (perfil.formacao || []).find((/** @type {any} */ x) => x.curso && x.instituicao);
  const tecnicas = (perfil.habilidades?.tecnicas || []).slice(0, 8);
  const partes = [
    f ? `${f.grau ? `${f.grau} em ` : "Formação em "}${f.curso} (${f.instituicao}).` : "",
    tecnicas.length ? `Conhecimentos em ${tecnicas.join(", ")}.` : ""
  ];
  return partes.filter(Boolean).join(" ");
}

/** @param {any} perfil */
function experienciasParaSolides(perfil) {
  return (perfil.experiencias || [])
    .filter((/** @type {any} */ e) => e.tipo !== "projeto" && e.titulo && e.organizacao)
    .map((/** @type {any} */ e) => ({ e, periodo: lerPeriodo(e.periodo) }))
    .filter((/** @type {any} */ x) => x.periodo)
    .slice(0, MAX_EXPERIENCIAS)
    .map((/** @type {any} */ { e, periodo }) => ({
      cargo: String(e.titulo).slice(0, 80),
      empresa: String(e.organizacao).split(" - ")[0].trim().slice(0, 80),
      inicio: periodo.inicio, fim: periodo.fim, atual: periodo.atual,
      descricao: (e.descricao || []).join(" ").slice(0, 900)
    }));
}

/** @param {any} perfil */
function formacoesParaSolides(perfil) {
  return (perfil.formacao || [])
    .filter((/** @type {any} */ f) => f.curso && f.instituicao)
    .slice(0, MAX_FORMACOES)
    .map((/** @type {any} */ f) => ({
      curso: String(f.curso).slice(0, 80), instituicao: String(f.instituicao).slice(0, 80),
      nivel: nivelDaFormacao(f.grau, f.curso),
      ano: /(\d{4})/.exec(String(f.previsaoConclusao || f.status || ""))?.[1] || ""
    }));
}

/**
 * Habilidades da vaga que pedem um NÍVEL (Nenhum/Básico/Intermediário/Avançado) e ainda estão sem resposta. O Perfil não tem nível por
 * habilidade e a Sólides trata a resposta como eliminatória: escolher um nível seria inventar um fato, então só a pessoa responde.
 * @param {any} coleta resultado de coletar() @returns {string[]} nomes das habilidades sem resposta
 */
const NIVEIS_DA_SOLIDES = ["nenhum", "basico", "intermediario", "avancado"];
function habilidadesSemNivel(coleta) {
  /** @type {Map<string, { nome: string, textos: string[], marcado: boolean }>} */ const grupos = new Map();
  for (const c of coleta.campos || []) {
    if (c.tipo !== "radio" || !c.aparece) continue;
    const g = grupos.get(c.grupo) || { nome: String(c.pergunta || "").trim(), textos: [], marcado: false };
    // Na página real da Sólides o rótulo próprio do radio vem como "0".."3" (o valor) e o texto do nível ("Nenhum"…"Avançado") vem em c.textos.
    g.textos.push(sem(c.rotuloProprio), ...(c.textos || []).map(sem));
    g.marcado = g.marcado || Boolean(c.marcado);
    grupos.set(c.grupo, g);
  }
  return [...grupos.values()]
    .filter((g) => !g.marcado && g.textos.includes("nenhum") && g.textos.includes("avancado"))
    .map((g, i) => (g.nome && !NIVEIS_DA_SOLIDES.includes(sem(g.nome)) ? g.nome : `habilidade ${i + 1}`)); // na página real o "nome" do grupo vem como o último nível (Avançado), então vira "habilidade N"
}

/** Valor em reais como a Sólides pede: "R$ 1.500,00". @param {string} texto @returns {string | null} */
function reais(texto) {
  const n = Number.parseFloat(String(texto).replace(/[^\d,.]/g, "").replace(/\.(?=\d{3}\b)/g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? `R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : null;
}

/** Preenche um campo pelo atributo name. Campo com máscara reescreve o texto: se o valor não ficar, digita só os dígitos. @param {any} page @param {string} name @param {string} valor */
async function preencher(page, name, valor) {
  const campo = page.locator(`[name="${name}"]`).first();
  await campo.fill(valor, { timeout: 5000 });
  const digitos = (/** @type {string} */ t) => t.replace(/\D/g, "");
  const ficou = await campo.inputValue();
  if (ficou !== valor && digitos(ficou) !== digitos(valor)) {
    await campo.fill("");
    await campo.pressSequentially(digitos(valor), { delay: 40 });
  }
}

/** Marca um checkbox estilizado (o <input> fica escondido atrás do desenho): clica no próprio elemento e confere. @param {any} page @param {string} name */
async function marcar(page, name) {
  const caixa = page.locator(`[name="${name}"]`).first();
  if (!(await caixa.isChecked())) await caixa.evaluate((/** @type {any} */ el) => el.click());
  if (!(await caixa.isChecked())) throw new Error("checkbox não marcou");
}

/** @param {any} page */
const textoDaPagina = async (page) => sem(await page.locator("body").innerText({ timeout: 3000 }).catch(() => ""));

/**
 * Abre o cartão "Adicionar ...", preenche o modal e salva só o ITEM (não o currículo). Se o modal não fecha (campo recusado), cancela.
 * @param {any} page @param {string} abrir @param {string} campoDoModal name de um campo do modal @param {string} salvar texto do botão do modal @param {(p: any) => Promise<void>} preencherModal
 * @returns {Promise<boolean>} true se o item foi salvo
 */
async function adicionarItem(page, abrir, campoDoModal, salvar, preencherModal) {
  const campo = page.locator(`[name="${campoDoModal}"]`).first();
  let fechou = false;
  try {
    await page.getByText(abrir, { exact: true }).first().click({ timeout: 5000 });
    await campo.waitFor({ state: "visible", timeout: 6000 });
    await preencherModal(page);
    await page.getByRole("button", { name: salvar, exact: true }).first().click({ timeout: 5000 });
    fechou = await campo.waitFor({ state: "detached", timeout: 8000 }).then(() => true).catch(() => false);
  } finally {
    // Qualquer falha (campo recusado, checkbox, botão) deixa a página limpa: um modal aberto bloquearia os próximos itens.
    if (!fechou && await campo.count().catch(() => 0)) await page.getByRole("button", { name: "Cancelar" }).last().click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout?.(600);
  }
  return fechou;
}

/** Aba "Suas experiências": resumo profissional, experiências e formações do Perfil (as que a página ainda não mostra). @param {any} page @param {{ perfil: any, anotar: (l: string) => void }} ctx */
async function etapaDeExperiencias(page, { perfil, anotar }) {
  /** @type {{ motivo: string, campo?: string }[]} */ const motivos = [];
  let feitos = 0;

  const resumo = page.locator('[name="experiences.about"]').first();
  if (await resumo.count() && !(await resumo.inputValue()).trim()) {
    const texto = montarResumo(perfil);
    if (texto) { await resumo.fill(texto, { timeout: 5000 }); feitos += 1; anotar("Sólides: resumo profissional preenchido"); }
    else motivos.push({ motivo: "campo obrigatório sem dado", campo: "Resumo profissional" });
  }

  const experiencias = experienciasParaSolides(perfil);
  if (experiencias.length === 0) motivos.push({ motivo: "campo obrigatório sem dado", campo: "Experiência profissional (sem experiência com período no Perfil)" });
  for (const x of experiencias) {
    if ((await textoDaPagina(page)).includes(sem(x.cargo)) && (await textoDaPagina(page)).includes(sem(x.empresa).slice(0, 15))) continue; // já está no cadastro
    const salvou = await adicionarItem(page, "Adicionar experiência", "experiences.professionalAdd.occupation", "Salvar experiência", async (p) => {
      await preencher(p, "experiences.professionalAdd.occupation", x.cargo);
      await preencher(p, "experiences.professionalAdd.company", x.empresa);
      await preencher(p, "experiences.professionalAdd.startDate", x.inicio);
      if (x.atual) await marcar(p, "experiences.professionalAdd.current");
      else if (x.fim) await preencher(p, "experiences.professionalAdd.endDate", x.fim);
      if (x.descricao) await preencher(p, "experiences.professionalAdd.description", x.descricao);
    }).catch(() => false);
    if (salvou) { feitos += 1; anotar(`Sólides: experiência adicionada (${x.cargo})`); }
    else motivos.push({ motivo: "não consegui adicionar a experiência", campo: x.cargo });
  }

  const formacoes = formacoesParaSolides(perfil);
  if (formacoes.length === 0) motivos.push({ motivo: "campo obrigatório sem dado", campo: "Formação acadêmica (sem curso e instituição no Perfil)" });
  for (const f of formacoes) {
    if ((await textoDaPagina(page)).includes(sem(f.curso)) && (await textoDaPagina(page)).includes(sem(f.instituicao))) continue;
    const salvou = await adicionarItem(page, "Adicionar formação", "experiences.courseAdd.course", "Salvar formação", async (p) => {
      await preencher(p, "experiences.courseAdd.course", f.curso);
      await preencher(p, "experiences.courseAdd.college", f.instituicao);
      if (f.nivel) await p.locator('[name="experiences.courseAdd.level"]').first().selectOption({ label: f.nivel }, { timeout: 3000 });
      if (f.ano) await preencher(p, "experiences.courseAdd.endDate", f.ano);
    }).catch(() => false);
    if (salvou) { feitos += 1; anotar(`Sólides: formação adicionada (${f.curso})`); }
    else motivos.push({ motivo: "não consegui adicionar a formação", campo: f.curso });
  }
  return { feitos, motivos };
}

/**
 * Aba "Outras informações": endereço pelo CEP (a Sólides completa estado, cidade, bairro e rua), número, complemento e pretensão salarial.
 * Sem CEP nos Dados Complementares vira Pendência com o nome do campo (nunca chuta endereço).
 * @param {any} page @param {{ dados: Record<string, string>, anotar: (l: string) => void, pesquisarSalario?: (v: { empresa: string, cargo: string }) => Promise<{ valor: number } | null>, empresa?: string, cargo?: string }} ctx
 */
async function etapaDeOutrasInformacoes(page, { dados, anotar, pesquisarSalario, empresa = "", cargo = "" }) {
  /** @type {{ motivo: string, campo?: string }[]} */ const motivos = [];
  let feitos = 0;
  const vazio = async (/** @type {string} */ name) => (await page.locator(`[name="${name}"]`).count()) > 0 && !(await page.locator(`[name="${name}"]`).first().inputValue()).trim();

  if (await vazio("other.zipCode")) {
    if (dados.cep) {
      await preencher(page, "other.zipCode", dados.cep);
      await page.locator('[name="other.street"]').first().evaluate((/** @type {any} */ el) => new Promise((resolve) => { // espera o CEP completar a rua (até 7 s)
        const fim = Date.now() + 7000;
        const t = setInterval(() => { if (el.value || Date.now() > fim) { clearInterval(t); resolve(undefined); } }, 250);
      })).catch(() => {});
      feitos += 1; anotar("Sólides: endereço preenchido pelo CEP");
    } else motivos.push({ motivo: "campo obrigatório sem dado", campo: "CEP (acrescente \"cep\" em secrets/dados-complementares.json)" });
  }
  // A Sólides completa estado, bairro e rua pelo CEP, mas deixa a cidade em "Selecione...": escolhe a cidade que já está nos dados da pessoa (nunca chuta).
  const cidadeSelect = page.locator('select[name="other.city"]').first();
  if (await cidadeSelect.count() && !(await cidadeSelect.inputValue())) {
    const cidade = String(dados.cidade || "").trim();
    if (!cidade) motivos.push({ motivo: "campo obrigatório sem dado", campo: "Cidade" });
    else {
      // A lista de cidades demora a chegar (antes vem só "Sem opções"): espera aparecer a cidade da pessoa, até 6 s.
      await page.waitForFunction((/** @type {string} */ alvo) => {
        const norm = (/** @type {string} */ x) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
        const sel = /** @type {any} */ (globalThis).document.querySelector('select[name="other.city"]');
        return Boolean(sel && [...sel.options].some((/** @type {any} */ op) => norm(op.text) === norm(alvo)));
      }, cidade, { timeout: 6000 }).catch(() => {});
      const valorDaOpcao = await cidadeSelect.evaluate((/** @type {any} */ el, /** @type {string} */ alvo) => {
        const norm = (/** @type {string} */ x) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
        const achada = [...el.options].find((/** @type {any} */ op) => norm(op.text) === norm(alvo));
        return achada ? achada.value : null;
      }, cidade);
      if (valorDaOpcao !== null) { await cidadeSelect.selectOption(valorDaOpcao, { timeout: 3000 }); feitos += 1; anotar(`Sólides: cidade escolhida (${cidade})`); }
      else motivos.push({ motivo: "cidade não encontrada na lista da Sólides", campo: cidade });
    }
  }
  if (dados.numero && await vazio("other.number")) { await preencher(page, "other.number", dados.numero); feitos += 1; }
  if (dados.complemento && await vazio("other.complement")) { await preencher(page, "other.complement", dados.complemento); feitos += 1; }

  // O campo de pretensão vem com a máscara "R$ " já escrita: sem nenhum dígito, está vazio.
  const salarioSemDigito = (await page.locator('[name="other.salaryExpectation"]').count()) > 0 && !/\d/.test(await page.locator('[name="other.salaryExpectation"]').first().inputValue());
  if (salarioSemDigito) {
    let valor = dados.pretensaoSalarial ? reais(dados.pretensaoSalarial) : null;
    if (!valor && pesquisarSalario) { const achado = await pesquisarSalario({ empresa, cargo }).catch(() => null); if (achado) valor = reais(String(achado.valor)); }
    if (valor) { await preencher(page, "other.salaryExpectation", valor); feitos += 1; anotar("Sólides: pretensão salarial preenchida"); }
    else motivos.push({ motivo: "campo obrigatório sem dado", campo: "Pretensão salarial" });
  }
  return { feitos, motivos };
}

/**
 * Preenche o que o cadastro da Sólides pede na aba atual, além dos campos simples que o planejador genérico já cobre.
 * @param {any} page
 * @param {{ perfil: any, dados: Record<string, string>, anotar?: (l: string) => void, pesquisarSalario?: any, empresa?: string, cargo?: string }} ctx
 * @returns {Promise<{ feitos: number, motivos: { motivo: string, campo?: string }[] }>}
 */
async function preencherPerfilDaSolides(page, { perfil, dados, anotar = () => {}, pesquisarSalario, empresa, cargo }) {
  const aba = abaDoPerfil(page.url());
  try {
    if (aba === "experiencias") return await etapaDeExperiencias(page, { perfil, anotar });
    if (aba === "outras-informacoes") return await etapaDeOutrasInformacoes(page, { dados, anotar, pesquisarSalario, empresa, cargo });
  } catch {
    return { feitos: 0, motivos: [{ motivo: "erro ao preencher o cadastro da Sólides", campo: aba }] };
  }
  return { feitos: 0, motivos: [] };
}

module.exports = { habilidadesSemNivel, preencherPerfilDaSolides, abaDoPerfil, mesAno, lerPeriodo, nivelDaFormacao, montarResumo, experienciasParaSolides, formacoesParaSolides, reais };
