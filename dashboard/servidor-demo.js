#!/usr/bin/env node
// Demo hospedada do Dashboard: o front REAL (dashboard/public/) servido por um backend Node próprio, 100% com dados fictícios
// (demo-publica/dados/). Somente leitura: não existe CLI, navegador, currículo, planilha nem chave de LLM por trás.
// O Assistente IA responde com eventos pré-gravados (nenhum modelo é chamado), então ninguém gasta cota de ninguém.
//   node dashboard/servidor-demo.js        → http://0.0.0.0:$PORT (padrão 4173)
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { pdfSimples } = require("../scripts/gerar-demo");

const PUBLICO = path.join(__dirname, "public");
const DADOS = path.join(__dirname, "..", "demo-publica", "dados");
const ESTATICOS = Object.freeze({
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/estilo.css": ["estilo.css", "text/css; charset=utf-8"]
});
const CABECALHOS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const LIMITE_DO_CORPO = 10000;

/** @param {string} arquivo */
const dados = (arquivo) => JSON.parse(fs.readFileSync(path.join(DADOS, arquivo), "utf8"));

/** @param {http.ServerResponse} res @param {number} status @param {unknown} corpo */
function json(res, status, corpo) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", ...CABECALHOS });
  res.end(JSON.stringify(corpo));
}

/** @param {boolean} comAnalise */
function eventosDoAssistente(comAnalise) {
  return [
    { tipo: "ferramenta", estado: "inicio", nome: "consultar_base_pessoal", args: { consulta: "automação e Node.js" } },
    { tipo: "ferramenta", estado: "fim", nome: "consultar_base_pessoal", ok: true },
    { tipo: "ferramenta", estado: "inicio", nome: "analisar_vaga_e_curriculo", args: { vaga: "https://exemplo.test/vaga/1" } },
    { tipo: "ferramenta", estado: "fim", nome: "analisar_vaga_e_curriculo", ok: true },
    { tipo: "texto", texto: "[Resposta de exemplo, pré-gravada: nenhum modelo foi chamado.]\n\n" },
    { tipo: "texto", texto: "A vaga pede Node.js e testes automatizados, e a base da Candidata fictícia tem um projeto com os dois. Falta Docker, que a vaga cita e a base não menciona. Vale a pena se candidatar." },
    ...(comAnalise ? [{ tipo: "analise", avisos: [], dados: { score: 78, resumo: "Boa aderência: a stack principal casa e só uma ferramenta secundária está faltando.", pontosFortes: [{ ponto: "Node.js com testes automatizados", evidencia: "Projeto fictício de automação com Node.js e testes" }], lacunas: ["Docker"], rascunhoResposta: null } }] : []),
    { tipo: "fim", ok: true, passos: 2, ferramentas: ["consultar_base_pessoal", "analisar_vaga_e_curriculo"] }
  ];
}

/** @param {http.IncomingMessage} req @returns {Promise<any>} */
function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    let texto = "";
    req.on("data", (p) => { texto += p; if (texto.length > LIMITE_DO_CORPO) { reject(new Error("Corpo grande demais.")); req.destroy(); } });
    req.on("end", () => { try { resolve(texto ? JSON.parse(texto) : {}); } catch { reject(new Error("JSON inválido.")); } });
    req.on("error", reject);
  });
}

function criarServidorDemo() {
  let ultimaExecucao = /** @type {any} */ (null);
  return http.createServer(async (req, res) => {
    try {
      const rota = new URL(req.url || "/", "http://demo").pathname;
      if (req.method === "GET" && Object.hasOwn(ESTATICOS, rota)) {
        const [arquivo, tipo] = ESTATICOS[/** @type {keyof typeof ESTATICOS} */ (rota)];
        res.writeHead(200, { "Content-Type": tipo, ...CABECALHOS, "Content-Security-Policy": "default-src 'self'; frame-src 'self'; object-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'" });
        return res.end(fs.readFileSync(path.join(PUBLICO, arquivo)));
      }
      if (req.method === "GET" && rota === "/healthz") return json(res, 200, { ok: true });
      if (req.method === "GET" && rota === "/api/estado") return json(res, 200, { ...dados("estado.json"), ...(ultimaExecucao ? { execucao: ultimaExecucao } : {}), assistente: { disponivel: true } });
      if (req.method === "GET" && rota === "/api/curriculos") return json(res, 200, dados("curriculos.json"));
      if (req.method === "GET" && rota === "/api/execucao") return json(res, 200, ultimaExecucao ?? dados("estado.json").execucao);
      if (req.method === "GET" && rota.startsWith("/cvs/")) {
        let nome = "";
        try { nome = decodeURIComponent(rota.slice(5)); } catch { /* cai no 404 */ }
        if (!dados("curriculos.json").some((/** @type {{ nome: string }} */ c) => c.nome === nome)) return json(res, 404, { erro: "PDF não encontrado." });
        res.writeHead(200, { "Content-Type": "application/pdf", "Content-Disposition": "inline", ...CABECALHOS });
        return res.end(pdfSimples(["Curriculo ficticio (exemplo da demonstracao)", "", "Maria Exemplo da Silva", "Brasilia - DF", "", "Este documento e inventado. Nenhum dado real foi usado.", `Arquivo: ${nome}`]));
      }
      const log = /^\/api\/auditoria\/(pendencias|pistas|descartes)$/.exec(rota);
      if (req.method === "GET" && log) return json(res, 200, dados(`auditoria-${log[1]}.json`));

      if (req.method === "POST" && rota === "/api/execucoes") {
        const pedido = await lerCorpo(req);
        const etapa = String(pedido.etapa || "demo").replace(/[^a-z-]/gi, "").slice(0, 20) || "demo";
        const agora = new Date().toISOString();
        ultimaExecucao = { rodando: false, etapa, dryRun: true, inicio: agora, fim: agora, codigo: 0, linhas: [
          `$ npm run pipeline -- --only-${etapa} --dry-run`,
          "[demo] Esta é uma demonstração somente leitura, com dados fictícios.",
          "[demo] Nada foi executado: nenhum site foi aberto e nenhuma candidatura foi enviada.",
          "[demo] No computador da candidata, esta mesma tela chama a CLI real, sempre em --dry-run por padrão."
        ] };
        return json(res, 200, ultimaExecucao);
      }
      if (req.method === "POST" && rota === "/api/assistente") {
        const pedido = await lerCorpo(req);
        res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", Connection: "keep-alive", ...CABECALHOS });
        for (const e of eventosDoAssistente(pedido.modo === "analise")) res.write(`event: ${e.tipo}\ndata: ${JSON.stringify(e)}\n\n`);
        return res.end();
      }
      return json(res, 404, { erro: "Rota não encontrada." });
    } catch (erro) {
      if (res.headersSent) return res.end();
      return json(res, 400, { erro: erro instanceof Error ? erro.message : "Erro." });
    }
  });
}

if (require.main === module) {
  const porta = Number.parseInt(process.env.PORT || "", 10) || 4173;
  criarServidorDemo().listen(porta, "0.0.0.0", () => console.log(`Demo do Dashboard em http://0.0.0.0:${porta}`));
}

module.exports = { criarServidorDemo };
