# Production image, for hosts that build from a Dockerfile (docs/KOYEB.md).
#
# Real secrets are NOT build arguments: build arguments stay readable in the
# image history. The build needs values of the right shape for `check:env`, so
# it makes random ones that exist only inside one RUN step. The real secrets
# are given to the running container, and `check:env` checks them before the
# server starts.
FROM node:26.15.0-bookworm-slim

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json .npmrc prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund

COPY . .

# Not secret. These are compiled into the pages, so changing one needs a new build.
ARG APP_ENV
ARG APP_URL
ARG ALLOW_PLACEHOLDER_CONTENT=false
ARG TRUSTED_IP_HEADER
ARG NEXT_PUBLIC_SITE_NAME=SOMATRIX
ARG NEXT_PUBLIC_SUPPORT_PHONE
ARG NEXT_PUBLIC_SUPPORT_EMAIL
ARG NEXT_PUBLIC_WHATSAPP_NUMBER
ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY

RUN set -eu; \
  random() { node -p "require('node:crypto').randomBytes(32).toString('$1')"; }; \
  export SESSION_SECRET="$(random base64)" \
    PASSWORD_PEPPER="$(random base64)" \
    CRON_SECRET="$(random base64)" \
    FIELD_ENCRYPTION_KEY="$(random base64)" \
    FIELD_ENCRYPTION_KEY_ID=build \
    DATABASE_URL="postgresql://somatrix_app:$(random hex)@build.invalid:5432/build?sslmode=verify-full" \
    EMAIL_API_KEY="$(random hex)" \
    EMAIL_FROM=build@build.invalid \
    STORAGE_ENDPOINT=https://build.invalid \
    STORAGE_BUCKET=build \
    STORAGE_ACCESS_KEY="$(random hex)" \
    STORAGE_SECRET_KEY="$(random hex)" \
    TURNSTILE_SECRET_KEY="$(random hex)" \
    RATE_LIMIT_REDIS_URL="rediss://default:$(random hex)@build.invalid:6379"; \
  if [ -z "${NEXT_PUBLIC_WHATSAPP_NUMBER:-}" ]; then unset NEXT_PUBLIC_WHATSAPP_NUMBER; fi; \
  npm run build; \
  rm -rf .next/cache; \
  mkdir -p .next/cache; \
  chown -R node:node .next

ENV NODE_ENV=production
USER node
EXPOSE 8000
# The host sets PORT; 8000 is Koyeb's default.
CMD ["sh", "-c", "npm run --silent check:env && exec node node_modules/next/dist/bin/next start -p \"${PORT:-8000}\""]
