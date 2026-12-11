# ADR 0004: Perfil e currículo sob medida sem LLM

- **Status:** aceita (2026-12-11)
- **Contexto:** o currículo gerado vai para empresas reais. Um modelo pode inventar experiência, e isso é inaceitável.
- **Decisão:** o Perfil é extraído do currículo da pessoa e o currículo sob medida é montado por regras determinísticas. Todo valor do Perfil é um trecho do próprio documento (ancoragem). Nunca se inventa fato no currículo.
- **Alternativas descartadas:** pedir ao LLM para reescrever o currículo por vaga.
- **Consequências:** o resultado é previsível e testável, e não depende de chave nem de rede. O texto é menos "criativo". O LLM fica só no Assistente, que sugere e não escreve o currículo.
