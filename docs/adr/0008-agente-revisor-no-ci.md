# ADR 0008: Revisão de PR por agente no CI

- **Status:** aceita (2026-12-11)
- **Contexto:** a `main` só recebe mudanças por PR. Os PRs são pequenos e precisam de uma segunda leitura que confira as regras do projeto (nunca enviar, mapeamento centralizado, testes com dados fictícios).
- **Decisão:** a Claude Code Action revisa todo PR (`.github/workflows/claude-review.yml`), junto com commitlint e Husky para Conventional Commits. Em 2026-12-11 a autenticação passou da chave paga da API para o segredo `CLAUDE_CODE_OAUTH_TOKEN`, da assinatura, porque a API exigia comprar créditos.
- **Alternativas descartadas:** chave da API paga; revisão só manual.
- **Consequências:** a revisão não gera custo extra de API. O GitHub só roda a ação quando o workflow já existe igual na `main`, então ela não revisa o PR que a cria. O agente comenta; quem faz o merge é a pessoa.
