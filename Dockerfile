# Demo hospedada do Dashboard (dados fictícios, somente leitura). Sem dependências: só o Node e os arquivos da demo.
FROM node:22-alpine
WORKDIR /app
COPY dashboard/servidor-demo.js dashboard/servidor-demo.js
COPY dashboard/public dashboard/public
COPY scripts/gerar-demo.js scripts/gerar-demo.js
COPY demo-publica/dados demo-publica/dados
USER node
ENV PORT=4173
EXPOSE 4173
HEALTHCHECK CMD wget -qO- http://127.0.0.1:${PORT}/healthz || exit 1
CMD ["node", "dashboard/servidor-demo.js"]
