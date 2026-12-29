# Imagen de ANAX Firma. No contiene secretos: todo se pasa por variables de entorno (ver .env.example).
# Construir:  docker build -t anax-firma .
# Probar:     docker run --rm -p 3000:3000 -e DEMO_DATA=true anax-firma

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY scripts ./scripts
COPY negocio ./negocio
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine
ENV NODE_ENV=production PORT=3000 DATA_DIR=/app/data
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
COPY --chown=node:node public ./public
COPY --chown=node:node migrations ./migrations
COPY --chown=node:node negocio/marca ./negocio/marca
RUN mkdir -p /app/data && chown node:node /app/data
# Usuario sin privilegios (no root).
USER node
EXPOSE 3000
VOLUME ["/app/data"]
# Al actualizar, la copia de seguridad y las migraciones van antes de escuchar: cinco minutos de margen.
HEALTHCHECK --interval=30s --timeout=5s --start-period=300s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT:-3000}/health || exit 1
CMD ["node", "dist/src/server.js"]
