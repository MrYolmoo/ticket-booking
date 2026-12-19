# Builds both images: `--target api` and `--target web`.

FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /repo

# Manifests first, so dependencies are only reinstalled when they change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build
# Copies the API with only its production dependencies.
RUN pnpm --filter @ticket-booking/api deploy --prod --legacy /out/api

FROM node:24-alpine AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/api ./
USER node
EXPOSE 3000
# Runs node directly, not through a package manager, so it receives SIGTERM and
# can finish requests in progress before stopping.
CMD ["node", "--enable-source-maps", "dist/server.js"]

FROM nginxinc/nginx-unprivileged:1.29-alpine AS web
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
