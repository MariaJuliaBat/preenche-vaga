// Gera o site da demo pública (GitHub Pages) a partir do front REAL do Dashboard (dashboard/public/).
// Uso: node scripts/gerar-demo.js [pasta-de-saida]   (padrão: _site)
// Só dados fictícios (demo-publica/dados/). Nada de output/, secrets/ ou currículo real.
const fs = require("node:fs");
const path = require("node:path");

const RAIZ = path.join(__dirname, "..");
const REPO = "https://github.com/MariaJuliaBat/preenche-vaga";

/** Troca um trecho e falha alto se ele não existir mais (o front mudou e a demo precisa ser revista). */
function trocar(/** @type {string} */ texto, /** @type {string} */ de, /** @type {string} */ para, /** @type {string} */ onde) {
  if (!texto.includes(de)) throw new Error(`gerar-demo: trecho não encontrado em ${onde}: ${de}`);
  return texto.replace(de, () => para);
}

/** PDF de uma página, só texto (Helvetica), escrito à mão: sem dependência. */
function pdfSimples(/** @type {string[]} */ linhas) {
  const escapar = (/** @type {string} */ t) => t.replace(/[\\()]/g, "\\$&");
  const conteudo = ["BT", "/F1 12 Tf", "50 790 Td", "18 TL", ...linhas.map((l) => `(${escapar(l)}) Tj T*`), "ET"].join("\n");
  const objetos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${conteudo.length} >>\nstream\n${conteudo}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"
  ];
  let saida = "%PDF-1.4\n";
  const posicoes = [];
  objetos.forEach((o, i) => { posicoes.push(saida.length); saida += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = saida.length;
  saida += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${posicoes.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`;
  saida += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(saida, "latin1");
}

/** @param {string} destino */
function gerarDemo(destino) {
  const publico = path.join(RAIZ, "dashboard", "public");
  const demo = path.join(RAIZ, "demo-publica");
  fs.rmSync(destino, { recursive: true, force: true });
  fs.mkdirSync(path.join(destino, "dados"), { recursive: true });
  fs.mkdirSync(path.join(destino, "cvs"), { recursive: true });

  const ler = (/** @type {string} */ arquivo) => fs.readFileSync(arquivo, "utf8");

  let html = ler(path.join(publico, "index.html"));
  html = trocar(html, 'href="/estilo.css"', 'href="estilo.css"', "index.html");
  html = trocar(html, '<script src="/app.js"></script>', '<script src="shim.js"></script>\n  <script src="app.js"></script>', "index.html");
  html = trocar(html, "<title>Pipeline · Dashboard</title>", "<title>Pipeline · Demonstração (dados fictícios)</title>", "index.html");
  html = trocar(html, "<body>", `<body>
  <p role="note" style="margin:0;padding:.6rem 1rem;background:#fff4d6;color:#4a3b00;border-bottom:1px solid #e0c866;font-size:.9rem">
    <strong>Demonstração somente leitura, com dados fictícios.</strong> Os botões não executam nada: o robô real roda no computador da candidata, em <code>127.0.0.1</code>, e nunca envia candidatura sem decisão dela.
    <a href="${REPO}">Código no GitHub</a>
  </p>`, "index.html");
  fs.writeFileSync(path.join(destino, "index.html"), html);

  fs.copyFileSync(path.join(publico, "estilo.css"), path.join(destino, "estilo.css"));
  fs.writeFileSync(path.join(destino, "app.js"), trocar(ler(path.join(publico, "app.js")), "`/cvs/${", "`cvs/${", "app.js"));
  fs.copyFileSync(path.join(demo, "shim.js"), path.join(destino, "shim.js"));
  for (const arquivo of fs.readdirSync(path.join(demo, "dados"))) fs.copyFileSync(path.join(demo, "dados", arquivo), path.join(destino, "dados", arquivo));

  const curriculos = JSON.parse(ler(path.join(demo, "dados", "curriculos.json")));
  for (const { nome } of curriculos) {
    fs.writeFileSync(path.join(destino, "cvs", nome), pdfSimples([
      "Curriculo ficticio (exemplo da demonstracao)",
      "",
      "Maria Exemplo da Silva",
      "Brasilia - DF",
      "",
      "Resumo",
      "Estudante de TI, com projetos em Node.js e automacao de testes.",
      "",
      "Este documento e inventado. Nenhum dado real foi usado.",
      `Arquivo: ${nome}`
    ]));
  }
  fs.writeFileSync(path.join(destino, ".nojekyll"), "");
  return destino;
}

module.exports = { gerarDemo, pdfSimples };

if (require.main === module) {
  const destino = path.resolve(process.argv[2] || path.join(RAIZ, "_site"));
  gerarDemo(destino);
  console.log(`Demo gerada em ${destino}`);
}
