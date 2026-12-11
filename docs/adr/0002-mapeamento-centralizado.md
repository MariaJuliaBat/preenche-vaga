# ADR 0002: Mapeamento de campos em um só arquivo

- **Status:** aceita (2026-12-11)
- **Contexto:** cada site chama o mesmo campo de um jeito. Com a IA gerando código sem contexto, o mesmo sinônimo apareceu mapeado em dois lugares.
- **Decisão:** todo mapeamento fica em `content/mapeamento.js`. Um campo é identificado por label, name, id e placeholder, nessa ordem. O pipeline reaproveita o mesmo arquivo.
- **Alternativas descartadas:** um mapeamento por site; regras espalhadas pelos scripts.
- **Consequências:** extensão e pipeline não divergem, e um site novo é uma mudança em um lugar só. O arquivo cresce e precisa de testes que conferem o valor preenchido, com dados fictícios.
