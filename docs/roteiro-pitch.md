# Roteiro do vídeo de pitch e do Demo Day

## Vídeo (2 a 3 min, produto rodando)
| Tempo | O que mostrar | O que dizer |
|---|---|---|
| 0:00–0:30 | Planilha/formulários reais abertos | A dor: 17 a 25 min por candidatura, 10 vagas por dia = 2 h. Evidência: meu cronômetro e os posts do r/brdev. |
| 0:30–2:00 | Dashboard rodando: radar → currículo sob medida → candidatura em simulação; depois a aba Assistente IA | O robô preenche em ~9 s por vaga e para antes de enviar. Eu reviso e decido. |
| 2:00–2:30 | Diagrama do README | Frontend (dashboard/extensão) → backend Node → agente com 3 tools e laço de 5 passos → Gemini; chave só no backend. Harness: Husky, CI, evals, agente revisor. |
| 2:30–3:00 | Log de uma execução + `npm run evals` | Próximo passo: hospedar o dashboard com dados fictícios e coletar feedback de outras pessoas candidatas. |

## Demo Day (5 min demo + 3 min perguntas)
1. Abrir o dashboard local em simulação (modo seguro visível).
2. Perguntar ao Assistente IA sobre uma vaga e abrir o log da execução (`ferramentas`, `tokens`, `custoEstimadoBRL`, `duracaoMs`).
3. Mostrar o eval de injection (E4) e o de recusa (E2) passando.
4. Perguntas prováveis: por que o pipeline não usa LLM (ADR 0004); por que o agente só lê (ADR 0006); onde mora a chave; como os dados persistem (`output/` + Google Sheets).
