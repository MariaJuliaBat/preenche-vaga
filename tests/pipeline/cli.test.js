const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { executar, lerArgumentos } = require("../../pipeline/cli");
const { formatarResumo, resultadoVazio } = require("../../pipeline/resumo");

test("sem opções roda as três etapas", () => {
  assert.deepStrictEqual(lerArgumentos([]).etapas, ["radar", "curriculo", "candidatura"]);
});

test("--only-radar e --dry-run", () => {
  const args = lerArgumentos(["--only-radar", "--dry-run"]);
  assert.deepStrictEqual(args.etapas, ["radar"]);
  assert.strictEqual(args.dryRun, true);
});

test("duas opções --only-* juntas são recusadas", () => {
  assert.throws(() => lerArgumentos(["--only-radar", "--only-cv"]), /só uma/);
});

test("opção desconhecida dá erro e código 1", async () => {
  const saidas = [];
  assert.strictEqual(await executar(["--enviar-tudo"], { env: {}, saida: (t) => saidas.push(t) }), 1);
  assert.match(saidas.join(""), /Erro/);
});

test("--help imprime a ajuda e sai com 0 sem exigir .env", async () => {
  const saidas = [];
  assert.strictEqual(await executar(["--help"], { env: {}, saida: (t) => saidas.push(t) }), 0);
  assert.match(saidas.join(""), /AUTO_SUBMIT=false é o padrão/);
});

test("sem configuração, avisa o que falta e sai com 1", async () => {
  const saidas = [];
  assert.strictEqual(await executar(["--only-radar"], { env: {}, saida: (t) => saidas.push(t) }), 1);
  assert.match(saidas.join(""), /GOOGLE_SHEET_URL/);
});

test("execução com config válida imprime o resumo da etapa (aqui uma etapa falsa, sem rede)", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "saida-"));
  const conta = path.join(dir, "conta.json");
  fs.writeFileSync(conta, "{}"); // arquivo fictício, só para existir
  const env = {
    GOOGLE_SHEET_URL: "https://docs.google.com/spreadsheets/d/FICTICIA/edit",
    GOOGLE_SERVICE_ACCOUNT_FILE: conta,
    OUTPUT_DIR: path.join(dir, "output")
  };
  const etapas = {
    radar: async ({ resultado }) => { resultado.pistas.push({ titulo: "Dev Jr Fictícia", motivo: "sem link individual" }); }
  };

  const saidas = [];
  const codigo = await executar(["--only-radar", "--dry-run"], { env, etapas, saida: (t) => saidas.push(t) });
  const texto = saidas.join("\n");
  assert.strictEqual(codigo, 0);
  assert.match(texto, /dry-run/);
  assert.match(texto, /Pistas para revisão manual: 1/);
  assert.match(texto, /Dev Jr Fictícia/);
  assert.doesNotMatch(texto, /Etapa ainda não implementada: radar/);
});

test("resumo calcula % de Brasília e alerta abaixo de 50%", () => {
  const r = { ...resultadoVazio(), encontradas: 4, emBrasilia: 1, remotas: 3 };
  const texto = formatarResumo(r, { dryRun: false, enviarCandidatura: false });
  assert.match(texto, /Brasília - DF \(presencial\/híbrida\): 1 \(25%\)/);
  assert.match(texto, /menos de 50%/);
});

test("A1: --login chama o Login Assistido com a pasta da Sessão e o portal; não exige planilha", async () => {
  const chamadas = [];
  const login = async (args) => { chamadas.push(args); };
  assert.strictEqual(await executar(["--login", "gupy"], { env: {}, saida: () => {}, login }), 0);
  assert.strictEqual(chamadas[0].portal, "gupy");
  assert.match(chamadas[0].config.pastas.sessaoNavegador, /\.brave-profile$/);
  assert.strictEqual(await executar(["--login"], { env: {}, saida: () => {}, login }), 0);
  assert.strictEqual(chamadas[1].portal, null);
});

test("--login só vale sozinho; texto solto sem --login é recusado", async () => {
  const saidas = [];
  const io = { env: {}, saida: (t) => saidas.push(t), login: async () => assert.fail("não deveria abrir") };
  assert.strictEqual(await executar(["--login", "--only-radar"], io), 1);
  assert.strictEqual(await executar(["--login", "--dry-run"], io), 1);
  assert.strictEqual(await executar(["--login", "gupy", "trampos"], io), 1);
  assert.strictEqual(await executar(["gupy"], io), 1);
});

test("--force só vale com --only-cv e chega à config como forcarCv", () => {
  assert.strictEqual(lerArgumentos(["--only-cv", "--force"]).force, true);
  assert.strictEqual(lerArgumentos(["--only-cv"]).force, false);
  assert.throws(() => lerArgumentos(["--force"]), /só vale junto com --only-cv/);
  assert.throws(() => lerArgumentos(["--only-radar", "--force"]), /só vale junto com --only-cv/);
});

test("--limit só vale com --only-apply, precisa ser inteiro > 0 e chega à config (padrão 3)", async () => {
  assert.strictEqual(lerArgumentos(["--only-apply", "--limit", "1"]).limite, 1);
  assert.strictEqual(lerArgumentos(["--only-apply"]).limite, null);
  assert.throws(() => lerArgumentos(["--limit", "2"]), /só vale junto com --only-apply/);
  assert.throws(() => lerArgumentos(["--only-cv", "--limit", "2"]), /só vale junto com --only-apply/);
  for (const ruim of ["0", "-1", "abc", "1.5"]) assert.throws(() => lerArgumentos(["--only-apply", "--limit", ruim]), /inteiro maior que zero|argument/i);
  assert.throws(() => lerArgumentos(["--login", "--limit", "2"]), /sozinho/);
  const configs = [];
  const etapas = { candidatura: async ({ config }) => { configs.push(config.apply.limite); } };
  const env = { GOOGLE_SHEET_URL: "https://docs.google.com/spreadsheets/d/X/edit", GOOGLE_DOC_CV_BASE_URL: "https://docs.google.com/document/d/Y/edit", GOOGLE_SERVICE_ACCOUNT_FILE: __filename };
  await executar(["--only-apply", "--limit", "1"], { env, saida: () => {}, etapas });
  await executar(["--only-apply"], { env, saida: () => {}, etapas });
  assert.deepStrictEqual(configs, [1, 3]);
});

test("--por-site: só com --only-apply e nunca junto com --limit", () => {
  assert.strictEqual(lerArgumentos(["--only-apply", "--por-site"]).porSite, true);
  assert.strictEqual(lerArgumentos(["--only-apply"]).porSite, false);
  assert.throws(() => lerArgumentos(["--por-site"]), /só vale junto com --only-apply/);
  assert.throws(() => lerArgumentos(["--only-apply", "--por-site", "--limit", "2"]), /não os dois/);
});
