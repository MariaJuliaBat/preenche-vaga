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

## Texto para ler no vídeo (cerca de 2 min 30 s)

> Fale devagar e com a sua voz: troque qualquer frase que não soar natural. Os trechos em **negrito entre colchetes** são ações na tela, não falas. Os `[PREENCHER]` são dados seus.

**[Tela: README aberto em "Por que este projeto existe"]**

Oi, eu sou a Maria Júlia e este é o Preenche Vaga.

Eu estava procurando estágio e vaga júnior em TI, e candidatar-se virou um trabalho em si. Eu cheguei a me candidatar a dez vagas por dia, o que levava no mínimo duas horas: buscar a vaga, ver se combinava com o meu perfil e preencher o mesmo formulário, de novo e de novo. Uma candidatura em site novo leva de quinze a vinte minutos. E, muitas vezes, nenhuma entrevista. Isso mexeu com o meu emocional, a ponto de eu pensar em desistir da área.

Então eu construí um robô para tirar de mim a parte mecânica, e deixar para mim só a decisão.

**[Tela: Dashboard em http://127.0.0.1:4173, modo seguro visível. Clique em "Buscar vagas"]**

Este é o Dashboard, rodando na minha máquina. Primeiro, o Radar busca vagas de estágio e júnior e monta uma lista. Repare no modo seguro: a simulação está ligada, então nada é enviado.

**[Clique em "Gerar currículos"; mostre um PDF na aba Currículos]**

Depois, o robô gera um currículo em PDF sob medida para cada vaga. Ele nunca inventa: só usa fatos do meu próprio currículo.

**[Clique em "Candidatar"; mostre a saída e o formulário preenchido parando antes do envio]**

Aí ele preenche o formulário e para. Termos, captcha e perguntas abertas viram pendência para mim. Para enviar de verdade, eu preciso desligar a simulação e confirmar numa tela de aviso, e ainda ligar uma chave na configuração. A decisão de enviar é sempre minha.

**[Tela: aba Assistente IA. Pergunta: "Analise esta vaga" com uma vaga de exemplo]**

Aqui entra a IA. O Assistente é um agente com três ferramentas que eu escrevi: uma consulta a minha base pessoal, usando um RAG próprio, outra consulta as vagas, e a terceira compara a vaga com o meu perfil. Dá para ver as ferramentas sendo chamadas em tempo real. A resposta vem estruturada, com nota de aderência, pontos fortes e lacunas, e todo ponto forte precisa de evidência no meu currículo; se não tiver, ele é removido.

**[Tela: diagrama de arquitetura do README]**

Sobre a arquitetura: o navegador nunca fala com o modelo. Quem chama o Gemini é o backend, e a chave fica só no ambiente do servidor. O agente só lê, tem limite de cinco passos, e cada chamada de ferramenta fica registrada em log, com argumentos, resultado, duração e tokens. Texto de vaga é tratado como dado, nunca como instrução, e isso tem teste automatizado. Tem mais de trezentos e oitenta testes, sete evals no CI, revisão de agente em cada pull request e a branch principal protegida.

**[Tela: README, seção de custo, ou o CI verde]**

Para usar, o custo é zero por mês, fora o Gemini, que é opcional.

**[Tela: de volta ao Dashboard]**

Próximo passo: `[PREENCHER: ex. cronometrar quanto tempo o robô economiza por candidatura e usar o Assistente com a minha base real]`.

Obrigada!

> **Conferência de tempo:** se passar de 3 minutos, corte a explicação do Radar e a da arquitetura para uma frase cada. Se ficar abaixo de 2 minutos, mostre mais um passo do Assistente IA. Se você cronometrou o tempo do robô, acrescente depois da dor: "Hoje, cada candidatura leva `[PREENCHER]` com o robô."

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
