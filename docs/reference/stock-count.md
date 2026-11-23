# Stock count

Counting one warehouse without paper: scan or search a product, type the count, see the
expected count, stop and continue later. Inventory done can make the warehouse's stock exactly
what was found in the store.

Code: `services/api-store-platform/src/db/repos/stockCount.ts` (rules + SQL),
`src/apis/stock-count/` (permissions, validation, routes), `src/shared/files/excel.ts`
(`generateStockCountExcel`). API: `/api/data/stock-count` in `documentation/openapi.yaml`.

## Who and where

- Tenant page `STOCK_COUNT`: off by default; a super admin enables it per tenant (Tenants list).
  The API refuses every `/stock-count` call without it; the web hides the menu item and route.
  The web also needs Products, and `STOCK_COUNT` in `VITE_TENANT_ACTIONS_ENABLED` when that env is set.
- SEE `products.edit.quantity` on every endpoint.
- Exactly one selected warehouse (`requireOperationalWarehouseId`). Combined view gets a message and
  the API refuses every count call, so combined view can never post a stock change.
- Online only: no outbox, no sync replay. The open count lives on the server, so a refresh,
  logout or another browser in the same warehouse continues it.
- The cost card needs `products.buyingPrice`; without it the API returns `costTotal: null`.

## Data

| Table | Holds |
| --- | --- |
| `store.stock_counts` | `countId`, `warehouseId`, `status` (`open` / `applied` / `closed`), `closedAt` |
| `store.stock_count_lines` | one row per product and count: `expectedQuantity`, `countedQuantity` |

- One open count per warehouse: partial unique index `stock_counts_one_open_per_warehouse`.
  Two racing "Start" clicks get the same count.
- One line per product: unique (`tenantId`, `countId`, `productId`). A second scan updates the line.
- Both tables are **not** in tenant backups (`EXCLUDED_TABLES`): adding them would change the
  backup fingerprint and every existing backup file would stop restoring. The stock result of a
  count lives in `inventories` + `stock_movings`, which are backed up.

## Counting

- Search = the selling-invoice product search, fed with the whole tenant catalog (like buying),
  so a product never stocked here can be counted (expected 0).
- `expectedQuantity` = this warehouse's `inventory.quantity` at the **first** save of the line.
  Editing the count keeps it. To recount from scratch: remove the line and scan again.
- The first save sends the expected count that was on screen. If stock moved since the form
  opened (a sale or purchase), nothing is saved (`STOCK_COUNT_EXPECTED_CHANGED`) and the form
  reopens with today's number, so "Correct" never confirms a number the sale already changed.
- The list shows count, expected and **stock now** (this warehouse's quantity today, read-only).
  After a sale, stock now drops while count and expected stay: Apply adds count − expected to it.
- Count: 0 … 999,999, fractions allowed (`10.5`; same precision as invoices, stock moves and
  warehouse transfers). The ceiling stops a barcode scanned into the count box (8–13 digits)
  from becoming stock.
- Line writes lock the count row `FOR SHARE`; close locks it `FOR UPDATE`. A line write after
  the count closed fails with `STOCK_COUNT_NOT_OPEN`.

## Cards (every line, not the page on screen)

| Card | Value |
| --- | --- |
| Scanned products | number of lines |
| Scanned cost | Σ counted × this warehouse's `averageCost`, primary currency. Lines without `averageCost` are left out (not 0) and counted in `costMissingCount`. |
| Scanned sell | Σ counted × `retailPrice`, per product price currency (`sellTotals`); the web converts with the display-currency helper. Deleted products are counted in `sellMissingCount`. |

The cards never change cost or price.

## Inventory done

`POST /stock-count/{countId}/close` with `{ apply }`, one transaction:

- `apply: true` — the warehouse then matches the store:
  - scanned product (still existing): `quantity += counted − expected` (`adjustInventoryQuantity`,
    `allowNegative`). A sale or purchase posted after the scan therefore stays counted.
  - product **not scanned** whose stock here is not 0 (also negative): `quantity → 0`. It was not
    found in the store. These rows are locked first, so a sale during the close cannot leave a rest.
  - every real difference writes one stock moving `adjustment_in` / `adjustment_out`
    (`quantity` = |difference|, `unitCost` = the row's `averageCost`, `referenceType: stock_count`,
    `referenceId` = `countId`). Equal lines write no moving. `lastCountDate` is set on every
    touched row. `averageCost` is not recalculated. Other warehouses are never touched.
  - Status → `applied`.
  - The dialog loads `GET /stock-count/{countId}/unscanned` when it opens: the products Apply would
    set to 0 (name, barcode, stock now; red line, expandable) and a fingerprint of that exact set.
    Apply sends the fingerprint back; the server locks the unscanned rows and refuses with
    `STOCK_COUNT_UNSCANNED_CHANGED` (nothing changed, count stays open) when the set differs, even
    at the same size (another browser scanned one and removed another). The web reloads the list.
- `apply: false` — status → `closed`, stock unchanged.
- Idempotent: the count row is locked first; a second click or a retry finds it closed and
  returns it unchanged. No client id needed: the count id is the identity. The success message
  follows the returned `status`, not the button pressed (after a lost reply the other button may
  already have closed it).
- A deadlock with a sale (`40P01`) reruns the whole close transaction (`inTransaction`).
- A count may take stock below zero or below reserved: the count is the truth.
- Unscanned products change only with `apply: true` (→ 0).

After closing, the last closed count stays exportable.

## Excel

`GET /stock-count/{countId}/excel?lang=en|ar|de`: every line — product name, barcode, count,
expected count, stock now (`الرصيد الآن`), match (yes when count = expected; Arabic header `مطابق`). Headers are translated
on the server because the file is built there.

## Not in scope

Changing cost / price / averageCost · offline counting ·
more than one open count per warehouse · unit conversions · history of older closed counts.

## Limits

- `shortcut:` apply runs the whole sheet in one transaction; split into batches if counts reach
  thousands of differences (it holds those inventory rows locked while it runs).
