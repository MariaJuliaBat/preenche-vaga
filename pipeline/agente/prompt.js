// System Prompt dedicado do Agente (A1, em prompts/system.md) e o bloco que isola texto não confiável (A11).
const fs = require("node:fs");
const path = require("node:path");

const SYSTEM_PROMPT = fs.readFileSync(path.join(__dirname, "prompts", "system.md"), "utf8").trim(); // prompt versionado em arquivo

/**
 * Embrulha texto de fora num bloco de dado. O texto não consegue "fechar" o bloco: marcadores iguais são neutralizados.
 * @param {string} rotulo @param {unknown} texto
 */
function blocoDeDados(rotulo, texto) {
  const limpo = String(texto ?? "").replace(/<<<\s*DADO_NAO_CONFIAVEL|DADO_NAO_CONFIAVEL\s*>>>/gi, "[marcador removido]");
  return `<<<DADO_NAO_CONFIAVEL (${rotulo})\n${limpo}\nDADO_NAO_CONFIAVEL>>>`;
}

module.exports = { SYSTEM_PROMPT, blocoDeDados };
