# Databases

Three Postgres databases, each with one job. Production Postgres comes with PG-MIG-4.

| Database | Where | Used by | URL |
| --- | --- | --- | --- |
| Local | Docker `store-local-pg`, port 5434, volume `store-local-pgdata` | `npm run dev` | `DATABASE_URL` in `services/api-store-platform/.env` |
| Test | Docker `store-test-pg`, port 5433 | `npm test` (`*.pg.test.ts`), `npm run stress:local` | `TEST_DATABASE_URL` (shell, e.g. `~/.zshrc`) |
| Staging | Render (Frankfurt) | staging API, production-copy rehearsal | `STAGING_DATABASE_URL` in `.env` (never `DATABASE_URL`) |

Tests ignore `.env`'s `DATABASE_URL` (`src/test/setup.ts`), so they can never reach staging.

## Set up the local and test databases (once)

```bash
docker run -d --name store-local-pg --restart unless-stopped -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=store_platform -v store-local-pgdata:/var/lib/postgresql -p 127.0.0.1:5434:5432 postgres:18
docker run -d --name store-test-pg --restart unless-stopped -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=store_platform -p 127.0.0.1:5433:5432 postgres:18

cd services/api-store-platform
npm run db:migrate                                                       # local (.env)
DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/store_platform npm run db:migrate   # test
npm run build && node -r dotenv/config dist/scripts/seed-if-empty.js     # local: super admin + demo tenant
```

Demo tenant login: `user@app.com` / `W123-456z`. Super admin: `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD` from `.env`.

## Keep them current

- Remote databases (staging, production): migrate with
  `DATABASE_URL='<external url>?sslmode=verify-full&sslrootcert=/etc/ssl/cert.pem' npx ts-node src/scripts/db-migrate.ts` (prints
  `[db-migrate] done`). `npm run db:migrate` (drizzle-kit) failed silently against Render on 2026-11-17.

- `drizzle/` changed (pull, branch switch, `db:generate`) → run both `db:migrate` lines again.
- Reset one: `docker rm -f store-test-pg` (or `store-local-pg` + `docker volume rm store-local-pgdata`), then set up again.

## Stress

- Local, no staging touched: `npm run stress:local` (API on :3002 against the test database).
- Staging, after a deploy: `STRESS_BASE=https://storeplatform-1.onrender.com STRESS_EMAIL=… STRESS_PASSWORD=… npm run stress`.
- Capacity (speed under many users, k6): `services/api-store-platform/scripts/load-test.k6.js`; usage and the step-by-step plan are in its header.
