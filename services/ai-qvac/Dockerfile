# =============================================================================
# GeoWarn AI Microservice (Tether QVAC + QVAC Psy) — Multi-stage Dockerfile
# =============================================================================

FROM node:22-slim AS builder

WORKDIR /app

COPY package.json tsconfig.json ./
RUN npm install

COPY src ./src
RUN npm run build

FROM node:22-slim AS runtime

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8002
ENV QVAC_RUNTIME_MODE=stub
ENV QVAC_MODEL_ID=qvac-psy
ENV QVAC_MODEL_PATH=/models/qvac-psy

COPY package.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist

# Create default mount point for local QVAC Psy GGUF weights
RUN mkdir -p /models/qvac-psy && chown -R node:node /app /models

USER node

EXPOSE 8002

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8002) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/index.js"]
