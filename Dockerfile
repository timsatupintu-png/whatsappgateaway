# Stage 1: Build TypeScript backend
FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --include=dev 2>/dev/null || npm install

COPY tsconfig.server.json ./
COPY src/ ./src/

RUN npm run build:server

# Stage 2: Minimal production runtime
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV WA_AUTH_DIR=/app/auth_info

RUN apk add --no-cache ca-certificates tzdata \
  && addgroup -S nodejs \
  && adduser -S nodejs -G nodejs

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev 2>/dev/null || npm install --omit=dev

COPY --from=builder /app/dist-server ./dist-server

RUN mkdir -p /app/auth_info && chown -R nodejs:nodejs /app/auth_info

USER nodejs

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/health || exit 1

CMD ["node", "dist-server/index.js"]
