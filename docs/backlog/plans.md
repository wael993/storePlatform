# PLAN-1 — Subscription plans: Basic, Plus, Premium

**Type:** Feature
**Priority:** Medium
**Labels:** api, web, superadmin, subscription, i18n

## Summary

The superadmin gives each shop one plan (Basic, Plus, Premium): in the "Add new tenant" form for a new shop, and in the
existing "Tenant accessible pages" dialog afterwards. The plan fills the page list with a preset and sets the limits a page
list cannot express: how many warehouses, users, and currencies the shop can have, and whether it can print barcode labels,
print an A4 selling invoice, download invoice PDFs, see the cash ledger, and import products. The server enforces every limit.

Invoice AI is a paid add-on, not part of any plan. RIVO (the Reports chat) is Premium.
Renaming "Reports" to "RIVO" is its own ticket: [rivo-rename.md](rivo-rename.md).

Owner confirmed the cut and two rounds of code review answers on 2026-12-11. Prices stay out of this ticket.

## Docs read

- reference/warehouse.md · reference/report-ai.md · reference/backup.md · reference/demo-tenants.md
- reference/cash-accounts.md · reference/dashboard.md
- architecture/implementation-guide.md

## Current behavior

`platform.tenants` (flat columns, `src/db/schema/platform.ts`) already has per-shop settings, set one by one by the superadmin:

- `accessiblePages`: which pages the shop sees (`text[]`). An empty list resolves to `DEFAULT_TENANT_ACCESSIBLE_PAGES`
  (DASHBOARD, USERS, SETTINGS, EMPLOYEES, PRODUCTS), which matches no plan.
- `offlineEnabled`
- `invoiceAi.monthlyLimit`: the **Invoice AI** quota (buying-invoice extraction), 1–1000, default 30. It is not a RIVO quota.
- `backupRetentionCount`: 1–30, only used to prune old backups.
- `subscription`: dates and renewal only. There is no plan and no limit on warehouses, users, or currencies.

Facts the build depends on (checked in code 2026-12-11):

**Tenants and the superadmin dialog**
- `addTenant` creates the tenant and its owner only: **no warehouse, no currency, no invoice-settings row**. The "Add new tenant"
  form (`AddNewTenant.tsx`) has name, domain, and owner fields only.
- `patchTenant` has no body schema: unknown keys (like `plan`) are silently ignored. Tenant read and update are two statements, no transaction.
- The dialog (`TenantsList.tsx`) opens with `canChangeTenantSettings`, which the superadmin's own tenant also has.
  On open it keeps only pages in `configurablePages` (the deploy's `actionsEnabled` flags), so a disabled page is dropped on save.
- The web `TENANT_ACCESSIBLE_PAGE` has no `DAILY` at all (API has it). A manual save drops `DAILY`.
- The tenant summary (`mapTenantSummary`) has no `isDemo`, no `isSuperAdmin`, no plan.
- Demo tenants are never converted into real ones (reference/demo-tenants.md).

**Features**
- RIVO is the Reports chat (`/reports/chat`), gated by `REPORTS`. It has **no quota** today. `INVOICE_AI` is a different feature.
- The scheduled backup job only runs for tenants whose `accessiblePages` contain `BACKUP` (`db/repos/backups.ts` `dueBackupTenants`).
  `setProviderConnection` takes no transaction; `updateBackupState(tenantId, set, tx)` does. The OAuth callback has no page check.
- Warehouse create is offline-capable today: quick-add falls back to the outbox and sync replays it through `postWarehouse`.
  The only web create path is the quick-add card (`AddQuickNewEntryModal.tsx.tsx`), which shows a generic error toast.
  `isOfflineCapableEndpoint` takes a URL only, not a method.
- A refused sync entry is marked `failed` and retried on every push, with no limit and no discard. It returns only the English message, no `errorCode`.
- Currency settings save (`applyCurrencySettingsUpdate`) inserts new currencies **before** deleting removed ones, with no transaction.
  It calls `postCurrency` per currency. The list the shop sees is `currency_setting_items`; `currencies` is a catalog that can hold extra rows.
  Currency settings can be queued offline and replayed.
- An owner can invite another owner. `POST /users/invite` is the only tenant route that creates a user.
- The selling print format is one value per tenant (`invoice_settings`, unique `tenant_id`), values `A4` / `RECEIPT_80MM`, default `A4`.
  A missing row is created lazily on GET; sync bootstrap falls back to `A4`. The web Settings page sends `printFormat` on every save.
  Receipt vs A4 is decided in the browser (`useInvoiceDocumentExport.ts`) from a copy cached offline.
- "Download PDF" (`downloadInvoice`) builds an A4 PDF for selling **and** buying invoices: invoice table, and `PartyActivityTable`
  (customer, supplier, partner, project, employee modals, expense entries).
- The label print button also generates a missing barcode (`POST products/:id/barcode`, `SEE.productsPrintBarcode`). It is the only
  web path that auto-generates a barcode.
- Product import statuses: `NOT_STARTED`, `IN_PROGRESS`, `SKIPPED`, `COMPLETED`. `ProductImportGate` shows nothing on `SKIPPED`.
- `dashboard/*` API routes are not mapped to `DASHBOARD` in `tenantPageAccess.ts`. Only `DashboardPage` calls them.
- The cash ledger is read only by `GET cash-accounts/ledger` (web: `CashAccountHistoryPage`, already inside the DASHBOARD routes).
- Users page shows the Invite tab with `SEE.usersInvite` (`UsersLogIn.tsx`).
- The SEE cache is per process, 60 s TTL. Persisted redux `user` has no version/migrate.
- `INVENTORY` is an old API token with no page of its own; the inventory API also accepts `SELLING_INVOICES`. No preset needs it.

## Expected

### 1. The plan field

- Tenant gets `plan: 'basic' | 'plus' | 'premium'` (migration `0014_tenant_plan`: `ADD COLUMN plan text NOT NULL DEFAULT 'premium'`).
  Every shop that exists today becomes `premium`. The migration does **not** touch their pages or settings.
- `PLAN_PRESETS` lives once in `packages/store-domain` (already shared by web and API): the page list and the limits per plan.
- The API is released before the web (the API ignores unknown body keys, so a web-first release would drop `plan` silently).

### 2. Plans

| | Basic | Plus | Premium |
|---|---|---|---|
| Who it is for | Owner alone, one till | A shop with staff | The whole company |
| Warehouses | 1 | 3 | unlimited |
| Users | 1 (the owner) | 5 | unlimited |
| Currencies | 2 (primary + 1) | 5 | unlimited |
| Selling invoice print | 80 mm receipt only | 80 mm and A4 | 80 mm and A4 |
| Download PDF (selling and buying) | no | yes | yes |
| Barcode scanning, saving, auto-generating | yes | yes | yes |
| Barcode label printing | no | yes | yes |
| Cash ledger | no | yes | yes |
| Dashboard | no | yes | yes |
| Partners | no | yes | yes |
| Transfers | no (one warehouse) | yes | yes |
| Employees, stock count, product import | no | yes | yes |
| Offline | yes | yes | yes |
| Projects | no | no | yes |
| RIVO (Reports chat) | no | no | yes |
| Backup | no | no | yes |
| Invoice AI | paid add-on | paid add-on | paid add-on |

- Basic still sells, buys, keeps stock, and keeps customers, suppliers, and cash.
- Buying invoices print A4 on every plan (no 80 mm layout); Basic only loses their PDF **download**.
- "No cash ledger" is the history list (`cash-accounts/ledger`). Quick Entry stays on Basic.
- Basic has one warehouse, so it has nothing to transfer. Transfers need no gate of their own.
- Users: 1 means the owner alone. Basic cannot invite anyone, not even another owner.
- Invoice AI is in no preset. The superadmin ticks `INVOICE_AI` and sets its quota on any plan, as today.

| Plan | `accessiblePages` preset |
|---|---|
| Basic | `PRODUCTS`, `DAILY`, `SUPPLIERS`, `CUSTOMERS`, `CATEGORIES`, `SELLING_INVOICES`, `SETTINGS`, `USERS` |
| Plus | Basic + `DASHBOARD`, `PARTNERS`, `EMPLOYEES`, `STOCK_COUNT` |
| Premium | Plus + `PROJECTS`, `REPORTS`, `BACKUP` |

A preset is always intersected with the pages this deploy enables (`configurablePages`), so a radio never ticks a page the dialog cannot show.

### 3. Superadmin

**New tenant.** The "Add new tenant" form gets the Basic / Plus / Premium radio, **Basic preselected**. `POST /tenants` stores `plan`
and that plan's preset pages (instead of `DEFAULT_TENANT_ACCESSIBLE_PAGES`). The shop starts with 0 warehouses and creates its first one itself.

**Existing tenant: "Tenant accessible pages" dialog.**
- "Select all" and "Clear all" become three radio buttons: Basic, Plus, Premium. Exactly one is selected (the stored plan).
- Clicking a radio ticks that plan's preset pages and unticks the rest. `INVOICE_AI` keeps its current state (add-on).
- The superadmin can still tick or untick single pages afterwards. The radio stays where it is.
- Save sends `plan` and `accessiblePages` together in one `PATCH /tenants/:id`. `patchTenant` reads and writes the tenant in one
  `inTransaction()`, together with the backup disconnect (section 6).
- The **limits** in section 2 follow `plan` only. The **pages** follow the saved list.
  Example: a Premium shop with `PROJECTS` unticked is still Premium for every limit.
- Add `DAILY` to the web `TENANT_ACCESSIBLE_PAGE`, its label/description maps, the `pageFlags` map, and i18n, so a save keeps it.
- The tenant summary gets `plan`, `isDemo`, and `isSuperAdmin`. The radio is hidden for demo tenants and the superadmin's own tenant;
  the API refuses `plan` for both. The tenant list shows a plan badge next to Status.
- Picking a plan does **not** write `invoiceAi.monthlyLimit` or `backupRetentionCount` (removing the page switches the feature off; both refuse 0).
- On save, clear the SEE cache for that tenant (`invalidateSeeCache`). Other API instances catch up within 60 s; page access itself is read from the DB on every request.

### 4. Server checks

New codes in `shared/errorCodes.ts`, user-facing words in en, ar, de with an "upgrade your plan" hint:

| Check | Where | Code |
|---|---|---|
| Warehouse count | `postWarehouse`, after the existing "already exists" early return | `PLAN_WAREHOUSE_LIMIT_REACHED` |
| User count; Basic refuses every invite | `inviteTenantUser` | `PLAN_USER_LIMIT_REACHED` |
| Currency count | `applyCurrencySettingsUpdate` (REST and replay both call it): before any insert, resolve each item with `findCurrencyForSettings`, count the distinct **final** list (primary + kept secondaries). Also `POST /currencies` (route only, never the call from settings). Count `currency_setting_items`. | `PLAN_CURRENCY_LIMIT_REACHED` |
| Label templates on Basic | create, edit, duplicate, set default, delete (GET stays) | `PLAN_LABEL_PRINT_NOT_ON_PLAN` |
| Product import on Basic | `skip`, `parse`, `master-data/prepare`, `master-data/confirm`, `preview`, `commit`. `status` reports `SKIPPED` on Basic **without storing it**, so an upgrade brings the old state back | `PLAN_PRODUCT_IMPORT_NOT_ON_PLAN` |
| A4 on Basic | `patchInvoiceSettings` route handler: refuse only a **change to** `A4`, not a save that repeats the stored value | `PLAN_PRINT_FORMAT_NOT_ON_PLAN` |
| Cash ledger on Basic | `GET cash-accounts/ledger` | `PLAN_LEDGER_NOT_ON_PLAN` |
| Dashboard page | map `dashboard` in `tenantPageAccess.ts` to `DASHBOARD` | existing 403 |

- Count and insert run in one `inTransaction()` with the tenant row locked: `pgFindOne(Tenant, ..., { db: tx, lock: true })`.
  `postWarehouse` passes the tx to `createDocument` and `ensureCashAccountsForWarehouse`.
  `applyCurrencySettingsUpdate` / `syncCurrencyFromSettings` / `postCurrency` get a tx parameter for this.
- `POST products/:id/barcode` (auto-generate) stays open on every plan.
- Demo tenants skip every plan check (reference/demo-tenants.md).
- Sync push returns `errorCode` next to `error` for a failed entry, so the pending-changes list can show the translated message.

### 5. Web

- The plan reaches the browser in the login and refresh responses (next to `accessiblePages`). `setTenantSession` and the
  silent-refresh dispatch copy it. A persisted user without `plan` (before its first refresh) is treated as `premium`; the server enforces anyway.
- **Add warehouse** (all plans): the button stays visible. A create over the limit shows the `PLAN_WAREHOUSE_LIMIT_REACHED` message;
  the quick-add card shows the coded API message (`getTranslatedApiErrorMessage`), not the generic toast.
- **Add currency** (all plans): the "add secondary" button stays visible; a save over the limit shows `PLAN_CURRENCY_LIMIT_REACHED`.
- **Online-only**: warehouse **POST** and currency settings **PATCH** stop going to the outbox. `isOfflineCapableEndpoint` becomes
  method-aware (POST/PATCH only; `GET warehouses` and `GET currency-settings` stay offline). Offline, the user sees
  "connect to the internet to do this", not "Offline mode is not ready". This keeps over-limit creates from ever being queued.
- **Barcodes** (all plans): auto-generate stays. On Basic, where the label print button is hidden, a product row without a barcode
  shows a "Generate barcode" action that calls the same `POST products/:id/barcode`.
- **Basic hides:** label print button, label template editor, "Download PDF" (selling and buying, invoice table and `PartyActivityTable`),
  product import (via `SKIPPED`), A4 option in invoice settings, Invite tab on the Users page.
- **80 mm on Basic:** `useInvoiceDocumentExport.ts` returns `RECEIPT_80MM` on Basic even when `A4` is stored; print-after-save in
  `NewSellingInvoicePanel` follows it.
- **Default 80 mm for new tenants only:** model default, DB column default, sync bootstrap fallback, and the web fallbacks
  (`SettingsPage.tsx` ×2, `useInvoiceDocumentExport.ts`, `NewSellingInvoicePanel.tsx`) become `RECEIPT_80MM`.
  The migration first inserts `print_format 'A4'` for every existing tenant without a row
  (`INSERT ... SELECT ... FROM platform.tenants ON CONFLICT (tenant_id) DO NOTHING`), then changes the column default.

### 6. Downgrade

- **Never deletes data.** Existing warehouses, users, currencies, barcodes, and ledger rows stay and keep working. The shop only cannot create more.
- On Basic the ledger list, A4 print, and PDF download are hidden. They come back on Plus.
- **Backup is disconnected automatically** when a save removes `BACKUP` from the pages (by a plan change, or by unticking it by hand on Premium),
  inside the same transaction: `updateBackupState(tenantId, { enabled: false, provider: null, connections: {}, oauthNonce: null }, tx)`
  (update only; no row is created for a tenant that never had one).
  - Backup files already in the shop's Google Drive / Dropbox / OneDrive stay there. Old backup records stay restorable after reconnecting the same provider.
  - A backup already uploading finishes; queued jobs fail with `PROVIDER_NOT_CONNECTED`; a running restore is aborted and rolls back.
  - Ticking `BACKUP` again does not reconnect: the owner connects the provider **and** turns backup on again.
- A backup restore can bring back more warehouses or currencies than the plan allows. Allowed (nothing is deleted); the shop just cannot create more.
- Restoring an old backup from a shop that never had invoice settings drops it to the 80 mm default. Accepted (owner can set A4 again on Plus/Premium).

### 7. Sync replay

- Replays run through the same functions and the same checks.
- Old queues are safe: every shop that exists at release is Premium (no limits), and after release warehouse creates and currency
  settings changes cannot be queued any more.
- An A4 switch queued offline is let through on replay (the A4 check is in the REST handler only). Accepted: settings are locked in offline work mode.

## Non-goals

- Payments, prices, self-service upgrade (the renewal request flow stays as is).
- A RIVO quota.
- Renaming "Reports" to "RIVO" (separate ticket, rivo-rename.md).
- Invoice AI pricing. The superadmin keeps setting its quota by hand.
- Device counting for offline.
- An 80 mm buying invoice.
- A max retry / discard for failed sync entries.

## Trace (happy path)

Superadmin → Add new tenant → radio Basic (preselected) → `POST /tenants { plan: 'basic', ... }` → Basic pages stored →
owner creates the first warehouse → `postWarehouse` locks the tenant, counts 0 → created → tries a second → counts 1 →
`PLAN_WAREHOUSE_LIMIT_REACHED` → upgrade message.

## Layers touched

API: tenant model + Drizzle schema + migration `0014_tenant_plan` (plan column, A4 rows, print default), `store-domain` `PLAN_PRESETS`,
`AddTenantRequestBody` / `UpdateTenantRequestBody`, `addTenant`, `patchTenant`, tenant mapper, login/refresh payload, `postWarehouse`,
currency settings save + `postCurrency`, `inviteTenantUser`, label templates, product import, `patchInvoiceSettings`, cash ledger read,
`tenantPageAccess.ts`, backup disconnect, sync push `errorCode`, invoice-settings defaults.
Web: `AddNewTenant.tsx`, `TenantsList.tsx` dialog + badge, `tenantAccessiblePages.ts` (`DAILY`), user slice + silent refresh,
quick-add warehouse card, `isOfflineCapableEndpoint` + offline handlers, currency settings, print/PDF/label/import/invite/generate-barcode
buttons, invoice settings, print-format fallbacks, i18n en/ar/de.
Docs: `documentation/openapi.yaml` (tenants, tenants/{id}, login, refresh, warehouses, currencies, currency-settings, users/invite,
label-templates, product-import/*, invoice-settings, cash-accounts/ledger, dashboard/*, sync/push), new `docs/reference/plans.md`,
`docs/elearning/02-warehouses-currencies-cash.md`, `10-dashboard.md`, and others that name a gated feature.

## Permissions

Plan set: superadmin only (not on demo or superadmin tenants). Checks: every non-demo tenant, server side.
Offline: warehouse create and currency settings change become online-only.

## Failure scenarios

1. Two admins create the 3rd warehouse at the same moment on Plus → tenant row locked, only one passes. Same for users and currencies.
2. Basic at 2 currencies swaps SYP for EUR in one save → final list is 2 → allowed.
3. Basic owner saves the shop name while A4 is still stored from Premium → same value, allowed. Switching to A4 → refused.
4. Downgrade Premium → Basic with 5 warehouses → all 5 work, a 6th is refused, backup disconnects, invoices print 80 mm, no PDF download.
5. Superadmin unticks `PROJECTS` on a Premium shop → projects gone, plan still Premium, limits unchanged.
6. New Basic shop goes offline and tries to add a warehouse → "connect to the internet"; nothing is queued.
7. Old backup restored → `platform.tenants` is not in the backup, so the plan does not change.
8. An OAuth connect started just before a downgrade comes back after it → nonce cleared → callback refused.

## Implementation order

1. Migration, model, schema, `PLAN_PRESETS`, error codes, plan in tenant summary and login/refresh.
2. Superadmin: plan on add-tenant, dialog radios, `DAILY`, save `plan` + pages in one transaction, refuse demo/superadmin tenant,
   SEE cache clear, backup disconnect.
3. Count checks (locked) + Basic gates + `dashboard` mapping + sync `errorCode` + tests.
4. Web: online-only warehouse/currency writes, hidden buttons, generate-barcode action, 80 mm on Basic, 80 mm default for new tenants, messages, i18n.
5. OpenAPI, `docs/reference/plans.md`, elearning.

Release: API first, then web.

## Test plan

- `a new tenant gets the chosen plan and its preset pages; Basic is the default`
- `refuses a second warehouse on Basic and a fourth on Plus`
- `a retried warehouse create with the same id still succeeds at the limit`
- `refuses every invite on Basic, including another owner`
- `refuses a currency settings save whose final list is over the limit`
- `allows swapping one currency for another at the limit`
- `lets Basic save, scan, and auto-generate a barcode`
- `refuses label template writes, product import, switching to A4, and the cash ledger on Basic`
- `lets Basic save invoice settings while A4 is still stored`
- `product import status is SKIPPED on Basic and returns to its stored value on Plus`
- `prints selling invoices at 80 mm on Basic even when A4 is stored` (web)
- `hides PDF download, label print, and invite on Basic` (web)
- `warehouse create and currency settings change are not queued offline; warehouse list still loads offline` (web)
- `two concurrent creates at the limit let only one through` (pg test)
- `picking a plan saves the plan and its page preset; INVOICE_AI keeps its state`
- `refuses a plan on a demo tenant and on the superadmin tenant`
- `removing BACKUP disconnects the provider and clears the OAuth nonce`
- `re-ticking BACKUP does not run backups until the owner connects and turns it on`
- `existing tenants become premium after the migration and keep their pages`
- `existing tenants keep A4 and new tenants start at 80 mm`
- `a failed sync entry carries its errorCode`
- Sibling still works: warehouse create and invite under the limit, backup restore, demo shop seed.

## Acceptance criteria

- Every tenant has a plan. Existing tenants are `premium` with unchanged pages; new tenants default to Basic.
- The table in section 2 holds on the server, including concurrent creates.
- Over-limit creates can no longer be queued offline.
- Downgrade deletes no data. Only the ledger list, A4, PDF download, and backup connection go away on Basic.
- Messages in en, ar, de. OpenAPI and reference docs updated.

## Owner decisions (2026-12-11)

- Default 80 mm applies to new shops only; existing shops keep A4.
- Unticking `BACKUP` by hand on Premium disconnects backup until the owner connects again.
- "Reports" → "RIVO" everywhere it shows, in a separate ticket.
- Invoice AI stays a hand-set add-on quota; "30 invoices on Basic" was only an example.
- New tenants: plan chosen in the "Add new tenant" form, Basic preselected, preset pages written.
- "Add warehouse" visible on every plan; over the limit it shows the limit message. Same for "add currency".
- Old offline queues need no special case: every shop that exists at release is Premium.
- Basic hides the Invite tab.
- Every plan can auto-generate barcodes; only label printing is Plus and up.
- Basic has no PDF download, for selling or buying invoices.
- Restoring an old backup without invoice settings may drop that shop to 80 mm: accepted.

## Open questions (owner)

- Prices per plan (not part of this ticket).
