FROM node:20-bookworm-slim AS build
WORKDIR /app
# npm ci checks the root lockfile against every workspace, so all workspace manifests must be present.
COPY package.json package-lock.json ./
COPY services/api-store-platform/package.json ./services/api-store-platform/
COPY web/store-platform-frontend/package.json ./web/store-platform-frontend/
RUN npm ci -w web/store-platform-frontend
COPY packages/store-domain ./packages/store-domain
COPY web/store-platform-frontend ./web/store-platform-frontend
WORKDIR /app/web/store-platform-frontend
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=build /app/web/store-platform-frontend/dist /usr/share/nginx/html
COPY web/store-platform-frontend/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
