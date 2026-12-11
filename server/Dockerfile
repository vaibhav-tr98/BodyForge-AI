# Multi-stage production build for BodyForge AI Backend API
FROM node:22-alpine AS builder

WORKDIR /app

# Install full dependencies (including TypeScript compiler)
COPY package.json package-lock.json ./
RUN npm ci

# Copy TypeScript configuration and source files (never copy .env or test fixtures)
COPY tsconfig.json ./
COPY src ./src

# Compile TypeScript and copy JSON datasets into dist/
RUN npm run build


FROM node:22-alpine AS runner

ENV NODE_ENV=production
ENV PORT=5000

WORKDIR /app

# Install production runtime dependencies only
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy compiled artifacts and datasets with non-root ownership
COPY --from=builder --chown=node:node /app/dist ./dist

# Drop root privileges
USER node

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/server.js"]
