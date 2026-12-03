# PERF-READ-1 — GET requests that load every daily entry to show a few

**Type:** Performance · **Priority:** High · **Labels:** api, performance
**Related:** [PERF-BAL-1](perf-party-balances.md) (party balances), [INV-PAGE-1](later-tickets.md#inv-page-1--server-side-paging-for-todays-actions) (invoice paging)

## Why

Several GET requests read **every daily entry of the tenant** (in the caller's warehouse scope) and then keep a
handful in Node. "Every entry" means one tenant only: `pgFind(Model, tenantId, …)` always adds the tenant, and
`warehouseFilter` / `warehouseAclFilter` add the warehouse scope. So no other tenant's data leaks. The cost is
size: two years of sales, payments, receipts and expenses on each call, growing every day without a code change,
and an event loop busy filtering rows nobody sees. Where those rows go back in the response (#1, #2), the browser
also receives data the screen never shows.

## Findings (worst first)

| # | Request | Loads today | Needs |
|---|---|---|---|
| 1 | `GET /daily-actions` (`getDailyActions`, `apis/api.controller.ts`) | no paging; but its only caller (Today's Actions) always sends a period (today / month / custom, indexed on `invoice_date`) or a search, so it loads the period, not the table | → INV-PAGE-1 (see step 5) |
| 2 | `GET /expenses` (`getExpenses`) | all entries, attached as `actions` to **every** expense; also part of `sync/bootstrap`, so the offline download carries every expense entry twice | nothing: the web never reads `actions` → drop it |
| 3 | `GET /expenses/:id` (`getExpense`) | all entries, keeps one expense's | `expenseId in (id, internalCode)` in SQL |
| 4 | `GET /products/:id` (`getProduct`) | all entries **and** every inventory row of the scope, keeps one product's | `productId = …` in SQL for both |
| 5 | budget overview (`getBudgetOverview`) | all entries, keeps one product / customer / supplier / partner | the matching id in SQL |
| 6 | `GET partners` (`apis/partner/api.controller.ts`), `GET customers` / `suppliers` (`loadPartyLedger`) | all entries in the ACL scope, to sum balances | per-party sums in SQL. Invoice side already done in PERF-BAL-1 step 3; the entries stay loaded because the response carries `customerEntries` / `supplierEntries` → continue there |
| 7 | `GET /buying-invoices` (`getBuyingInvoices`) | every buying invoice; dates / search / status / supplier filtered in Node | → INV-PAGE-1 |
| 8 | `GET /selling-invoices` (`getInvoices`) | bounded by date only when a date filter is sent | → INV-PAGE-1 |
| 9 | `GET /daily-actions/filter-values` (`getDailyActionFilterValues`) | all entries, to build the dropdown values | `select distinct` per column |
| 10 | web pickers → `GET /customers`, `/suppliers`, `/partners` | every party balance from the whole ledger, plus entries, to fill a dropdown | names only (see step 4) |

Already bounded (no change): project outstanding (`projectId in (…)`), product movements (one product, has a
`shortcut:` note), transfer detail (one reference), invoices looked up by id, the per-customer / per-supplier
entries on the invoice pages (filtered in SQL). `sync/bootstrap` loads the full snapshot on purpose (offline-first);
`daily-actions/excel` exports what the filter selects.

## Scope — one change per finding, in this order

1. **#2 + #3 (expenses).** Drop `actions` from the list. Detail reads its entries through `getDailyActions` with a new
   exact `expenseIds` filter (id and internal code, as matched today), same working-warehouse scope.
   _Code done 2026-12-03. Also fixes a bug: the old in-memory match `action.expenseId === expense.internalCode`
   was true for every non-expense entry when the expense has no internal code (`undefined === undefined`), so such
   an expense listed all sales, payments and receipts. `expenseEntries.pg.test.ts` pins id + legacy code, the
   warehouse scope, tenant isolation and that case (fails on the old code). Migration `0011` adds an index on
   `daily_actions (tenant_id, expense_id)`, so the database reads only that expense's rows. Next: deploy._
2. **#4 + #5.** Same pattern: exact `productIds` / party-id filters on `getDailyActions`; inventory for one product.
   _#4 code done 2026-12-03: `getProduct` reads entries through a `product` filter (`productId` in id / internal code /
   barcode, or `productName`; `productEntryKeys` in `mappings/mapper.ts`) and only that product's inventory rows.
   Migration `0012` indexes `daily_actions (tenant_id, product_id)` and `(tenant_id, product_name)` so the `or` uses an
   index on each side. Same `undefined === undefined` bug as expenses fixed in `filterProductRelatedActions`: a product
   without internal code or barcode listed every entry that has no product (costs).
   Also found: the supplier-name lookup behind `getProduct`, **`GET /products`** and product filter values called
   `getSuppliers`, which computes every supplier balance from the whole ledger (`loadPartyLedger`). Replaced by
   `getSupplierNames` (id + name, same `ensureTenantAccess`). `productDetail.pg.test.ts` pins entries, the bug
   (fails on the old code), the supplier name and the scoped stock._
   _#5 done 2026-12-03 by deletion: `GET /budget-overview` had no caller in the web app and summed entry amounts
   without `rates`. Route, validator, controller method, `calculateWeights`, both `BudgetOverviewResponse` types,
   the `tenantPageAccess` rule and the `openapi.yaml` path + `Budget` tag removed._
3. **#9.** `select distinct` per column, same warehouse scope.
   _Code done 2026-12-03: `findDailyActionFilterValueRows` (`db/repos/dailyActions.ts`) returns one row per distinct
   combination of the 11 dropdown columns (unused `warehouseId` dropped); the Node grouping is unchanged.
   `dailyActionFilterValues.pg.test.ts` was written first and passed on the old code, then on the new._
4. **#10 — party pickers in the web app.** The new selling / buying invoice panels, quick entry, product modal,
   bulk edit and the selling-invoices / dashboard pages call `GET /customers`, `/suppliers`, `/partners` only to
   fill dropdowns. Online, each call computes every party's balance from the ledger (`loadPartyLedger`, PERF-BAL-1)
   and returns their entries; none of these screens reads `totalReceivable` / `totalPayable` or the entries.
   Fix: a names-only read the offline handlers serve too (`localHandlers.ts`), and point the pickers at it.
   Web + API change. (Server side, the same mistake in product lookups is fixed in step 2.)
   _Code done 2026-12-03: `GET /customers|suppliers|partners?view=names` → `loadPartyNames` (`apis/mappings/partyNames.ts`;
   id, name, internal code, newest first, same `ensureTenantAccess`, no ledger). Product lookups from step 2 use it too.
   Web: `useGetCustomerNamesQuery` / `useGetSupplierNamesQuery` / `useGetPartnerNamesQuery` (same cache tags as the full
   lists) in the invoice panels, quick entry, detail modals, Today's actions, product modal, bulk edit and dashboard;
   their props narrowed to `CustomerName` / `SupplierName`. Offline: the same URL returns the Dexie rows without the
   balance pass. Customer / supplier / partner pages keep the full lists. Tests: `partyNames.pg.test.ts`,
   `offlinePartyNames.dexie.test.ts`._
5. **#1 — closed 2026-12-03, moved to INV-PAGE-1.** Today's Actions merges selling, buying, entries and transfers
   into one list, sorts it and pages 30 rows in the browser, so paging the entries alone would break order, page
   count and the Type / Status filters. The request is already bounded by the period (or a search). The real fix is
   one server-side paged feed over all four sources: [INV-PAGE-1](later-tickets.md#inv-page-1--server-side-paging-for-todays-actions).
6. **#6** under PERF-BAL-1, **#7 / #8** under INV-PAGE-1.

## Rules to keep

- Same rows as today for every request, same warehouse scope (`working` vs `acl`), same sort (`createdAt desc`).
- Every query tenant-scoped; no new `ALL_TENANTS` read.
- Response shape change (#2 drops `actions`, #1 adds paging): `documentation/openapi.yaml` describes these responses
  as free objects today; update it when a shape it names changes.

## Tests

- Each step: a `*.pg.test.ts` that seeds two tenants, two warehouses and entries for several ids, and proves the
  request returns exactly the matching rows of the caller's tenant and scope.
- Run `npm run typecheck`, `npm run lint:ci`, `npm test` with `TEST_DATABASE_URL` set.

## Done when

- [ ] Step 1 shipped (expenses).
- [ ] Step 2 shipped (product detail, budget overview deleted).
- [ ] Step 3 shipped (filter values).
- [ ] Step 4 shipped (party pickers read names only, online and offline).
- [ ] Steps 1–4 deployed (run migrations 0011 + 0012 by hand first); #1 / #6 / #7 / #8 tracked in PERF-BAL-1 /
      INV-PAGE-1; this ticket deleted.
