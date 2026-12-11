# PERF-BAL-1 — Party balances and currency checks without loading the whole invoice history

**Type:** Performance · **Priority:** High · **Labels:** api, performance, money
**Source:** [perf-diagnostics.md → Results](perf-diagnostics.md#results) (Render log 2026-11-28 21:04 → 11-29 09:48)

## Why

For **oneDollar**, four endpoints return a few kb and still take seconds, because each one reads every
invoice of the tenant on every call:

| Endpoint | median | p90 | DB median | kb |
|---|---|---|---|---|
| GET customers | 3.8 s | 7.7 s | 1.9 s | 17 |
| GET suppliers | 4.5 s | 10.6 s | 2.5 s | 3 |
| GET dashboard/party-balances | 10.3 s | 13.3 s | 8.7 s | 0 |
| GET currency-settings | 3.9 s | 7.8 s | 5.3 s | 1 |

The slow queries in the log hit `invoice_items`, `invoice_currency_amounts`, `invoice_tenders` and the
buying-invoice child tables. Event-loop stalls of 2.6–3.9 s line up with customers / suppliers calls, so
every other tenant waits too. The cost grows with history: it gets worse every day without a code change.

## Cause

**Part A — balances** (`customers`, `suppliers`, `dashboard/party-balances`):
`loadPartyLedger` (`services/api-store-platform/src/apis/mappings/partyLedger.ts`) loads, per request:

- every selling invoice and every buying invoice in the caller's warehouse ACL, **with all child tables**
  (`pgFind` without `select` also loads `invoice_items` and tenders),
- every daily action (`getDailyActions(…, {}, 'acl')`),

then `customerReceivable` / `supplierPayable` sum them in Node for each party
(`buildCustomerInvoiceSummary` / `buildSupplierInvoiceSummary` in `apis/api.controller.ts`).
Callers: `getCustomers` (`apis/customer/api.controller.ts`), `getSuppliers` (`apis/supplier/api.controller.ts`),
`getDashboardPartyBalances` (`apis/customer/api.controller.ts`).

The sum reads only these invoice fields: `status`, `paymentType`, `paymentStatus`, `customerId` / `supplierId`,
and the primary `currencyAmounts` entry (`amount`, `paidAmount`), falling back to `amount` / `paidAmount` /
`totalAmount` (`getPrimaryInvoiceCurrencyAmounts`, `shared/invoiceCurrency.ts`). Line items and tenders are never read.

**Part B — currency-settings:** `getCurrencySettings` (`apis/setting/api.controller.ts`) calls
`findCurrencyDeleteBlocks` (`shared/deleteBlock.ts`) to set `isDeletable` on each secondary currency.
It loads every selling and buying invoice that uses one of those currencies (with `currencyAmounts` and `tenders`),
every daily action and cash-ledger entry in them, and the employees, just to learn **whether at least one** exists.
For a tenant with a secondary currency that is nearly the whole history, on a request every page load makes.

## Scope

Ship in three steps, each on its own, each smoke-tested on staging before the next.

1. **Project the ledger read (small, same results).** In `loadPartyLedger`, pass a `select` listing only the
   fields above (plus `currencyAmounts`). `pgFind` then skips `invoice_items` and the tender tables
   (`skipChildren` in `db/filterQuery.ts`). No money logic changes.
   _Done 2026-11-30, then replaced by step 3 (SQL totals) before deploy: no invoice rows are loaded any more.
   `dashboardPartyBalances.pg.test.ts` keeps a cancelled invoice that must not count._
2. **Currency delete check as an existence check (Part B).** Answer "which of these currency ids is used at
   least once, and where first" in SQL (`exists` / `select distinct currency_id … where currency_id = any(…)`,
   tenant-scoped) instead of loading rows. Keep the reason order (`invoice` → `buyingInvoice` → `dailyAction`
   → `cashLedger` → `employee`) and the `DeleteBlockReason` values unchanged.
   _Code done 2026-11-30: `findCurrencyDeleteBlocks` (`shared/deleteBlock.ts`) checks each currency id source by
   source in that order with `pgFind(…, { select: '_id', limit: 1 })` (no child rows, stops at the first hit) instead of
   loading every matching row. `currencyDeleteBlocks.pg.test.ts` pins every reason, the order, tenant isolation and
   "unused"; it passed on the old code before the change and on the new code after. Next: deploy + Deploy-log row._
3. **Balances as SQL aggregates (Part A, the real fix).** Sum invoice totals per party in SQL
   (`group by customer_id` / `supplier_id`, excluded statuses filtered in SQL, warehouse ACL as today), and the
   daily-action entries per party, type and currency. Convert the per-currency entry sums in Node with the
   existing helpers (`sumActionAmounts`, `openingBalancePrimary`, the `rates` from `loadCashCurrencyRates`) —
   no new FX math in SQL. Amounts stay `numeric` strings until the existing helpers read them.

Out of scope: the party detail page (`getCustomer` / `getSupplier`, one party, already bounded), catalog payload,
Redis TTL, paging the invoice lists ([INV-PAGE-1](later-tickets.md)).

## Rules to keep

- Same numbers as today, to the cent, for every party: `totalReceivable` / `totalPayable`, the cross-terms
  (a customer who is also a supplier), opening balances, and the `SEE.customersTotalReceivable` /
  `SEE.suppliersTotalPayable` checks (`partyBalanceSee.test.ts`).
- Warehouse ACL scope stays (`warehouseAclFilter`); every query stays tenant-scoped.
- No response shape change, so no `openapi.yaml` or `docs/reference/*` change. If one is needed after all, update both.

## Tests

- **Before step 3 — done 2026-11-30:** `src/test/partyBalances.pg.test.ts` pins today's numbers (hand-worked in its
  comments) for an owner and a wh-1-only user: excluded statuses, partial, first currency row without a primary flag,
  entries matched by internal code / the payment-on-supplierId and receipt-on-customerId rules, SYP entries with and
  without a rate snapshot, opening balances both ways, a party that is customer and supplier, the dashboard split, and
  the entry lists. Counting void invoices makes it fail (931 instead of 154). Not covered: an invoice without currency
  rows (the model refuses to write one now, so only old data can hit that fallback).
  **Step 3 code done 2026-11-30** (after a local benchmark: 10,000 selling + 1,000 buying invoices, 3 lines each —
  invoice part 14.2 s before step 1, 2.4 s after step 1, 0.04 s as SQL totals; `GET customers` 2.6 s → 0.23 s).
  `sumPartyInvoiceTotals` (`db/repos/invoices.ts`) sums invoiced / paid per party in one query per table (lateral join
  picks the primary currency row, else the first; excluded statuses from `BALANCE_EXCLUDED_INVOICE_STATUSES` in
  `shared/constants.ts`, also used by the Node summaries). `partyLedger.ts` adds the entries with the existing
  `buildCustomer/SupplierInvoiceSummary([], entries, rates)`. `groupInvoicesByPartyId` deleted (no caller left).
  Tests: the pinned numbers above stay green; a cross-check proves SQL = Node summary for every seeded party (incl.
  primary row in second position and fractional amounts) and fails when the primary ordering is dropped. Note the response includes each party's entries
  (`customerEntries` / `supplierEntries`, used by `CustomerModal` / `SupplierModal`), so daily actions stay loaded in Node.
- Original plan: a `*.pg.test.ts` that seeds one tenant (customers, suppliers, a party who is both, draft /
  cancelled / void / partial / credit invoices, entries in two currencies, opening balances, two warehouses with
  an ACL user) and stores today's `getCustomers` / `getSuppliers` / party-balances output. Step 3 must return the
  same output. Extend `dashboardPartyBalances.pg.test.ts` if it fits.
- Step 2: `deleteBlock.test.ts` cases stay green; add one where only an employee salary uses the currency.
- Run `npm run typecheck`, `npm run lint:ci`, `npm test` with `TEST_DATABASE_URL` set.

## Done when

Checked against the Render log 2026-12-05 23:02 → 12-07 18:37 UTC (oneDollar, 200 responses):

- [x] Step 1 deployed: no `invoice_items` slow queries under customers / suppliers / party-balances (0 in the log).
- [x] Step 2 deployed: currency-settings median **264 ms** (p90 1.0 s; was 2.8 s). `poolWaiting` on 8 of 124 calls,
      all in page-load bursts, not caused by it.
- [ ] Step 3 deployed: customers median **238 ms**, suppliers **232 ms** ✓ (were 4.0 / 4.6 s).
      **party-balances median 2.0 s, p90 2.6 s — misses < 1 s** (was 13.3 s). `loopLagMax` > 1 s still happens
      (21 minutes > 2 s, worst 3.8 s); 12 of party-balances' 14 calls ran in one of those 21 minutes, so not ✓ yet
      (see [perf-diagnostics.md → Second window](perf-diagnostics.md)).
- [ ] Numbers checked against the step-0 snapshot on staging; this ticket deleted.

## Open: the SQL totals are slow on prod

`dashboard/party-balances` spends its time in `sumPartyInvoiceTotals` (`db/repos/invoices.ts`): the
`select "store"."invoices"."customer_id" as party_id, sum(chosen.amount) … join lateral (…)` query took
1.3–2.8 s on prod with `poolWaiting=0`, against 0.04 s in the local 10,000-invoice benchmark. So it is the plan,
not the pool. Next: run `explain (analyze, buffers)` of that query for oneDollar on prod (read-only) and check
the indexes the lateral join needs (`invoice_currency_amounts (invoice_row_id)`, `invoices (tenant_id, status)`).
customers / suppliers run the same function and are fast at the median, so compare their plans too.
