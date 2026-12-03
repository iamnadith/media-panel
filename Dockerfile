# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS build
WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile

COPY . .

ARG MEDIA_PANEL_BUILD_WORKERS=2
ARG NODE_OPTIONS
# Next.js reads public settings from .env.production while building.
RUN if [ -f .env.docker ]; then cp .env.docker .env.production; fi \
    && pnpm build \
    && pnpm prune --prod \
    && find -L node_modules/ffprobe-static/bin -type f \
        ! -path "*/$(node -p 'process.platform + "/" + process.arch')/ffprobe" -delete \
    && rm -rf .next/cache .next/diagnostics .next/dev

FROM node:22-bookworm-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000

COPY --from=build /app/package.json /app/next.config.ts /app/tsconfig.json ./
COPY --from=build /app/src/utility/url.ts ./src/utility/url.ts
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/public ./public
COPY --from=build --chown=node:node /app/.next ./.next

USER node
EXPOSE 3000

CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0"]
