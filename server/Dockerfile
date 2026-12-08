FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
COPY server/package.json server/
COPY client/package.json client/
COPY prisma prisma
RUN npm ci --workspace @stello/server --include-workspace-root --no-audit --no-fund
COPY server server
RUN npm run generate && npm run build -w server
# Dedicated migration image (does not listen on any port).
FROM build AS migrate
ENTRYPOINT ["node","node_modules/prisma/build/index.js","migrate","deploy"]
FROM node:22-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
COPY client/package.json client/
COPY server/package.json server/
RUN npm ci --omit=dev --workspace @stello/server --no-audit --no-fund
COPY --from=build /app/node_modules/.prisma node_modules/.prisma
COPY --from=build /app/server/dist server/dist
COPY scripts/init-bucket.mjs scripts/init-bucket.mjs
USER node
ENV NODE_ENV=production
EXPOSE 4100
CMD ["node","server/dist/server.js"]
