# ADR 0001: A extensão nunca envia a candidatura

- **Status:** aceita (2026-12-11)
- **Contexto:** preencher formulários é mecânico, mas enviar é uma decisão da pessoa. Um envio errado (currículo errado, vaga errada, aceite de termos) não tem volta.
- **Decisão:** na extensão (`content/` e `popup/`) nunca se chama `.submit()` nem se clica em botão de envio, e o preenchimento só acontece quando a pessoa clica em "Preencher esta página". O único código que pode enviar é o `pipeline/`, e só com `AUTO_SUBMIT=true` fora do `--dry-run`. O `--dry-run` sempre vence.
- **Alternativas descartadas:** botão "preencher e enviar" na extensão; `content_scripts` automáticos com dados do currículo.
- **Consequências:** a pessoa sempre revisa antes de enviar. O custo é um clique a mais. A regra é verificada por teste e pela skill de revisão de PR (`revisao-preenche-vaga`), não só por prompt.
