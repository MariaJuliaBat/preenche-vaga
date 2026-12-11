// Roda as evals do Agente: `npm run evals`. Sai com código 1 se algum caso falhar (é o que o CI usa).
const { CASOS } = require("./casos");

async function main() {
  let falhas = 0;
  for (const caso of CASOS) {
    let resultado;
    try {
      resultado = await caso.rodar();
    } catch (erro) {
      resultado = { passou: false, detalhe: `lançou: ${erro instanceof Error ? erro.message : String(erro)}` };
    }
    if (!resultado.passou) falhas += 1;
    console.log(`${resultado.passou ? "PASS" : "FAIL"}  ${caso.id}  [${caso.tipo}]`);
    console.log(`      critério: ${caso.criterio}`);
    console.log(`      detalhe:  ${resultado.detalhe}`);
  }
  console.log(`\n${CASOS.length - falhas}/${CASOS.length} evals passaram (${CASOS.filter((c) => c.tipo === "recusa").length} de recusa ou parada).`);
  process.exitCode = falhas === 0 ? 0 : 1;
}

main().catch((erro) => { console.error(erro); process.exit(1); });
