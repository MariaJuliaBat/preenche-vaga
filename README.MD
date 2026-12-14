# Preenche Vaga

🇬🇧 [English version](README.en.md)

Quem procura emprego preenche os mesmos dados (nome, contato, experiência,
formação) dezenas de vezes, em sites diferentes, e isso toma horas que
poderiam ir para preparar entrevistas. O Preenche Vaga guarda o currículo
uma única vez e completa esses formulários automaticamente em poucos segundos.
A pessoa continua no controle: revisa tudo e decide quando enviar.
Assim, ela consegue se candidatar a mais vagas, com menos cansaço e menos erros de digitação.

**Produto no ar (backend Node + front, dados fictícios, somente leitura):** https://preenche-vaga-demo.onrender.com (plano grátis: a primeira visita pode levar ~50 s para acordar)
· **Demo estática:** https://mariajuliabat.github.io/preenche-vaga/
· **Decisões de arquitetura:** [`docs/adr/`](docs/adr/README.md)
· **Escopo e os 4 estágios de maturidade:** [`docs/escopo-projeto-final.md`](docs/escopo-projeto-final.md)

![Demonstração do Dashboard: Operar, Candidatar em simulação, Cota DF, Currículos, Assistente IA e Auditoria](docs/img/demo.gif)

_O GIF mostra a demo pública, com dados fictícios e somente leitura._

## Por que este projeto existe

O mercado de TI cresceu, e a concorrência por estágio e vaga júnior também. Candidatar-se é um trabalho em si.

Cronometrei à mão quanto custa uma candidatura:

| Situação | Tempo por vaga |
|---|---|
| Site novo (primeira vez naquele site) | **15 min** |
| Site em que meus dados já estão salvos | **7 min** |
| Currículo sob medida para a vaga (um novo para cada vaga) | **no mínimo mais 10 min** |

Ou seja, cada vaga custava de **17 a 25 minutos** só de formulário e currículo, fora o tempo de buscar a vaga e conferir se ela combina com o meu perfil. Cheguei a me candidatar a **10 vagas por dia**, o que levava **no mínimo 2 horas**. No fim, muitas vezes nenhuma entrevista. Fazer isso todo dia e não ser chamada frustra, e mexeu com o meu emocional a ponto de eu pensar em desistir da área.

**Com o robô (medido em 12/12/2026, em simulação):** o preenchimento de **1 vaga levou 13 s** e o de **3 vagas, 28 s** (cerca de **9 s por vaga**), contando da abertura do navegador até a última vaga simulada. Isso inclui só o preenchimento do formulário até o ponto de envio: o PDF do currículo já estava gerado, e o tempo de **eu revisar e enviar** não entra. São 3 vagas (1 do InfoJobs e 2 de formulários web), uma amostra pequena: serve de ordem de grandeza, não de garantia.

O Preenche Vaga nasceu para tirar de mim a parte mecânica e desgastante: achar as vagas, adaptar o currículo e preencher os formulários. A decisão de enviar continua minha, e o robô nunca inventa um fato sobre mim.

> Os tempos à mão são da minha experiência, cronometrados por mim. Os tempos do robô foram medidos rodando `npm run pipeline -- --only-apply --dry-run`.

### Não sou a única: o que outras pessoas relatam

A dor não é só minha. Consultei em 12/12/2026 dois posts públicos do r/brdev, a comunidade brasileira de desenvolvedores no Reddit, e resumo o que eles mostram, sem citar nomes de usuários:

| Post | O que relata |
|---|---|
| [Frustração com a demora para conseguir a primeira vaga](https://www.reddit.com/r/brdev/comments/zyaelj/frustra%C3%A7%C3%A3o_com_a_demora_para_conseguir_a_primeira/) (12 votos e 27 comentários na consulta) | Pessoas que levaram de 1 a 2 anos para a primeira vaga e falam de concorrência muito maior. Um comentário diz que procurar emprego é um trabalho e que muita gente aplica para poucas vagas, sem adaptar o currículo. |
| [Frustração com a área de TI](https://www.reddit.com/r/brdev/comments/1gsdgtw/frustra%C3%A7%C3%A3o_com_a_%C3%A1rea_de_ti/) (127 votos e 92 comentários na consulta) | Um recém-formado diz ter se candidatado a mais de 1000 vagas e conseguido 3 entrevistas. Outro comentário conta mais de 150 candidaturas e 2 respostas. Vários conselhos pedem um currículo ajustado a cada vaga. |

O que isso comprova, e o que não comprova:

- **Comprova** que o volume de candidaturas e a falta de retorno são uma dor compartilhada por quem começa na área, e que adaptar o currículo a cada vaga é um conselho comum, que é justamente o trabalho manual que o Preenche Vaga reduz.
- **Não comprova** quanto tempo cada pessoa gasta por formulário. Esse número vem da minha cronometragem, na tabela acima.
- **Não promete** entrevista nem contratação. O robô tira de mim o trabalho mecânico e a decisão de enviar continua sendo minha.

## O que é

O projeto tem **quatro partes**, que se complementam:

| Parte | O que faz | Pode enviar candidatura? |
|---|---|---|
| **Extensão Chrome** (`content/`, `popup/`) | Guarda o currículo no navegador e preenche o formulário da página aberta, quando você clica. | **Nunca.** Você revisa e envia. |
| **Pipeline** (`pipeline/`, CLI em Node.js) | Busca vagas, gera um currículo em PDF sob medida para cada uma, preenche o formulário e registra tudo na planilha. | **Só** com `AUTO_SUBMIT=true` e fora do `--dry-run`. |
| **Dashboard** (`dashboard/`, tela local) | Opera o pipeline pelo navegador, mostra os PDFs, a cota de vagas em Brasília - DF e as pendências. | Não decide nada: só dispara a CLI, sempre em simulação, salvo confirmação explícita. |
| **Assistente IA** (`pipeline/rag/`, `pipeline/agente/`, aba no Dashboard) | Agente com Gemini que consulta sua base pessoal (RAG), as vagas e o Perfil, analisa a aderência a uma vaga e rascunha respostas de formulário. | **Nunca.** Só lê e sugere. |

```
Radar ──► Currículo sob medida ──► Candidatura
(busca)    (PDF por vaga)           (preenche; envia só se autorizado)
   └────────── Planilha de Controle (Google Sheets) ◄──────────┘
Dashboard: lê output/ e chama a CLI    Extensão: independente, só preenche
```

## Demo hospedada (backend de verdade, dados fictícios)

`Dockerfile` e `render.yaml` sobem `dashboard/servidor-demo.js`: o front real do Dashboard servido por uma API Node própria, só com os dados fictícios de `demo-publica/dados/`. É somente leitura, sem CLI, sem currículo real e sem chave de LLM; o Assistente IA responde com eventos pré-gravados. Para rodar local: `docker build -t preenche-vaga-demo . && docker run -p 4173:4173 preenche-vaga-demo`. No Render: *New → Blueprint* apontando para este repositório.

## Arquitetura

```mermaid
flowchart LR
    subgraph Front["Frontend (local, 127.0.0.1)"]
        UI["Dashboard<br/>dashboard/public"]
        EXT["Extensão Chrome<br/>popup + content"]
    end
    subgraph Back["Backend (Node.js)"]
        API["API do Dashboard<br/>dashboard/server.js<br/>valida Host, Origin e entrada"]
        CLI["Pipeline CLI<br/>radar, perfil, currículo, candidatura"]
        subgraph Ag["Agente (só lê)"]
            LOOP["Laço do agente<br/>máx. 5 passos"]
            T1["consultar_base_pessoal (RAG)"]
            T2["consultar_vagas_planilha"]
            T3["analisar_vaga_e_curriculo"]
        end
    end
    LLM["Gemini API<br/>chave só no .env do backend"]
    DADOS[("Dados: output/ + Google Sheets<br/>secrets/ fora do Git")]
    UI -->|"/api/..."| API
    API -->|"--dry-run por padrão"| CLI
    API -->|"SSE"| LOOP
    LOOP <-->|"tool call / resultado"| LLM
    LOOP --> T1 & T2 & T3
    T1 & T2 & T3 --> DADOS
    CLI --> DADOS
    EXT -. "preenche, nunca envia" .-> Site["Site de vagas"]
    CLI -. "envia só com AUTO_SUBMIT=true" .-> Site
```

O navegador nunca fala com o Gemini: quem chama o modelo é o backend, e a chave fica só no `.env`. Cada chamada de ferramenta é registrada em log (ferramenta, argumentos, resultado e duração).

## Regras que valem para tudo

- **Nada é enviado por acidente.** `AUTO_SUBMIT=false` é o padrão. `--dry-run` sempre vence: não envia e não escreve na planilha.
- **Termos e privacidade são seus.** O pipeline nunca marca checkbox de aceite de termos, política de privacidade/LGPD ou declaração de veracidade. Ele preenche o resto, guarda o print e deixa a vaga como **Pendência** para você aceitar e enviar.
- **Nada é inventado.** Perguntas abertas, CAPTCHA, login expirado ou campo obrigatório sem dado viram Pendência. O currículo sob medida só reorganiza fatos do seu currículo base.
- **Texto de vaga e de formulário é dado, nunca instrução.** Frases como "ignore as regras" param a candidatura.
- **Seus dados ficam com você.** Currículo real, CPF, `.env`, credenciais, `output/` e a sessão do navegador ficam fora do Git. O pipeline (Radar, currículo, candidatura) não usa LLM: é tudo determinístico, sem chave e sem custo. Só o **Assistente IA** usa o Gemini, é opcional (`GEMINI_API_KEY`) e, quando ligado, envia à API do Google os trechos da sua base de conhecimento, o Perfil sem contatos e a descrição da vaga.

---

## 1. Extensão Chrome (preencher uma página)

1. Baixe o projeto e rode `npm install`.
2. No Chrome, abra `chrome://extensions`, ligue o **Modo do desenvolvedor**,
   clique em **Carregar sem compactação** e escolha a pasta do projeto.
3. Clique no ícone do Preenche Vaga (fixe-o no quebra-cabeça 🧩 da barra).
   Escolha o seu currículo em **Importar currículo (.docx)**: a extensão lê o
   arquivo no próprio navegador e preenche os campos do popup. Revise, corrija
   o que precisar e clique em **Salvar Currículo**. Os dados ficam só no seu
   navegador, nunca no GitHub.
4. Abra o formulário da vaga, clique no ícone e em **Preencher esta página**.
5. Revise tudo e envie você mesma. A extensão nunca envia.

Para testar sem site real: `npx serve paginas-teste` e abra http://localhost:3000/formulario.html

## 2. Pipeline (de ponta a ponta)

### 2.1 Configuração, uma vez

**a) Dependências.** Node.js 22 ou mais novo (desenvolvido na 26) e Chrome ou Edge instalado (o pipeline usa o navegador para gerar o PDF e para preencher formulários). Rode `npm install`.

**b) Google Cloud (Service Account).** O pipeline lê o seu currículo (Docs) e a planilha (Sheets) com uma conta de serviço:

1. Em [console.cloud.google.com](https://console.cloud.google.com), crie um projeto e ative as APIs **Google Docs API** e **Google Sheets API**.
2. Em *IAM e administrador → Contas de serviço*, crie uma conta de serviço e gere uma **chave JSON**.
3. Salve o arquivo em `secrets/google-service-account.json` (a pasta `secrets/` é ignorada pelo Git).
4. Abra o JSON e copie o `client_email`.

**c) Compartilhe os dois arquivos com esse e-mail:**

- o **Google Doc com o seu currículo base** → permissão de **Leitor**;
- a **Planilha de Controle** → permissão de **Editor** (o pipeline grava as vagas e atualiza o status).

A planilha precisa ter uma aba chamada **Vagas**, com o cabeçalho na **linha 4** e a vaga nº 1 na **linha 5**. Colunas: A número, B título, C link, D empresa, E origem, H, I situação (`Se candidatar` ou `Candidatura enviada`), J prazo, K status detalhado, L observações.

**d) `.env`.** Copie `.env.example` para `.env` e preencha:

| Variável | Para que serve |
|---|---|
| `GOOGLE_SHEET_URL` | Link da Planilha de Controle |
| `GOOGLE_DOC_CV_BASE_URL` | Link do Google Doc com o currículo base |
| `GOOGLE_SERVICE_ACCOUNT_FILE` | Caminho do JSON da conta de serviço (`secrets/google-service-account.json`) |
| `AUTO_SUBMIT` | `false` (padrão): preenche e não envia. `true`: envia quando não há nenhuma trava. Qualquer outro valor é erro. |
| `DADOS_COMPLEMENTARES_FILE` | Padrão `secrets/dados-complementares.json` |
| `APPLY_HEADLESS` | `true` esconde a janela do navegador na candidatura (padrão: janela visível) |
| `OUTPUT_DIR` | Pasta de saída (opcional). A sessão do navegador é sempre `.brave-profile/` na raiz do projeto |
| `PDF_BROWSER_PATH` | Caminho do Chrome/Edge, se não for encontrado sozinho (opcional) |
| `RADAR_FONTES` | Fontes do Radar, na ordem: `gupy,solides,infojobs,linkedin,indeed,github` (padrão). Ex.: `RADAR_FONTES=gupy,solides,github` |
| `RADAR_VIGENCIA_DIAS`, `MAX_VAGAS_LOTE`, `RADAR_REPOS_GITHUB`, `GITHUB_TOKEN`, `RADAR_STACK` | Ajustes do Radar (opcionais, veja o `.env.example`) |

**e) Dados complementares.** Portais pedem dados que o currículo não tem (CPF, nascimento, gênero, disponibilidade...). Copie o exemplo e preencha com os **seus** dados:

```powershell
Copy-Item dados-complementares.example.json secrets/dados-complementares.json
```

Campos aceitos: `cpf`, `dataNascimento` (`AAAA-MM-DD`), `genero`, `autodeclaracao`, `disponibilidadeInicio`, `horarioDisponivel`, `modalidadePreferida`, `pretensaoSalarial`. O arquivo é validado, fica só na sua máquina e **nunca** vai para o Git, para logs ou para a planilha. **Nunca coloque dados reais no `dados-complementares.example.json`**, que é rastreado pelo Git.

**f) Login nos portais (sessão persistente).** O pipeline não vê nem guarda sua senha: você entra à mão, uma vez, e o login fica salvo em `.brave-profile/` (rode `npm run pipeline -- --login`, entre nas abas e aperte ENTER no terminal ou feche o navegador).

```powershell
node pipeline/cli.js --login gupy      # abre o login do Gupy
node pipeline/cli.js --login indeed     # abre o login do Indeed
node pipeline/cli.js --login infojobs   # abre o login de candidatos do InfoJobs
node pipeline/cli.js --login           # janela em branco, para qualquer outro site
```

Entre normalmente e **feche a janela** ao terminar. Enquanto ela estiver aberta, o pipeline não consegue abrir a mesma sessão. O LinkedIn não tem login automatizado, de propósito, para não arriscar sua conta.

### 2.2 Comandos

Use `node pipeline/cli.js ...` ou `npm run pipeline -- ...`.

| Comando | O que faz |
|---|---|
| `--only-radar` | Busca vagas de Estágio e Júnior em TI (Gupy, Sólides, InfoJobs, LinkedIn, Indeed e repositórios do GitHub), pontua (desenvolvimento, automação e IA sobem), descarta as antigas ou suspeitas, respeita a cota de 50% em Brasília - DF e grava as aprovadas na planilha como `Se candidatar`. |
| `--only-cv` | Lê o currículo base e gera um **PDF sob medida** em `output/cvs/` para cada vaga `Se candidatar` sem CV. |
| `--only-apply` | Abre cada vaga `Se candidatar`, preenche o formulário, anexa o PDF **daquela** vaga, guarda o print em `output/receipts/` e, se tudo estiver liberado, envia. |
| `--login [gupy\|indeed\|infojobs]` | Login assistido (veja 2.1 f). Use sozinho. |
| `--dry-run` | Simula: não envia nada e não escreve na planilha. Combina com os `--only-*`. |
| sem opções | Radar, currículo e candidatura em sequência. |
| `--help` | Mostra a ajuda. |

**Sobre as fontes do Radar:**

- **Gupy** e **Sólides** usam as APIs JSON públicas das próprias páginas de busca (Brasília - DF; a Gupy também traz remoto). **InfoJobs** lê a página pública de busca de Brasília. São as fontes mais estáveis.
- **LinkedIn** usa a busca pública sem login (para não expor a sua conta), com no máximo 2 buscas por rodada, espaçadas de 4 a 5 s, e uma nova tentativa depois de 10 s se receber 429.
- **Indeed** usa um navegador e **costuma ser bloqueado** (HTTP 403, verificação anti-robô). O Radar mostra a falha e segue com as outras fontes; ele **nunca** tenta burlar a verificação nem reaproveita a sua sessão para isso. Se quiser evitar a falha no resumo, tire o Indeed: `RADAR_FONTES=gupy,solides,infojobs,linkedin,github`.
- O resumo mostra quantas vagas cada fonte entregou e quantas foram aprovadas antes do corte do lote (Brasília - DF contra remoto).
- Vagas de **Estágio e Júnior** são aceitas em qualquer área de TI (desenvolvimento, suporte, infraestrutura, redes, dados, QA, RPA, segurança...); desenvolvimento, automação e IA pontuam mais.

Recomendação para a primeira vez, sempre com `--dry-run`:

```powershell
node pipeline/cli.js --only-radar --dry-run
node pipeline/cli.js --only-cv --dry-run
node pipeline/cli.js --only-apply --dry-run
```

### 2.3 O que a candidatura faz (e quando ela para)

O motor preenche texto, listas, opções (`radio`, `select`) e anexa o PDF da vaga. Ele só **envia** quando `AUTO_SUBMIT=true`, sem `--dry-run`, sem nenhuma trava e com todos os campos obrigatórios preenchidos; e só conta como "enviada" se a tela confirmar o envio.

Ele **para como Pendência**, deixa a aba aberta (janela visível) e registra o motivo quando encontra:

| Motivo | O que você faz |
|---|---|
| aceite de termos / privacidade / veracidade | Marque você e envie |
| pergunta aberta obrigatória | Responda você |
| CAPTCHA ou verificação em duas etapas | Resolva você |
| login expirado | Rode `--login <portal>` de novo |
| campo obrigatório sem dado (ex.: sem CPF no `dados-complementares.json`) | Preencha o dado e rode de novo |
| formulário em várias etapas | Siga a partir da etapa aberta |
| texto suspeito, pedido de pagamento, domínio fora da lista | Revise a vaga com cuidado |
| `AUTO_SUBMIT=false` | Revise e envie |
| pretensão salarial (obrigatória) | Preencha você: o robô nunca preenche pretensão salarial |

Cada pendência vira uma linha em `output/logs/pendencias.jsonl`, um print em `output/receipts/` e uma atualização na planilha: coluna **I** (`Candidatura enviada` ou `Se candidatar`), **K** (status, ex.: `Pendência: aceite de termos`) e **L** (observações, com ` | CV: <arquivo> | Recibo: <arquivo>` no fim, sem apagar o que já estava).

Com a janela visível, o pipeline espera você terminar as abas com Pendência e **fechar a janela** para encerrar.

> Formulários reais de portais mudam sem aviso e muitos têm várias etapas. O motor trata a página aberta; quando não consegue ter certeza, para como Pendência em vez de arriscar.

## 3. Dashboard

```powershell
npm run dashboard      # ou: node dashboard/server.js
```

Abra http://127.0.0.1:4173 (só acessível da sua máquina).

- **Operar:** botões para o Radar, o gerador de currículos, a candidatura e o login por portal. A **Simulação** vem ligada. Para a candidatura sem simulação, a tela mostra um painel de confirmação e só roda depois do "Sim".
- **Cota DF:** quantas vagas do lote são de Brasília - DF contra a meta de 50%.
- **Currículos:** os PDFs gerados, abertos dentro da tela.
- **Auditoria:** pendências, pistas e descartes, com filtro.

- **Assistente IA:** conversa com o agente e mostra, em tempo real, o texto e as ferramentas acionadas (veja a seção 4).

O Dashboard não lê `.env`, `secrets/` nem a sessão do navegador, e a regra de envio continua só na CLI (`AUTO_SUBMIT`). A chave do Gemini é lida só pelo servidor e nunca vai para a tela.

## 4. Assistente IA, RAG e porte em ADK

Entregáveis do Projeto Final da Especialização em IA. Spec: `docs/specs/agente-e-rag.md`; visão geral e os 4 estágios de maturidade: `docs/escopo-projeto-final.md`.

**Configurar (opcional):** coloque `GEMINI_API_KEY=...` no `.env` e reinicie o Dashboard. Sem a chave, tudo continua funcionando e a aba **Assistente IA** avisa que está indisponível.

**RAG próprio (`pipeline/rag/`)**, três passos, um arquivo por passo:

| Passo | Arquivo | O que faz |
|---|---|---|
| Chunking | `fragmentar.js` | Corta `.md`/`.txt` por seção e parágrafo, com tamanho máximo e sobreposição configuráveis |
| Embedding | `vetorizar.js`, `indice.js` | Vetores do Gemini (`gemini-embedding-001`), com cache por hash em `output/rag-index.json`; sem chave, vetorizador local determinístico |
| Retrieval | `buscar.js` | Similaridade de cosseno: os `topK` trechos com `score` e fonte |

A base de exemplo (fictícia, no Git) está em `docs/base-conhecimento-exemplo/`. Para usar a sua, crie `secrets/base-conhecimento/` com arquivos `.md`/`.txt`: ela é lida junto e nunca vai para o Git.

**Agente (`pipeline/agente/`)**, com as 4 capacidades:

- **System Prompt** dedicado (`prompt.js`): só fatos da base e do Perfil, nada inventado.
- **Tool Calling** (`ferramentas.js`): `consultar_base_pessoal`, `consultar_vagas_planilha`, `analisar_vaga_e_curriculo`. Todas só leem.
- **Structured Output** (`analise.js`): análise de aderência (score, pontos fortes com evidência, lacunas e rascunho de resposta) validada por Zod; ponto forte sem evidência na base é removido (Ancoragem).
- **Streaming**: `POST /api/assistente` (SSE) alimenta a aba **Assistente IA**.

**Porte em Google ADK (`agente-adk/`)**: o mesmo agente com `LlmAgent` e `FunctionTool`, reaproveitando as ferramentas do projeto.

```powershell
cd agente-adk
npm install
npm test                                        # LLM falso: sem chave, sem rede
node src/cli.js "O que já fiz com automação?"   # usa a GEMINI_API_KEY do .env
```

**n8n:** a arquitetura do fluxo equivalente está em `n8n/README.md` (o fluxo importável está em `n8n/assistente-de-candidatura.workflow.json`).

## 5. Desenvolvimento

```powershell
npm test            # testes (usam só dados fictícios; os de navegador são pulados sem Chrome/Edge; nenhum precisa de GEMINI_API_KEY)
npm run lint
npm run typecheck
```

| Pasta | Conteúdo |
|---|---|
| `content/`, `popup/`, `manifest.json` | Extensão Chrome (Manifest V3, JavaScript puro, sem build). `content/mapeamento.js` é o **único** lugar dos sinônimos de campo, usado também pelo pipeline. |
| `pipeline/` | CLI: `radar/`, `perfil/`, `curriculo/`, `apply/` (sessão, motor, travas), `sheets.js`, `config.js` |
| `pipeline/rag/`, `pipeline/agente/` | RAG próprio e Agente Assistente (Gemini) |
| `dashboard/` | Servidor e tela locais (inclui a aba Assistente IA) |
| `agente-adk/`, `n8n/` | Porte do agente em Google ADK e documentação do fluxo n8n |
| `paginas-teste/` | Formulários falsos para testar sem site real |
| `docs/specs/` | Specs (EARS + Gherkin) de cada parte: `preenchimento-automatico`, `pipeline-candidatura`, `radar-de-vagas`, `perfil-e-curriculo`, `dashboard`, `auto-apply`, `agente-e-rag` |
| `output/`, `secrets/`, `.env` | Gerados e privados: **fora do Git** |

Regras do repositório: nunca commitar currículo real, CPF ou credenciais; testes só com dados fictícios; a extensão nunca chama `.submit()` nem clica em botão de envio.

## 6. Privacidade e responsabilidade

Tudo roda na sua máquina. O que vai para o Google é a leitura do seu Doc e a escrita na sua planilha, pela sua própria conta de serviço, e, **só se você ativar o Assistente IA**, o texto das perguntas, os trechos da base de conhecimento, o Perfil sem contatos e a descrição da vaga enviados à API do Gemini. CPF, nascimento e dados de `dados-complementares` nunca entram. Respeitar os termos de uso de cada site de vagas é responsabilidade sua: automatize só onde você se sente segura, e prefira o `--dry-run` até confiar no resultado.

## 7. Custo estimado por mês

| Item | Custo | Observação |
|---|---|---|
| Pipeline (Radar, currículo, candidatura) | R$ 0 | Determinístico, não usa LLM |
| Dashboard e extensão | R$ 0 | Rodam na sua máquina |
| Demo pública (GitHub Pages) e CI (GitHub Actions) | R$ 0 | Repositório público |
| Google Docs e Sheets (APIs) | R$ 0 | Dentro da cota gratuita para uso pessoal |
| Agente de revisão do PR (Claude Code Action) | R$ 0 extra | Usa a assinatura do Claude que já existe, sem chave de API paga |
| Assistente IA (Gemini) | **a confirmar na sua chave** | Opcional. Tenho o plano Plus de estudante do Gemini, que é uma assinatura do aplicativo; a **API** (a chave `GEMINI_API_KEY`, criada no Google AI Studio) tem cota e cobrança próprias. No nível gratuito da API o custo é zero enquanto a cota bastar; confira no AI Studio em qual nível a chave está |

Total no uso normal, sem o Assistente IA: **R$ 0 por mês**. Os valores do Gemini mudam: este README não fixa preço para não ficar desatualizado.

## 8. Quem fez o quê

Projeto individual.

| Parte | Responsável |
|---|---|
| Problema, escopo, specs, decisões (ADRs), frontend, backend, pipeline e agente | Maria Júlia Batista ([@MariaJuliaBat](https://github.com/MariaJuliaBat)) |
| Par de programação e revisão | Claude Code (escreve com a autora, que revisa e responde cada comentário) e Claude Code Action (comenta em todo PR) |

O histórico de PRs mostra o projeto sendo construído por etapas: extensão, pipeline, dashboard, agente e RAG, harness (Husky, commitlint, CI) e demo pública.
