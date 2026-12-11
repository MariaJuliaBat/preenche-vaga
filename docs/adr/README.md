# Decisões de arquitetura (ADR)

Cada arquivo registra uma decisão: o contexto, o que foi escolhido, o que ficou de fora e o que isso custa. Formato curto, em português.

| # | Decisão | Status |
|---|---|---|
| [0001](0001-extensao-nunca-envia.md) | A extensão nunca envia a candidatura; só o pipeline pode, com `AUTO_SUBMIT=true` | Aceita |
| [0002](0002-mapeamento-centralizado.md) | Todo mapeamento de campo vive em `content/mapeamento.js` | Aceita |
| [0003](0003-js-puro-sem-build.md) | JavaScript puro, sem framework e sem etapa de build | Aceita |
| [0004](0004-curriculo-deterministico.md) | Perfil e currículo sob medida sem LLM, com ancoragem | Aceita |
| [0005](0005-rag-proprio.md) | RAG próprio, sem biblioteca de vetores | Aceita |
| [0006](0006-agente-so-le.md) | O agente só tem ferramentas de leitura e não recebe dados pessoais | Aceita |
| [0007](0007-demo-publica-ficticia.md) | Demo pública no GitHub Pages com dados fictícios; o dashboard real fica local | Aceita |
| [0008](0008-agente-revisor-no-ci.md) | Revisão de PR por agente (Claude Code Action) com o token da assinatura | Aceita |
