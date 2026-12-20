# syntax=docker/dockerfile:1

FROM node:24-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

# Public values are compiled into browser bundles and must also match runtime.
# Keep trusted credentials out of build arguments and image layers.
FROM base AS public-config
ARG NEXT_PUBLIC_SUPABASE_URL=""
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY=""
ARG NEXT_PUBLIC_SITE_URL=""
ARG NEXT_PUBLIC_PRE_REGISTER_SITE_URL=""
ARG GOOGLE_SITE_VERIFICATION=""
ARG JAMLY_BUILD_ID=""
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_PRE_REGISTER_SITE_URL=$NEXT_PUBLIC_PRE_REGISTER_SITE_URL
ENV GOOGLE_SITE_VERIFICATION=$GOOGLE_SITE_VERIFICATION
ENV JAMLY_BUILD_ID=$JAMLY_BUILD_ID

FROM public-config AS builder
ENV NODE_ENV=production

COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build
RUN npm prune --omit=dev

FROM public-config AS runner
ARG JAMLY_SOURCE_REVISION=""
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV JAMLY_SOURCE_REVISION=$JAMLY_SOURCE_REVISION

RUN addgroup -S nodejs && adduser -S nextjs -G nodejs

COPY --from=builder --chown=nextjs:nodejs /app/package.json ./package.json
COPY --from=builder --chown=nextjs:nodejs /app/package-lock.json ./package-lock.json
COPY --from=builder --chown=nextjs:nodejs /app/next.config.mjs ./next.config.mjs
COPY --from=builder --chown=nextjs:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nextjs:nodejs /app/.next ./.next
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/scripts/container-healthcheck.mjs ./scripts/container-healthcheck.mjs

USER nextjs
EXPOSE 3000

# Liveness only: a valid degraded dependency report still means Node is alive.
# Production readiness is checked separately; redirects/HTML/404s are failures.
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 CMD ["node", "scripts/container-healthcheck.mjs"]

CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0"]
