# Roadmap — after the Postgres switch

Production runs on Postgres since 2026-11-20 (one window, all tenants). Owner decision 2026-11-21:
no rollback to Mongo; Mongo and Mongoose are removed from the code (PG-MIG-6). Test checklist:
[smoke-test-plan.md](smoke-test-plan.md); open audit items: [postgres-audit.md](postgres-audit.md).

**Order:** after-window cleanup is later → finish smoke → Mongo ops leftovers → restructure → clean code.
Restructuring before the frozen Mongo cluster is archived means moving code that ops still has to cut.

| # | Phase | Ticket | Depends on |
| --- | --- | --- | --- |
| 1 | After-window tasks (later) | PG-MIG-4-AFTER | — |
| 2 | Finish smoke test | QA-SMOKE-1 | — |
| 3 | Mongo leftovers (ops) | PG-MIG-6 | — |
| 4 | Project structure for growth | ARCH-STRUCT-1 | — |
| 5 | Simplify the code | CODE-CLEAN-1 | 4 (per module, as it moves) |

Rules: every bug found gets a fix **and** a test that fails without the fix. Phases 4–5 move
module by module, each shipped and smoke-tested before the next.

---

## PG-MIG-4-AFTER — Close the switch

**Status:** later (owner 2026-11-21).

- Delete the production copies from staging (GDPR; audit 10.10).
- Watch Render logs daily until 2026-12-04 for `23505`, `40P01`, timeouts; watch DB CPU / RAM.

Logout-all is [S-4](postgres-audit.md) (failed again), not part of this later list.
Tenant backup on real Drive / Dropbox / OneDrive accounts is done on staging and production
([`../reference/backup.md`](../reference/backup.md)); the BACKUP-LIVE-1 ticket is removed.

## QA-SMOKE-1 — Finish the smoke test

Finish the unticked rows in [smoke-test-plan.md](smoke-test-plan.md). Later: automate the critical path (Playwright).

## PG-MIG-6 — Mongo leftovers

Code is done (2026-11-21): no Mongo connection, scripts, CI service, `mongoose` package or
`platform.roles` table (migration `0006_drop_roles`). Write rules now run in
`src/db/modelSchema.ts`, proven equal to Mongoose on every model before the switch.
Left:

1. Ops: remove the `BUSINESS_PLATFORM_MONGO_*` env vars from Render; archive / delete the frozen
   Mongo cluster (tag `mongo-final` + `~/backups/mongo-2026-11-20` stay the only way back).

## ARCH-STRUCT-1 — Project structure that can grow

**Goal:** a new developer finds any feature in one place, and a new feature (marketplace,
webshop, SAP, omnichannel) is added as a new module, not by growing a big file.

Today (API): `apis/api.controller.ts` has ~6,900 lines and `apis/api.routes.ts` ~1,900;
logic is split between `apis/*`, `shared/*` (40+ files of mixed purpose) and `db/*`.
Web: `api/apiStore.ts` ~3,000 lines, `offline/localHandlers.ts` ~2,700, several screens
over 1,400 lines.

Target (API), one folder per business area:

```
src/
  modules/
    sales/        routes.ts  controller.ts  service.ts  repository.ts  types.ts  *.test.ts
    purchasing/
    inventory/
    cash/
    catalog/
    parties/
    settings/
    platform/     (auth, tenants, users, subscriptions)
    newsroom/
    sync/
  db/             client, transactions, schema, migrations
  shared/         only truly shared helpers (errors, logger, money, dates)
```

Layer rules, one direction only: **routes** (HTTP in/out, validation) → **controller**
(permissions, request context) → **service** (business rules, transaction boundary) →
**repository** (SQL only). Modules talk to each other through services, never through
another module's repository.

Web, same idea: `features/<area>/` holding its screens, API calls, offline handlers and
tests; `apiStore.ts` and `localHandlers.ts` split per area.

Steps:

1. Write the target structure + layer rules into `docs/architecture/` (ADR).
2. Move one small module first (newsroom) to prove the pattern; then one per release,
   biggest risk last (sales, cash, sync).
3. Each move is a pure move + import fix: no behavior change, tests and `api:diff` equal.

**Done when:** no file over ~800 lines, `api.controller.ts` gone, every module follows the
layer rules (checked by an import-boundary lint rule).

## CODE-CLEAN-1 — Simple code any developer can change

**Goal:** a junior developer can read a flow and change it safely; a senior can review it fast.

Rules (added to `CLAUDE.md` / implementation guide):

- One function = one job, named after what it does; no function over ~60 lines.
- No duplicated logic: one helper per rule (money, stock, currency, permissions).
- No dead code, no commented-out code, no unused options.
- Errors: one error type per kind, clear message, never swallowed.
- Types: no `any` in new code; shared request/response types between API and web.

Steps per module (done together with its ARCH-STRUCT-1 move):

1. Delete dead code (Mongo branches, unused helpers, old scripts).
2. Split long functions by job; merge near-copies.
3. Add the missing tests for the module's risky paths before changing them.

**Done when:** every module passes the rules above, coverage of risky paths has a test each.

## Open point

The owner's list had one more line, cut off: _"we need to update the code so …"_.
Fill in here and turn it into a ticket.
