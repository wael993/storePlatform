FROM node:20-bookworm-slim AS build
WORKDIR /app
# npm ci checks the root lockfile against every workspace, so all workspace manifests must be present.
COPY package.json package-lock.json ./
COPY services/api-store-platform/package.json ./services/api-store-platform/
COPY web/store-platform-frontend/package.json ./web/store-platform-frontend/
RUN npm ci -w services/api-store-platform
COPY packages/store-domain ./packages/store-domain
COPY services/api-store-platform ./services/api-store-platform
WORKDIR /app/services/api-store-platform
RUN npm run build

FROM node:20-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY services/api-store-platform/package.json ./services/api-store-platform/
COPY web/store-platform-frontend/package.json ./web/store-platform-frontend/
RUN npm ci --omit=dev -w services/api-store-platform
WORKDIR /app/services/api-store-platform
COPY --from=build /app/services/api-store-platform/dist ./dist
COPY services/api-store-platform/drizzle ./drizzle
COPY services/api-store-platform/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chown -R node:node /app && chmod +x /usr/local/bin/docker-entrypoint.sh
USER node
EXPOSE 3001
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "dist/server.js"]
