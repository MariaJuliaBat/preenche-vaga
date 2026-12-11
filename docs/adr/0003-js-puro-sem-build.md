# ADR 0003: JavaScript puro, sem build

- **Status:** aceita (2026-12-11)
- **Contexto:** a extensão é Manifest V3 e o escopo é pequeno. A pessoa precisa conseguir carregar a pasta direto em `chrome://extensions`.
- **Decisão:** JavaScript puro, sem framework e sem etapa de build. A qualidade vem de `npm run lint`, `npm run typecheck` e `npm test`, todos no CI.
- **Alternativas descartadas:** React ou bundler para o popup.
- **Consequências:** menos coisa para quebrar e nenhuma ferramenta entre o código e o navegador. Em troca, sem componentes prontos; a interface é feita à mão.
