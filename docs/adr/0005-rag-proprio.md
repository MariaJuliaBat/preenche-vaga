# ADR 0005: RAG próprio, sem biblioteca de vetores

- **Status:** aceita (2026-12-11)
- **Contexto:** o Assistente precisa consultar a base pessoal da candidata. O projeto também é de aprendizado, então cada passo precisa ser visível.
- **Decisão:** `pipeline/rag/` implementa fragmentar, vetorizar, indexar e buscar (cosseno) em arquivos curtos, com cache por hash. O vetorizador é o do Gemini ou o local (`local-hash`). O índice registra o modelo e nunca mistura vetores de modelos diferentes.
- **Alternativas descartadas:** banco vetorial ou biblioteca pronta (caixa-preta).
- **Consequências:** funciona e é testável offline, sem chave. A busca é simples e serve para uma base pequena; não escala para milhares de documentos.
