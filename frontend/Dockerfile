# Stage 1: Build Vite + React + TypeScript bundle
FROM node:22-alpine AS builder
WORKDIR /app

ARG VITE_DATA_API_URL=http://localhost:8001
ARG VITE_AI_API_URL=http://localhost:8002
ARG VITE_NOTIFICATIONS_API_URL=http://localhost:8003

ENV VITE_DATA_API_URL=${VITE_DATA_API_URL}
ENV VITE_AI_API_URL=${VITE_AI_API_URL}
ENV VITE_NOTIFICATIONS_API_URL=${VITE_NOTIFICATIONS_API_URL}

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

# Stage 2: Lightweight Node.js static server with /health on port 3000
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.mjs ./server.mjs
COPY --from=builder /app/package.json ./package.json

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

CMD ["node", "server.mjs"]
