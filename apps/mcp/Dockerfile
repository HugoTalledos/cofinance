# Construir desde la raíz del monorepo: docker build -f apps/mcp/Dockerfile -t cofinance-mcp .
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/mcp/package.json apps/mcp/
COPY apps/mobile/package.json apps/mobile/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
RUN npm ci -w apps/mcp -w packages/core --include-workspace-root --ignore-scripts
COPY packages/core packages/core
COPY apps/mcp apps/mcp
RUN npm run build -w apps/mcp

FROM node:24-slim
ENV TZ=America/Bogota NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/mcp/package.json apps/mcp/
COPY apps/mobile/package.json apps/mobile/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
# Solo dependencias de producción de apps/mcp (core va empaquetado en dist)
RUN npm ci --omit=dev -w apps/mcp --ignore-scripts && npm cache clean --force
COPY --from=build /app/apps/mcp/dist apps/mcp/dist
USER node
CMD ["node", "apps/mcp/dist/main.js"]
