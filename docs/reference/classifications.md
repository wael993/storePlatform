# Classifications page (categories, brands, units, expense types)

One page with four tabs: **Categories | Brands | Units | Expense types** (en "Classifications", ar «التصنيفات»,
de "Klassifizierungen"). Each tab lists one kind of master data with a count. You can add, rename, delete it when
unused, and delete several at once. A click on a row opens what the row groups: **products** for categories, brands
and units, **expense entries** for expense types.

Code: web `web/.../components/classification/` (one shared stack). API: categories in `apis/category/`;
brands, units and expense types next to `getBrands` / `getUnits` / `getExpenses` in `apis/api.controller.ts`
(moving them waits for ARCH-STRUCT-1). Rename and delete rules: [master-data-rename](master-data-rename.md),
[master-data-delete](master-data-delete.md). Arabic lesson: `docs/elearning/03-products.md`.

---

## One stack, one config per kind

`classificationKinds.ts` holds `CATEGORY_KIND`, `BRAND_KIND`, `UNIT_KIND`, `EXPENSE_KIND` and `CLASSIFICATION_KINDS`
(the tab order). A kind (`ClassificationKind`) says:

- `resource` (the URL segment and the RTK endpoints' argument);
- its routes, breadcrumbs, texts, and the `seeAdd` / `seeDelete` rights;
- `useCanOpen`: who may open a row;
- `useRows` / `useCreate`: its list and add hooks;
- an optional `texts.description`: categories and brands have one, units and expense types do not;
- an optional `products` block (filter param, product field, "No …" and "Move to …" texts). Kinds with it are
  `ProductGroupingKind`; the products page, the move dialog and the "No …" button only accept those.

A new tab = one more kind plus its routes, not a new set of components. Shelves are not built yet; they would be
one more product kind.

Shared parts: `ClassificationPage` (list), `ClassificationTabs`, `ClassificationProductsPage`,
`MoveToClassificationModal`, `ExpenseTypeEntriesPage`, `useRowCount`, `list/*`. Name and description fields with
their pencils: `list/ClassificationEditableFields.tsx`, used by the desktop row and the phone row. Generic RTK
endpoints: `getClassificationCounts`, `renameClassification`, `updateClassificationDescription`,
`deleteClassification`, `bulkDeleteClassifications`.

## Who sees what

| Kind | Read the list | Tab shown | Rename (+ description) | Delete / bulk delete | Create |
|---|---|---|---|---|---|
| Category | `SEE.categories` | always (page right) | `categories.add` | `categories.delete` | `categories.add` |
| Brand | `SEE.products` | with the products right (`useCanOpenProducts`) | `brands.add` | `brands.delete` | open (product form) |
| Unit | `SEE.products` | with the products right | `units.add` | `units.delete` | open (product form) |
| Expense type | entries right (`SEE.sellingInvoicesEntriesButton`) | with the entries right (`useCanOpenEntries`) | `expenses.add` (also `PATCH /expenses/:id`) | `expenses.delete` | open (entry form) |

The brand, unit and expense rights are children of `SEE.categories`. Owners have them. Saved employee roles get
them only when the owner ticks them. The server checks every right (`ensureSeeIds`); the UI only hides buttons.
On this page, "Add …" follows `seeAdd`; the product and entry forms still create brands, units and expense types
for everyone who can use those forms.

## Counts

| Kind | Endpoint | Counts | Visibility |
|---|---|---|---|
| Category / brand / unit | `GET /<resource>/product-counts` → `{ <id>: string \| null, count }` | products per `categoryId` / `brandId` / `unitId` (`countProductsByField`), `null` = none | products the user may see (`loadAccessibleProductIds`), so the count matches the list the user opens |
| Expense type | `GET /expenses/entry-counts` → `{ expenseId, count }` | expense entries (`countEntriesByExpenseKey`, one `GROUP BY`); entries that stored the internal code count for their type | the user's warehouse scope, like `GET /daily-actions` |

Counts are a separate query, never part of the Redis-cached lists (a per-user number would break the tenant-only
cache key, see [warehouse.md](warehouse.md)). Product counts are tagged `products`, entry counts `daily-actions`, so
they refetch after a move or a new entry. Delete checks are **shop-wide**, not per warehouse.

## Opening a row

- **Desktop:** a click on the row opens it. The pencil starts a rename. Its click stops at the pencil, so it never
  opens the row. A click inside a dialog opened from the row (it bubbles through the portal) is ignored
  (`ClassificationListRow`).
- **Phone:** a tap on the name or description in the row header opens it. The header is an accordion button, so the
  pencils are in the open row's panel (`ClassificationListItemMobil`).
- **Product kinds** → `/<resource>/:id` (and `/<resource>/__none__` from the "No …: N" button above the list): the
  products page uses the same table and pager as Products (`ProductTableWithActionBar`, `ProductListPager`), with
  `ProductModal` as the nested `:productId` route. Closing the modal goes back to the page it was opened from.
- **Expense types** → `/expense-types/:id`: the entries of that type for a period (today / this month / last month,
  default this month), in `PartyActivityTable` with party `expense`. It is read-only: no balance column, no create
  buttons, no filter chips, no "Move to …". The page sends `daily-actions?expense=<id>&expense=<internalCode>` with
  the period (no whole-table read; paging is INV-PAGE-1).

## "No …" filter

`NO_VALUE_FILTER = '__none__'` and `isBlankId` in `store-domain`. `GET /products?category|brand|unit=__none__`
matches a null or blank id (`buildIdFilterClause` on the server, `matchesIdFilter` offline). Expense types have no
"No …": an expense entry always has a type (`api.validator.ts`).

## Moving products

"Move to category / brand / unit…" (needs `SEE.productsEdit`) is the existing `POST /products/bulk-edit` with only
the one id field. It is the only write path, works offline (one outbox entity), and returns partial success; blocked
products are shown by name. Only the product field changes: stock, prices and history stay.

**Units never convert.** Moving a product from "kg" to "g" keeps the same numbers for stock, minimum quantity,
prices and costs. The move dialog says so; the shop fixes quantities itself (stock count).

Expense entries are never moved: that would change past bookkeeping.

## Snapshots

Products store only the id (`brandId`, `unitId`, `categoryId`), and the name is looked up on read, so a rename shows
on products at once. Entries and invoice lines keep the name they saved (`unitName`, invoice line `unit`,
`expenseName`); a rename does not change them, and they never block deleting a unit. Older expense entries store
the type's **internal code** in `expenseId`. Counts, the `expense=` filter (`findExpenseKeys`) and the delete check
(`findUsedExpenseKeys`) all match the id **and** the internal code.

## Offline

- Lists, counts (`expenses/entry-counts` via `countEntriesByExpenseType`), the `__none__` filters and the
  `expense=` filter are answered from Dexie, in the user's warehouse scope (`localHandlers.ts`). `getDailyActions`
  reads offline through the same handler.
- Moving products works offline (bulk edit).
- Rename, description and delete are online-only: the rename / description regex in `isOfflineCapableEndpoint`,
  and `category`, `brand`, `unit`, `expense` in `masterDeleteEntities` (refused, never queued).

## Tests

API: `categoryProducts`, `brands`, `units`, `expenses` `.pg.test.ts` and `brandSee.test.ts` (counts for an owner and a wh-1 employee, `__none__`,
rename and delete rules, refused without the rights). Web: `classificationTabs`, `classificationListRow`,
`classificationListItemMobil`, `moveToClassificationModal`, `offlineCategoryProducts.dexie`,
`isOfflineCapableEndpoint`.
