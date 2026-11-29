# One image = backend + website (single Render service, no Vercel needed).
FROM node:20-bookworm-slim AS web
WORKDIR /web
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

FROM node:20-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY server/package*.json ./
RUN npm install --omit=dev
COPY server/ ./
COPY --from=web /web/dist ./public
ENV NODE_ENV=production
EXPOSE 5000
CMD ["node", "index.js"]
