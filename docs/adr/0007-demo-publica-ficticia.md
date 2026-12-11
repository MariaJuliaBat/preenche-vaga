# ADR 0007: Demo pública fictícia; dashboard real local

- **Status:** aceita (2026-12-10)
- **Contexto:** o Dashboard real roda em `127.0.0.1` e comanda o navegador com a sessão da pessoa e o currículo real. Isso não pode ficar na internet. A entrega do projeto pede um produto no ar.
- **Decisão:** o "produto no ar" é uma demo pública no GitHub Pages, só com dados fictícios. O Dashboard real continua local, com proteção contra DNS rebinding e CSRF, e a regra de envio fica na CLI (`AUTO_SUBMIT`), nunca na tela.
- **Alternativas descartadas:** hospedar o dashboard real na nuvem; servir outras pessoas.
- **Consequências:** nenhum dado real sai da máquina. A demo mostra a ideia, mas não executa candidaturas de verdade.
