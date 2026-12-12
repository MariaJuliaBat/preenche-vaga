## O que muda e por quê

<!-- 1 a 3 frases. O "por quê" importa mais que o "o quê". -->

## Spec que este PR implementa

<!-- Arquivo em docs/specs/ e os critérios (ex.: dashboard.md, D6 e D16). Sem spec: diga por que não precisa. -->

- Spec:
- Critérios:

## Checklist

- [ ] Nada envia candidatura na extensão (sem `.submit()` nem clique em enviar)
- [ ] No pipeline, `AUTO_SUBMIT=false` continua o padrão e `--dry-run` vence
- [ ] Mapeamento de campo só em `content/mapeamento.js`
- [ ] Só dados fictícios (sem currículo real, `.env`, `secrets/` ou `output/`)
- [ ] Testes citam o critério que validam (ex.: `D6`)
- [ ] `npm run lint`, `npm run typecheck` e `npm test` passam
