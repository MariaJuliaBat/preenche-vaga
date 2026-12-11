// Demo pública do Dashboard: a mesma tela de dashboard/public/, mas sem servidor.
// Troca as chamadas à API local por JSONs fictícios (dados/) e deixa os botões inofensivos.
// Nada aqui abre navegador, lê currículo ou envia candidatura: não existe CLI por trás desta página.
"use strict";
(() => {
  const buscarOriginal = window.fetch.bind(window);
  const atrasoMs = typeof window.__DEMO_ATRASO_MS === "number" ? window.__DEMO_ATRASO_MS : 350;
  /** @type {any} */
  let ultimaExecucao = null;

  const json = (/** @type {unknown} */ corpo, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
  const dados = (/** @type {string} */ arquivo) => buscarOriginal(`dados/${arquivo}`).then((r) => r.json());
  const esperar = (/** @type {number} */ ms) => new Promise((ok) => setTimeout(ok, ms));

  window.confirm = () => true; // os botões "perigosos" só chegam aqui; o POST abaixo não executa nada

  const EVENTOS_DO_ASSISTENTE = (/** @type {boolean} */ comAnalise) => [
    { tipo: "ferramenta", estado: "inicio", nome: "consultar_base_pessoal", args: { consulta: "automação e Node.js" } },
    { tipo: "ferramenta", estado: "fim", nome: "consultar_base_pessoal", ok: true },
    { tipo: "ferramenta", estado: "inicio", nome: "analisar_vaga_e_curriculo", args: { vaga: "https://exemplo.test/vaga/1" } },
    { tipo: "ferramenta", estado: "fim", nome: "analisar_vaga_e_curriculo", ok: true },
    { tipo: "texto", texto: "[Resposta de exemplo, pré-gravada: nenhum modelo foi chamado.]\n\n" },
    { tipo: "texto", texto: "A vaga pede Node.js e testes automatizados, e a base da Candidata fictícia tem um projeto com os dois. " },
    { tipo: "texto", texto: "Falta Docker, que a vaga cita e a base não menciona. Vale a pena se candidatar." },
    ...(comAnalise ? [{
      tipo: "analise",
      dados: {
        score: 78,
        resumo: "Boa aderência: a stack principal casa e só uma ferramenta secundária está faltando.",
        pontosFortes: [{ ponto: "Node.js com testes automatizados", evidencia: "Projeto fictício de automação com Node.js e testes" }],
        lacunas: ["Docker"],
        rascunhoResposta: null
      },
      avisos: []
    }] : []),
    { tipo: "fim", ok: true, passos: 2, ferramentas: ["consultar_base_pessoal", "analisar_vaga_e_curriculo"] }
  ];

  function transmitirAssistente(/** @type {boolean} */ comAnalise) {
    const codificador = new TextEncoder();
    const eventos = EVENTOS_DO_ASSISTENTE(comAnalise);
    const corpo = new ReadableStream({
      async start(controle) {
        for (const e of eventos) {
          await esperar(atrasoMs);
          controle.enqueue(codificador.encode(`event: ${e.tipo}\ndata: ${JSON.stringify(e)}\n\n`));
        }
        controle.close();
      }
    });
    return new Response(corpo, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  }

  window.fetch = async (rota, opcoes = {}) => {
    const caminho = String(rota);
    const metodo = String(opcoes.method || "GET").toUpperCase();

    if (metodo === "GET" && caminho === "/api/estado") {
      const estado = await dados("estado.json");
      if (ultimaExecucao) estado.execucao = ultimaExecucao;
      return json(estado);
    }
    if (metodo === "GET" && caminho === "/api/curriculos") return json(await dados("curriculos.json"));
    const log = /^\/api\/auditoria\/(pendencias|pistas|descartes)$/.exec(caminho);
    if (metodo === "GET" && log) return json(await dados(`auditoria-${log[1]}.json`));

    if (metodo === "POST" && caminho === "/api/execucoes") {
      const pedido = JSON.parse(String(opcoes.body || "{}"));
      const agora = new Date().toISOString();
      ultimaExecucao = {
        rodando: false, etapa: String(pedido.etapa || "demo"), dryRun: true, inicio: agora, fim: agora, codigo: 0,
        linhas: [
          `$ npm run pipeline -- --only-${String(pedido.etapa || "demo")} --dry-run`,
          "[demo] Esta é uma demonstração somente leitura, com dados fictícios.",
          "[demo] Nada foi executado: nenhum site foi aberto e nenhuma candidatura foi enviada.",
          "[demo] No computador da candidata, esta mesma tela chama a CLI real, sempre em --dry-run por padrão."
        ]
      };
      return json(ultimaExecucao);
    }
    if (metodo === "POST" && caminho === "/api/assistente") {
      const pedido = JSON.parse(String(opcoes.body || "{}"));
      return transmitirAssistente(pedido.modo === "analise");
    }

    return json({ erro: "Esta rota não existe na demonstração." }, 404); // nunca cai na rede
  };
})();
