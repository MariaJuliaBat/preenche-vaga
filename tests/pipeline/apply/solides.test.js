// Cadastro de currículo da Sólides: funções puras e uma página falsa com os mesmos nomes de campo e modais. Só dados fictícios.
const test = require("node:test");
const assert = require("node:assert");
const { habilidadesSemNivel, mesAno, lerPeriodo, nivelDaFormacao, montarResumo, experienciasParaSolides, formacoesParaSolides, reais, abaDoPerfil, preencherPerfilDaSolides } = require("../../../pipeline/apply/solides");
const { navegadorDisponivel } = require("../../../pipeline/curriculo/pdf");

const PERFIL = {
  identificacao: { nome: "Ana Souza", email: "ana@exemplo.com", telefone: "(11) 99999-0000", cidade: "Brasília", estado: "DF", regiaoAdministrativa: null, linkedin: null, github: null, portfolio: null },
  formacao: [
    { instituicao: "Universidade Exemplo", curso: "Ciência da Computação", grau: "Bacharelado", sigla: null, status: null, previsaoConclusao: "Dez/2029" },
    { instituicao: null, curso: null, grau: null, sigla: null, status: "Concluído", previsaoConclusao: null }
  ],
  experiencias: [
    { tipo: "experiencia", titulo: "Estagiária de TI", organizacao: "Empresa Exemplo - Brasília", periodo: "Out/2026 – Atual", descricao: ["Suporte a usuários.", "Automação de rotinas."], tecnologias: [], links: [] },
    { tipo: "experiencia", titulo: "Assistente", organizacao: "Outra Empresa", periodo: "Ago/2026 – Set/2026", descricao: [], tecnologias: [], links: [] },
    { tipo: "projeto", titulo: "Projeto X", organizacao: "Pessoal", periodo: null, descricao: [], tecnologias: [], links: [] }
  ],
  voluntariado: [],
  habilidades: { tecnicas: ["JavaScript", "Python", "SQL"], ferramentas: [], idiomas: [] }
};

test("mesAno e lerPeriodo: 'Out/2026 – Atual' e intervalos; texto ilegível vira null", () => {
  assert.strictEqual(mesAno("Out/2026"), "10/2026");
  assert.strictEqual(mesAno("Mai/2026"), "05/2026");
  assert.strictEqual(mesAno("Atual"), null);
  assert.deepStrictEqual(lerPeriodo("Out/2026 – Atual"), { inicio: "10/2026", fim: null, atual: true });
  assert.deepStrictEqual(lerPeriodo("Ago/2026 – Set/2026"), { inicio: "08/2026", fim: "09/2026", atual: false });
  assert.strictEqual(lerPeriodo(null), null);
  assert.strictEqual(lerPeriodo("sem data"), null);
});

test("nivelDaFormacao mapeia o grau para as opções da Sólides e não chuta o que não conhece", () => {
  assert.strictEqual(nivelDaFormacao("Bacharelado", "Ciência da Computação"), "Graduação");
  assert.strictEqual(nivelDaFormacao("Licenciatura", ""), "Graduação");
  assert.strictEqual(nivelDaFormacao("Especialização", ""), "Pós Graduação");
  assert.strictEqual(nivelDaFormacao("Tecnólogo", "ADS"), "Tecnólogo");
  assert.strictEqual(nivelDaFormacao("", "Algo"), null);
});

test("resumo, experiências e formações vêm só do Perfil (sem item incompleto nem projeto)", () => {
  assert.match(montarResumo(PERFIL), /Ciência da Computação \(Universidade Exemplo\)\. Conhecimentos em JavaScript, Python, SQL\./);
  const exp = experienciasParaSolides(PERFIL);
  assert.deepStrictEqual(exp.map((e) => [e.cargo, e.empresa, e.inicio, e.fim, e.atual]), [["Estagiária de TI", "Empresa Exemplo", "10/2026", null, true], ["Assistente", "Outra Empresa", "08/2026", "09/2026", false]]);
  assert.strictEqual(exp[0].descricao, "Suporte a usuários. Automação de rotinas.");
  assert.deepStrictEqual(formacoesParaSolides(PERFIL), [{ curso: "Ciência da Computação", instituicao: "Universidade Exemplo", nivel: "Graduação", ano: "2029" }]);
  assert.strictEqual(montarResumo({ formacao: [], habilidades: { tecnicas: [] } }), ""); // sem fato, sem resumo
});

test("reais e abaDoPerfil", () => {
  assert.strictEqual(reais("1500"), "R$ 1.500,00");
  assert.strictEqual(reais("R$ 2.300,50"), "R$ 2.300,50");
  assert.strictEqual(reais("a combinar"), null);
  assert.strictEqual(abaDoPerfil("https://perfil.vagas.solides.com.br/curriculo?aba=experiencias"), "experiencias");
  assert.strictEqual(abaDoPerfil("https://perfil.vagas.solides.com.br/curriculo"), "sobre");
});

const PAGINA_EXPERIENCIAS = `<body><h1>Experiências</h1>
  <textarea name="experiences.about" placeholder="Faça um breve resumo"></textarea>
  <div id="lista"></div>
  <h2 id="aexp">Adicionar experiência</h2><h2 id="aform">Adicionar formação</h2>
  <div id="modal"></div>
  <script>
    const m = document.getElementById("modal"), lista = document.getElementById("lista");
    window.__itens = [];
    function abrir(html, salvar, tipo) {
      m.innerHTML = '<div role="dialog">' + html + '<button type="button" id="cancelar">Cancelar</button><button type="button" id="salvar">' + salvar + '</button></div>';
      document.getElementById("cancelar").onclick = () => { m.innerHTML = ""; };
      document.getElementById("salvar").onclick = () => {
        const d = Object.fromEntries([...m.querySelectorAll("[name]")].map((e) => [e.name.split(".").pop(), e.type === "checkbox" ? e.checked : e.value]));
        window.__itens.push({ tipo, ...d }); lista.insertAdjacentHTML("beforeend", "<p>" + (d.occupation || d.course) + " " + (d.company || d.college) + "</p>"); m.innerHTML = "";
      };
    }
    document.getElementById("aexp").onclick = () => abrir('<input name="experiences.professionalAdd.occupation"><input name="experiences.professionalAdd.company"><input name="experiences.professionalAdd.startDate"><input name="experiences.professionalAdd.endDate"><input type="checkbox" name="experiences.professionalAdd.current" style="display:none"><span>Ainda trabalho aqui</span><textarea name="experiences.professionalAdd.description"></textarea>', "Salvar experiência", "exp");
    document.getElementById("aform").onclick = () => abrir('<input name="experiences.courseAdd.course"><input name="experiences.courseAdd.college"><select name="experiences.courseAdd.level"><option value="">Nível do curso</option><option value="g">Graduação</option><option value="p">Pós Graduação</option></select><input name="experiences.courseAdd.endDate">', "Salvar formação", "form");
  </script></body>`;

test("Sólides: item recusado não deixa o modal aberto e os próximos itens seguem", async (t) => {
  if (!(await navegadorDisponivel())) return t.skip("sem Chrome ou Edge");
  // O botão "Salvar experiência" não fecha o modal (a página recusou); o motor cancela e a formação, que é outro cartão, ainda entra.
  const html = PAGINA_EXPERIENCIAS.replace('document.getElementById("salvar").onclick = () => {', 'document.getElementById("salvar").onclick = () => { if (tipo === "exp") return;');
  await comPaginaSolides(html, "https://perfil.vagas.solides.com.br/curriculo?aba=experiencias", async (pagina) => {
    const r = await preencherPerfilDaSolides(pagina, { perfil: PERFIL, dados: {} });
    assert.deepStrictEqual(r.motivos.map((m) => m.motivo), ["não consegui adicionar a experiência", "não consegui adicionar a experiência"]);
    assert.deepStrictEqual((await pagina.evaluate(() => globalThis.__itens)).map((i) => i.tipo), ["form"]);
    assert.strictEqual(await pagina.locator("[role=dialog]").count(), 0); // nenhum modal ficou aberto
  });
});

const PAGINA_OUTRAS = `<body><input name="other.zipCode"><input name="other.street"><input name="other.number"><input name="other.complement"><input name="other.salaryExpectation">
  <script>document.querySelector('[name="other.zipCode"]').addEventListener("input", (e) => { if (e.target.value.replace(/\\D/g, "").length === 8) setTimeout(() => { document.querySelector('[name="other.street"]').value = "Rua Exemplo"; }, 300); });</script></body>`;

async function comPaginaSolides(rotas, url, corpo) {
  const { chromium } = require("playwright-core");
  let navegador;
  for (const channel of ["chrome", "msedge"]) { try { navegador = await chromium.launch({ channel }); break; } catch { /* próximo */ } }
  try {
    const pagina = await navegador.newPage();
    await pagina.route("https://perfil.vagas.solides.com.br/**", (rota) => rota.fulfill({ contentType: "text/html; charset=utf-8", body: rotas }));
    await pagina.goto(url);
    await corpo(pagina);
  } finally { await navegador.close(); }
}

test("Sólides, aba experiências: preenche o resumo, adiciona experiências e formação pelos modais e não duplica numa 2ª passada", async (t) => {
  if (!(await navegadorDisponivel())) return t.skip("sem Chrome ou Edge");
  await comPaginaSolides(PAGINA_EXPERIENCIAS, "https://perfil.vagas.solides.com.br/curriculo?aba=experiencias", async (pagina) => {
    const r = await preencherPerfilDaSolides(pagina, { perfil: PERFIL, dados: {} });
    assert.deepStrictEqual(r.motivos, []);
    assert.strictEqual(r.feitos, 4); // resumo + 2 experiências + 1 formação
    assert.match(await pagina.locator('[name="experiences.about"]').inputValue(), /Conhecimentos em JavaScript/);
    const itens = await pagina.evaluate(() => globalThis.__itens);
    assert.deepStrictEqual(itens.map((i) => i.tipo), ["exp", "exp", "form"]);
    assert.deepStrictEqual([itens[0].occupation, itens[0].company, itens[0].startDate, itens[0].current], ["Estagiária de TI", "Empresa Exemplo", "10/2026", true]);
    assert.deepStrictEqual([itens[1].endDate, itens[1].current], ["09/2026", false]);
    assert.deepStrictEqual([itens[2].course, itens[2].college, itens[2].level, itens[2].endDate], ["Ciência da Computação", "Universidade Exemplo", "g", "2029"]);
    const de_novo = await preencherPerfilDaSolides(pagina, { perfil: PERFIL, dados: {} });
    assert.strictEqual(de_novo.feitos, 0); // já está no cadastro
    assert.strictEqual((await pagina.evaluate(() => globalThis.__itens)).length, 3);
  });
});

test("Sólides, aba outras informações: CEP completa a rua e o número entra; a pretensão salarial NUNCA é preenchida; sem CEP vira Pendência (nunca chuta endereço)", async (t) => {
  if (!(await navegadorDisponivel())) return t.skip("sem Chrome ou Edge");
  await comPaginaSolides(PAGINA_OUTRAS, "https://perfil.vagas.solides.com.br/curriculo?aba=outras-informacoes", async (pagina) => {
    const r = await preencherPerfilDaSolides(pagina, { perfil: PERFIL, dados: { cep: "70000-000", numero: "85", pretensaoSalarial: "1500" } });
    assert.deepStrictEqual(r.motivos, []);
    assert.strictEqual(await pagina.locator('[name="other.street"]').inputValue(), "Rua Exemplo");
    assert.strictEqual(await pagina.locator('[name="other.number"]').inputValue(), "85");
    assert.strictEqual(await pagina.locator('[name="other.salaryExpectation"]').inputValue(), ""); // mesmo com dado no Complementar: decisão da pessoa
  });
  await comPaginaSolides(PAGINA_OUTRAS, "https://perfil.vagas.solides.com.br/curriculo?aba=outras-informacoes", async (pagina) => {
    const r = await preencherPerfilDaSolides(pagina, { perfil: PERFIL, dados: {} });
    assert.deepStrictEqual(r.motivos.map((m) => m.campo?.split(" ")[0]), ["CEP"]); // pretensão em branco não é motivo do robô: a checagem de campos obrigatórios decide
    assert.strictEqual(await pagina.locator('[name="other.street"]').inputValue(), "");
  });
});

test("habilidades com nível (Nenhum…Avançado) sem resposta viram lista para a pessoa; o motor não escolhe nível", () => {
  const radio = (grupo, pergunta, rotulo, marcado = false) => ({ tipo: "radio", aparece: true, grupo, pergunta, rotuloProprio: rotulo, marcado });
  const niveis = (grupo, pergunta, marcado = null) => ["Nenhum", "Básico", "Intermediário", "Avançado"].map((r) => radio(grupo, pergunta, r, r === marcado));
  const coleta = { campos: [...niveis("a", "Python"), ...niveis("b", "Comunicação", "Básico"), ...niveis("c", "Programação"), radio("sim", "Possui deficiência?", "Sim"), radio("sim", "Possui deficiência?", "Não")] };
  assert.deepStrictEqual(habilidadesSemNivel(coleta), ["Python", "Programação"]); // a já respondida e a pergunta sem níveis ficam de fora
  assert.deepStrictEqual(habilidadesSemNivel({ campos: [] }), []);
});

test("habilidades: no formato real da Sólides (rótulo próprio \"0\"..\"3\", nível em textos) também aparecem como sem resposta", () => {
  const real = (grupo, i, marcado = false) => ({ tipo: "radio", aparece: true, grupo, pergunta: "Avançado", rotuloProprio: String(i), textos: ["", ["Nenhum", "Básico", "Intermediário", "Avançado"][i], grupo], marcado });
  const grupoReal = (grupo, marcadoEm = -1) => [0, 1, 2, 3].map((i) => real(grupo, i, i === marcadoEm));
  const coleta = { campos: [...grupoReal("skills.0.level"), ...grupoReal("skills.1.level", 2), ...grupoReal("skills.2.level")] };
  assert.deepStrictEqual(habilidadesSemNivel(coleta), ["habilidade 1", "habilidade 2"]); // a do meio já tem resposta
});

test("Sólides, aba outras informações: a pretensão (máscara \"R$ \") fica em branco e a cidade (que o CEP não completa) vem dos dados da pessoa", async (t) => {
  if (!(await navegadorDisponivel())) return t.skip("sem Chrome ou Edge");
  const html = `<body><input name="other.zipCode" value="70000-000"><input name="other.street" value="Rua Exemplo"><input name="other.salaryExpectation" value="R$ ">
    <select name="other.city"><option value="">Selecione...</option><option value="1">Brasília</option><option value="2">Taguatinga</option></select></body>`;
  await comPaginaSolides(html, "https://perfil.vagas.solides.com.br/curriculo?aba=outras-informacoes", async (pagina) => {
    const r = await preencherPerfilDaSolides(pagina, { perfil: PERFIL, dados: { cidade: "Brasilia", pretensaoSalarial: "1500" } });
    assert.deepStrictEqual(r.motivos, []);
    assert.strictEqual(await pagina.locator('[name="other.salaryExpectation"]').inputValue(), "R$ "); // nunca preenchida pelo robô
    assert.strictEqual(await pagina.locator('[name="other.city"]').inputValue(), "1"); // "Brasilia" sem acento acha "Brasília"
    const sem_cidade = await preencherPerfilDaSolides(pagina, { perfil: PERFIL, dados: {} });
    assert.deepStrictEqual(sem_cidade.motivos, []); // já preenchidos: nada a refazer
  });
});
