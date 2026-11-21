# storePlatform

## Run with Docker

Prerequisites: [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or Docker Engine + Compose v2).

```bash
cp .env.example .env
docker compose -f docker-compose.yml -f docker-compose.ci.yml up --build
```

| Service  | URL                   |
| -------- | --------------------- |
| Frontend | http://localhost:3000 |
| API      | http://localhost:3001 |

The frontend nginx container proxies `/api/data` to the API (same pattern as Vercel → Render). Product import, invoice extract, newsroom, and invoice settings go through that proxy, up to 45 MB.

The `docker-compose.ci.yml` overlay adds a throwaway Postgres (CI uses it too) and sets `DATABASE_URL`.
Without the overlay, the API uses `DATABASE_URL` from the root `.env`; empty → the API exits at start.

### Environment (Docker)

| File                               | Used by                  | Purpose                                                                        |
| ---------------------------------- | ------------------------ | ------------------------------------------------------------------------------ |
| `.env` (repo root)                 | `docker compose` → `api` | **Same vars as** `services/api-store-platform/.env` (Postgres, JWT, Redis, AI) |
| `services/api-store-platform/.env` | `npm run dev` only       | Not read by compose — keep root `.env` in sync                                 |

### Login

With the overlay, the first start auto-seeds:

| Account     | Email                         | Password               |
| ----------- | ----------------------------- | ---------------------- |
| Super admin | `SUPER_ADMIN_EMAIL` in `.env` | `SUPER_ADMIN_PASSWORD` |
| Demo tenant | `user@app.com`                | `W123-456z`            |

Reset the isolated DB: `docker compose -f docker-compose.yml -f docker-compose.ci.yml down -v`

### Manual seed (optional)

```bash
cd services/api-store-platform
npm ci
cp .env.example .env
SUPER_ADMIN_TENANT_ID=super-admin \
SUPER_ADMIN_EMAIL=admin@example.com SUPER_ADMIN_PASSWORD=admin1234 \
npm run seed:super-admin
npm run seed:app-tenant
```

### Without Docker

```bash
cd web/store-platform-frontend && cp .env.example .env && npm ci && npm run dev
cd services/api-store-platform && cp .env.example .env && npm ci && npm run dev
```

If you previously used `src/.env`, merge into `services/api-store-platform/.env`.

How warehouse ACL, working scope, operational vs combined mode, transfers, and dashboard filtering work: `docs/reference/warehouse.md` (local; `docs/` is gitignored). UI default after login is the first accessible warehouse (operational). Combined view is an explicit multi-select.

---

### TO_DO

- update the login logic that the user login one time then he has only to writ the password
- later backlog / architecture notes: `docs/` (see `docs/README.md`; gitignored)

### Hot Fix
