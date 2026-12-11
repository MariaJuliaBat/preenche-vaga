# ADR 0006: O agente só lê e não recebe dados pessoais

- **Status:** aceita (2026-12-11)
- **Contexto:** um agente com ferramentas pode agir. Texto de vaga vem da internet e pode conter instruções maliciosas.
- **Decisão:** o agente tem só ferramentas de leitura (`consultar_base_pessoal`, `consultar_vagas_planilha`, `analisar_vaga_e_curriculo`). CPF, contatos e dados complementares nunca vão ao modelo (`perfilSeguro`). Texto de vaga é tratado como dado, nunca como instrução. A análise passa por ancoragem. Tools e Structured Output são duas chamadas, porque o Gemini 2.x não aceita `responseSchema` junto com ferramentas. Cada chamada de ferramenta é registrada em log e há 7 evals pass/fail no CI.
- **Alternativas descartadas:** dar ao agente a ferramenta de enviar candidatura.
- **Consequências:** o pior caso de uma injeção é uma sugestão ruim, não um envio. O agente sugere e a pessoa decide.
