FROM node:20-alpine AS base
RUN apk add --no-cache libc6-compat python3 make g++ openssl su-exec

# ---- Dependencies ----
FROM base AS deps
WORKDIR /app
# `npm ci` triggers our postinstall hook (`prisma generate`), which loads
# prisma.config.ts and requires DATABASE_URL via env(). Provide a placeholder
# value here so the install step does not fail with PrismaConfigEnvError; the
# real connection string is supplied at runtime.
ENV DATABASE_URL="postgresql://prisma:prisma@127.0.0.1:5432/prisma"
COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN npm ci

# ---- Build ----
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

ARG BUILD_DATE=unknown
RUN echo "Build date: $BUILD_DATE"

ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
# Force a placeholder DATABASE_URL during build (Prisma generate only).
ENV DATABASE_URL="postgresql://prisma:prisma@127.0.0.1:5432/prisma"

RUN npx prisma generate
RUN npm run build

# ---- Runtime ----
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs

COPY --from=builder --chown=nextjs:nodejs /app/.next ./.next
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nextjs:nodejs /app/package.json ./package.json
COPY --from=builder --chown=nextjs:nodejs /app/prisma ./prisma
COPY --from=builder --chown=nextjs:nodejs /app/prisma.config.ts ./prisma.config.ts
COPY --from=builder /app/scripts ./scripts
COPY --from=builder --chown=nextjs:nodejs /app/src ./src
COPY --from=builder --chown=nextjs:nodejs /app/next.config.ts ./next.config.ts
COPY --from=builder --chown=nextjs:nodejs /app/tsconfig.json ./tsconfig.json

# Runtime data dir (uploads + session fallback). Structured records live in
# Railway Postgres. On Railway attach a Volume at /app/data; on plain Docker
# pass `-v ashuri-data:/app/data`. The Docker `VOLUME` directive is omitted
# because Railway rejects it.
# Start as root so a newly mounted volume can be chowned, then drop to nextjs.
# Keep startup scripts root-owned so the app user cannot rewrite the root entrypoint.
RUN mkdir -p /app/data /app/data/uploads && chown -R nextjs:nodejs /app/data \
  && chown -R root:root /app/scripts \
  && chmod 755 /app/scripts /app/scripts/docker-entrypoint.sh \
  && chmod 644 /app/scripts/start.mjs /app/scripts/admin.ts

EXPOSE 3000

CMD ["/app/scripts/docker-entrypoint.sh"]
