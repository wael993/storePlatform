# Product movements (product modal)

A read-only table under the product modal's top section. It lists every stock movement of the
product. Online only. No sorting, no filters. The invoice number opens that invoice in view mode
(`InvoiceDetailModal` / `BuyingInvoiceDetailModal`, the same modal as the invoice list's eye icon);
its edit pen switches to edit mode with `SEE.sellingInvoicesEdit` / `SEE.invoicesBuyingEdit`. A transfer
row's reference opens `WarehouseTransferDetailModal`. Closing or saving either invalidates the `product` tag, which reloads
the product header (current stock) and this history; invoice saves alone don't touch that tag.

- API: `GET /api/data/products/:id/movements?page=` → `{ rows, page, pageSize: 30, total }`
  (`ProductController.getProductMovements`, pure logic in
  `apis/productHelper/productMovements.ts`).
- Web: `components/product/ProductMovementsTable.tsx` in `ProductModal`'s `listSection`.
  It refetches every time the modal opens (`refetchOnMountOrArgChange`), and the warehouse
  scope is part of the cache key. Styled like the invoice list (white rows, a colored kind badge, the same pager).

## Source

`stock_movings` only. Nothing new is written, so this feature has no write path, no outbox and
no sync replay. Rows are tenant-scoped and follow the caller's warehouse scope (`warehouseFilter`):
one warehouse, or every accessible warehouse in the combined view. A product outside the caller's
accessible products returns an empty page.

| Moving `type` | Kind shown | Badge color |
| --- | --- | --- |
| `sale` | Selling | `INVOICE_KIND_BADGE.selling` |
| `purchase` | Buying | `INVOICE_KIND_BADGE.buying` |
| `return_in` (cancelled/edited selling invoice), `return_out` (cancelled/edited buying invoice) | Reversal | red `#FEE2E2` / `#DC2626` |
| `transfer_in` / `transfer_out` | Transfer | blue `#DBEAFE` |
| `adjustment_in` / `adjustment_out` (stock count) | Adjustment | purple `#F3E8FF` |
| none: computed | Opening stock (ar «رصيد افتتاحي») | indigo `#E0E7FF` |

**Opening stock** is the oldest row (last on the last page). Creating or importing a product with a
quantity writes no moving, so the row shows `stockBeforeMovings` (store-domain): today's scoped stock
minus every moving. It is left out when that is 0. Date = the earliest scoped inventory row's
`createdAt`. Warehouse only when one inventory row is in scope. No price or value.

Quantity and movings are read in one repeatable-read snapshot (`withSnapshot`), so a sale committing in between can't shift the balance.
Stock quantities are rounded to 6 decimals (`roundStockQuantity`), so fractional sales leave no opening row of float noise.

Order: `createdAt desc, seq desc`. `seq` breaks ties, because an invoice edit writes the reversal
and the new sale in one transaction. Date = the moving's `createdAt` (when stock moved), not the
invoice's `issuedAt`.

## Columns

| Column | From |
| --- | --- |
| Quantity | Signed: + in, − out (`signedMovingQuantity`, store-domain) |
| Stock after | `stockAfterEachMoving` (store-domain): walks **back** from today's scoped inventory quantity over every moving in scope, then slices the page |
| Stock value after | `stockValueAfterEachMoving` (store-domain): Σ over warehouses of quantity × average cost after the moving. Walks **back** from today's inventory rows (quantity + `averageCost` per warehouse): a purchase / transfer_in is undone with the inverse of `averageCostAfterPurchase` (`db/repos/inventory.ts`); a sale / transfer_out / count moving recorded the average at that moment and re-anchors it; other movings leave the average. Every row, opening included; the newest equals today's stock value. Empty when a warehouse held stock at an unknown cost (e.g. an older purchase emptied the stock, so the earlier average left no trace). Primary currency, shown with the primary code |
| Unit price | Selling rows: the invoice line with the same product **and** quantity. No such line (invoice edited since) → empty. A reversal (`return_in`) is priced only when the invoice is `cancelled`, because an edit replaces the lines. Other rows: the moving's `unitCost` (primary, shown with the primary code) |
| Invoice no., customer/supplier, payment type | The referenced `invoices` / `buying_invoices` row. `invoiceId` + `invoiceKind` (`selling` / `buying`) are sent only when that row exists and is visible; the web links the number then. Transfer rows carry `transferId` (the moving's `referenceId`) and show `#` + its last 8 characters as a link. Other rows without an invoice (count, deleted invoice): `#` + the last 8 characters of `stockMovingId`; the opening row shows a clock icon |
| User | The moving's `createdBy` (who posted the invoice, transfer or count); opening row: the oldest inventory row's `createdBy` |
| Warehouse | `warehouses.name` |
| Last update | The invoice's `updatedAt`, else the moving's `createdAt` |

The unit price is stored in the primary currency. The web shows it in the invoice currency with the
rate saved in the invoice's `currencyAmounts` (`getInvoicePdfCurrencyAmounts`, the same rate the
invoice PDF uses for lines). If that currency isn't saved on the invoice, it shows primary.

## Permissions (server-side)

- Selling-invoice fields load only with `canSeeResource(INVOICES)` (`SEE.sellingInvoices`).
  Buying-invoice fields load only with `canSeeResource(BUYING_INVOICES)`.
  Without them the row still shows kind, quantity, stock and warehouse.
- `SEE.productsBuyingPrice` is required for: the unit price of buying, reversal-of-purchase,
  transfer and adjustment rows, and stock value after. The selling price is not hidden.

## Known limits

- Cancelling a selling invoice **deletes** its `sale` movings (`deleteSaleStockMovingsForInvoice`)
  and keeps the `return_in`. A cancelled sale therefore shows only a Reversal row, and an edited
  sale shows Reversal + the new Selling row without the original. Follow-up ticket in
  [`../backlog/product.md`](../backlog/product.md) (PROD-MOV-2).
- A quantity change without a moving (product edit, data from before the Postgres cutover) has no
  row of its own. It ends up in the opening-stock row, and older rows shift. Because the balance
  walks back from today, the newest row is always right.
- Deleting an invoice keeps its movings, so their rows have no invoice number, party or payment type.
- All of a product's movings in scope are loaded to compute the balance (`shortcut:` comment in
  `getProductMovements`). Move to a SQL window function if one product reaches tens of thousands of movings.
