# Roteiro: vídeo de pitch (2 a 3 min) e Demo Day (5 min + 3 de perguntas)

> Regras da entrega: o vídeo mostra o **produto rodando de verdade** (só slides não vale) e traz **dor, produto rodando, arquitetura e próximo passo**. Este roteiro é um rascunho para você ajustar com a sua voz. Onde há `[PREENCHER]`, o dado é seu: não invente número.

## Antes de gravar (checklist)

- [ ] `npm run dashboard` aberto em http://127.0.0.1:4173, com **Simulação ligada** (o selo de modo seguro aparece na tela)
- [ ] Dados que aparecem na tela são fictícios ou já públicos; feche abas com o currículo real, CPF e planilha
- [ ] `.env` fora do enquadramento (nunca mostre a chave)
- [ ] Uma pergunta do Assistente IA pronta e testada (precisa de `GEMINI_API_KEY`)
- [ ] Demo pública aberta como plano B: https://mariajuliabat.github.io/preenche-vaga/
- [ ] Cronometrar uma candidatura feita à mão e uma com o robô, para o número `[PREENCHER]`

## Vídeo de pitch (alvo: 2 min 30 s)

| Tempo | Bloco | O que dizer | O que mostrar na tela |
|---|---|---|---|
| 0:00 a 0:30 | **Dor** | Quem tem a dor (você), o que acontecia (10 vagas por dia, no mínimo 2 h, quase nenhuma entrevista) e o efeito (pensar em desistir da área). | README, seção "Por que este projeto existe" |
| 0:30 a 1:45 | **Produto rodando** | Fluxo real: Buscar vagas, Gerar currículos, Candidatar em **Simulação**. Mostrar o formulário preenchido parando antes de enviar. Depois o Assistente IA analisando uma vaga, com as ferramentas aparecendo em tempo real. | Dashboard ao vivo; aba Assistente IA; um recibo em `output/receipts/` |
| 1:45 a 2:15 | **Arquitetura** | O navegador não fala com o modelo: o backend chama o Gemini, o agente só lê (3 ferramentas), limite de 5 passos, e quem envia é a CLI, só com `AUTO_SUBMIT=true` fora do `--dry-run`. | Diagrama Mermaid do README |
| 2:15 a 2:30 | **Próximo passo** | `[PREENCHER]`: ex. medir o tempo economizado, cobrir mais portais, usar o Assistente com a base real. | README, seção de custo e limites |

## Demo Day (5 min de demo ao vivo)

1. **(30 s)** A dor, em duas frases suas.
2. **(2 min)** Dashboard ao vivo em Simulação: candidatura parando antes de enviar, painel de confirmação ao desligar a Simulação (D16).
3. **(1 min)** Assistente IA: pergunta, ferramentas chamadas, análise com ancoragem (ponto sem evidência é removido).
4. **(1 min)** **Uma execução real pelo log** (a rubrica pede isso na defesa): abrir o log do agente e explicar uma linha `tool_call` (ferramenta, argumentos, resultado resumido, duração) e a linha `execucao` (passos, ferramentas, tokens, duração).
5. **(30 s)** CI verde, PR revisado pelo agente, `npm run evals` (7 evals, 3 de recusa ou parada).

Plano B se a rede ou a chave falhar: o Assistente IA funciona com o vetorizador local (RAG sem chave) e a demo pública mostra o Dashboard com dados fictícios.

## Perguntas prováveis (ensaie a resposta)

| Pergunta | Onde está a resposta |
|---|---|
| Por que o robô nunca envia sozinho? | ADR 0001 e `AUTO_SUBMIT=false` por padrão; `--dry-run` sempre vence |
| Como o agente resiste a prompt injection? | Texto de vaga vira bloco de dado; agente só tem ferramentas de leitura; teste e eval E2 |
| E se o modelo inventar uma experiência? | Ancoragem (`ancorarAnalise`) remove ponto sem evidência na base; currículo é determinístico (ADR 0004) |
| Por que RAG próprio e não uma biblioteca? | ADR 0005 |
| Onde está a chave de API? | Só no `.env` do backend; nunca no front; `.env` fora do Git, `.env.example` no repositório |
| Quanto custa por mês? | README, seção 7 |
| O que você faria de diferente? | `[PREENCHER]` |
