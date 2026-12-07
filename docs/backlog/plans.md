# PLAN-1 — Subscription plans: Basic, Plus, Premium

**Type:** Feature
**Priority:** Medium
**Labels:** api, web, superadmin, subscription, i18n

## Summary

The superadmin gives each shop one plan (Basic, Plus, Premium). The plan sets the shop's pages, offline mode,
RIVO quota, backup retention, and how many warehouses and users it can have. The server enforces every limit.

## Docs read

- reference/warehouse.md · reference/report-ai.md · reference/backup.md · reference/demo-tenants.md
- architecture/implementation-guide.md

## Current behavior

`src/models/Tenant.ts` already has the per-shop settings, set one by one by the superadmin:

- `accessiblePages`: which pages the shop sees
- `offlineEnabled`
- `invoiceAi.monthlyLimit`: RIVO quota
- `backupRetentionCount`
- `subscription`: dates and renewal only. There is no plan and no limit on warehouses or users.

## Expected

1. Tenant gets `plan: 'basic' | 'plus' | 'premium'`. Shops that exist today get `premium`, so nobody loses access when this ships.
2. One constant `PLAN_PRESETS` in `shared` (no new table) maps each plan to:

   | | Basic | Plus | Premium |
   |---|---|---|---|
   | Warehouses | 1 | 3 | unlimited |
   | Users | 3 | 10 | unlimited |
   | Offline | ✅ | ✅ | ✅ |
   | Pages | core: sell, buy, stock, parties, cash | + transfers, employees, projects, stock count, import | all |
   | RIVO / month | 0 | small quota | high quota |
   | Backups kept | 3 | 7 | 14 |

   The numbers are a proposal. The owner confirms them before build.
3. When the superadmin picks a plan, it writes the preset into the existing fields (`accessiblePages`, `offlineEnabled`,
   `invoiceAi.monthlyLimit`, `backupRetentionCount`). The superadmin can still change a single field afterwards.
   The existing checks keep working unchanged.
4. New server checks with their own error codes in `shared/errorCodes.ts`:
   - Create warehouse over the limit → `BusinessLogicError` `PLAN_WAREHOUSE_LIMIT_REACHED`.
   - Create user over the limit → `PLAN_USER_LIMIT_REACHED`.
   - The UI shows the limit and an "upgrade" hint (en, ar, de), keyed by the same codes.
5. **Downgrade never deletes or hides data.** A shop over the new limit keeps everything it has. It only cannot create
   more. Existing warehouses and users keep working and history stays readable.
6. **Sync replay is never rejected because of the plan.** Limits apply only to live create requests. Warehouse and user
   creation are online-only today. Keep it that way.
7. Backup download and export stay available on every plan.
8. Demo shops (`isDemo`) ignore plans. Their own rules stay (reference/demo-tenants.md).

## Non-goals

- Payments, prices, and self-service upgrade (the existing renewal request flow stays as is).
- Per-feature gates beyond `accessiblePages`.
- Device counting for offline.

## Trace (happy path)

Superadmin tenant page → pick plan → `PATCH` tenant → preset written to tenant fields →
shop owner creates a warehouse → API counts warehouses for the tenant → under the limit: create; at the limit: 4xx with the code → UI message.

## Layers touched

API (Tenant model + migration, superadmin tenant update, warehouse create, user create) · shared constants ·
web superadmin tenant form · web warehouse/user create error message · i18n (en, ar, de) · OpenAPI ·
new `docs/reference/plans.md` · `docs/elearning/*` (Arabic)

## Permissions

Plan set: superadmin only. Limit checks: every tenant, server side. Warehouse: n/a. Offline: no.

## Failure scenarios

1. Two admins create the 3rd warehouse at the same moment on Plus → both pass the count. Count and insert in one
   `inTransaction()` with the tenant row locked.
2. Downgrade Premium → Basic with 5 warehouses → all 5 stay usable. A 6th is refused.
3. Superadmin changes `accessiblePages` by hand after picking a plan → the hand-made value wins until the plan is picked again.
4. Old backup restored into a shop → the plan is a tenant field, not tenant data, so the restore does not change it.
   Confirm against `shared/backup/tables.ts`.

## Implementation order

1. Migration + model field (default `premium`), `PLAN_PRESETS`, error codes.
2. Superadmin: plan select writes the preset.
3. Warehouse and user limit checks (locked count) + tests.
4. Web: plan in the superadmin form, limit messages, i18n en/ar/de.
5. OpenAPI, `docs/reference/plans.md`, elearning.

## Test plan

- `refuses a new warehouse when the plan limit is reached`
- `refuses a new user when the plan limit is reached`
- `keeps existing warehouses usable after a downgrade`
- `two concurrent creates at the limit let only one through` (pg test)
- `picking a plan writes its preset into the tenant settings`
- `existing tenants default to premium after the migration`
- Sibling still works: warehouse create and user create under the limit, backup restore.

## Acceptance criteria

- Every tenant has a plan. Existing tenants are `premium`.
- Limits hold on the server, including concurrent requests.
- Downgrade loses no data and blocks no existing record.
- Messages in en, ar, de. OpenAPI and reference doc updated.

## Open questions (owner)

- Final numbers in the table above.
- Should Basic get offline mode?
- Prices per plan (not part of this ticket).
