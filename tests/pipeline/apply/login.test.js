// Detecção de tela de login no --only-apply (pausa a vaga e espera a pessoa logar). Páginas falsas; nada abre de verdade.
const test = require("node:test");
const assert = require("node:assert");
const { ehTelaDeLogin, aguardarLogin } = require("../../../pipeline/apply/login");

test("ehTelaDeLogin: login, signin, sign-in e entrar no domínio ou como segmento do caminho; vaga comum não", () => {
  for (const url of [
    "https://portal.gupy.io/candidates/login", "https://login.infojobs.com.br/Candidate", "https://www.linkedin.com/uas/login?x=1", "https://www.linkedin.com/authwall?trk=x",
    "https://empresa.exemplo/signin", "https://empresa.exemplo/auth/sign-in/", "https://empresa.exemplo/entrar", "https://empresa.exemplo/Login.aspx"
  ]) assert.strictEqual(ehTelaDeLogin(url), true, url);
  for (const url of [
    "https://empresa.gupy.io/jobs/123", "https://vagas.exemplo/vaga/entrar-no-time-de-dados", "https://vagas.exemplo/dev?origem=login", "", "nao-e-url", "mailto:a@b.c"
  ]) assert.strictEqual(ehTelaDeLogin(url), false, url);
});

test("aguardarLogin: espera sem limite até a aba sair do login; janela fechada devolve 'fechou'", async () => {
  let url = "https://portal.gupy.io/candidates/login";
  const pagina = { url: () => url, isClosed: () => false };
  setTimeout(() => { url = "https://empresa.gupy.io/jobs/1"; }, 60);
  assert.strictEqual(await aguardarLogin(pagina, { intervaloMs: 10 }), "logou");

  let fechada = false;
  const outra = { url: () => "https://empresa.exemplo/login", isClosed: () => fechada };
  setTimeout(() => { fechada = true; }, 40);
  assert.strictEqual(await aguardarLogin(outra, { intervaloMs: 10 }), "fechou");
});
