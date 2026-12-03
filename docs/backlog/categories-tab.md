# CAT-1 — Categories: see and move a category's products

**Type:** Feature · **Priority:** Medium · **Labels:** web, api, master-data
**Status:** Done (shipped 2026-12-03, commit `7c33611`). Delete this ticket when you no longer need it.
**Follow-ups:** CAT-2 Brands, CAT-3 Units (same screen), CAT-4 Expense types (entries, read-only). Ticket per tab.

## Why

Today the Categories page lists names: add, rename, delete when unused. To see what is *in* a category the user
must go to Products and set the category filter, and to tidy up (move products from a duplicate or wrong category)
they bulk-edit there. This ticket makes the Categories page the place for that job. Brands, units and shelves get the
same screen later, so build it to be cloned (CLAUDE.md: clone the closest sibling, no second stack).

## What the user gets

1. **The list (as today)** — add, rename, delete when nothing uses it — plus a **product count** per row and one
   extra row **"No category"** for products without one.
2. **Open a category** → its products, in the **same product table as the Products page** (columns, inline edit,
   paging, select). Opening a product opens the same product window. Everything the Products page lets this user
   edit is editable here, with the same permissions.
3. **Move to another category** — select products → "Move to category…" → pick one → the products leave this list and
   show up under the new category. Only the product's `categoryId` changes; stock, prices and history do not.

No tab bar in this ticket: one tab is not a tab bar. CAT-2 (Brands) adds the tabs and settles the page name
(proposal: "Classifications" / «التصنيفات», German to decide) when there is a second tab.

## What already exists (reuse, do not rebuild)

| Need | Already there |
|---|---|
| Add / rename / delete / bulk delete | `apis/category/api.routes.ts` + `CategoryPage.tsx`; delete rules in [master-data-delete](../reference/master-data-delete.md), rename in [master-data-rename](../reference/master-data-rename.md) |
| Products of one category, paged | `GET /products?category=<id>&limit&offset` (server filter in `getProducts`, offline filter in `localHandlers.ts`) |
| Product table with select, bulk edit, transfer | `ProductTableWithActionBar` (props: `products`, `isLoading`) |
| Product window | `ProductModal` as the nested `:productId` route of Products (`App.tsx`) |
| Change category of many products | `POST /products/bulk-edit` with `productPatch.categoryId` — `SEE.productsEdit`, partial success `{ updated, blocked }`, works offline (`applyLocalBulkEditProducts`). Needs no operational warehouse: a category is a product field, not stock. |
| Delete check | `findCategoryDeleteBlocks`: any product row with that `categoryId`. No soft delete exists, so inactive products count — correct. |

## Scope

### API — Done

1. **Product counts — new `GET /categories/product-counts`** → `{ data: [{ categoryId: string | null, count }] }`
   (`null` = no category). One `group by category_id` on `products`, tenant-scoped, restricted to the products this
   user may see (`loadAccessibleProductIds`, same as `getProducts`), so the number matches the list the user opens.
   **Not** part of `GET /categories`: that list is cached under a tenant-only Redis key and the product pages read it
   for names; a per-user count there would break the cache rule in [warehouse.md](../reference/warehouse.md) and
   slow every product page. Same `SEE.categories` gate as the list.
2. **"No category" filter.** `GET /products` gets a named constant for "no category" (`NO_CATEGORY_FILTER_VALUE = '__none__'` in
   `store-domain`, shared with the web) that matches `categoryId` null or empty. The offline filter in `localHandlers.ts`
   learns the same value.

No new write: the move is the existing bulk edit.

### Web — Done

3. **Category detail route** `categories/:categoryId` (and `categories/__none__`) with a nested `:productId` →
   `ProductModal`, like Products. It shows the category name, a back link, and the product table fed by
   `useGetProductsQuery({ category: [id], limit, offset })` with the same pager as `ProductsPage`.
4. **One product-list body, two pages.** Extract the table + pager part of `ProductsPage` so Products and the
   category page render the same component with a fixed filter. Do this as its own refactor commit first (same
   behaviour, tests green), then use it.
5. **Row click inside the category page.** Desktop rows navigate relative (`navigate(productId)`), mobile rows to the
   absolute `/products/:id`. Make mobile relative too, so both open the window over the page they are on; Products
   behaves as before. `ProductModal` closes with `navigate(-1)`, else falls back to `/products`; the fallback must
   go back to the category page when opened from there.
6. **"Move to category…"** in the table's action bar, shown only on the category page and only with
   `SEE.productsEdit`. A small dialog with the category picker (current category excluded) → `bulk-edit` with
   `{ productIds, productPatch: { categoryId } }`. Show `blocked` products by name with the reason. The list refreshes
   through the existing `products` tag; counts refetch too (give the count query the `products` and `categories` tags).
7. **List rows:** count column, "No category" row (not renamable, not deletable), row click → detail route.
   Counts load in their own query, so the list shows names at once, counts a moment later.
8. **Texts** in en, ar, de: count column, "No category", "Move to category…", dialog title / confirm, result toast
   ("{{count}} moved, {{blocked}} not moved"), empty state of a category.

### Out of scope

- Brands, units, shelves, expense types (CAT-2…4) and the tab bar.
- Moving stock or anything warehouse-bound: the category is a label on the product.
- New permissions: reuse `SEE.categories*` and `SEE.productsEdit`. If owners want "can tidy categories" separate
  from "can edit products", that is PERM-1.
- Offline category delete / rename (online-only today, stays so).

## Built differently from the plan (2026-12-03)

- **Open a category** is a link on the count ("Products" column), not a row click: the name cell is inline-renamable,
  so a row click would fight with rename.
- **"No category"** is one link above the list ("No category: 5"), not a fake row: a fake row would need guards in
  select, rename, delete and the state circle.
- **Extract (item 4):** only the pager moved out (`ProductListPager`). The category page reuses
  `ProductTableWithActionBar` + the pager directly; the filters bar stays on Products only. No bigger extract needed.

## Rules to keep

- Every query tenant-scoped; the server enforces `SEE.categories` / `SEE.productsEdit`, not only the UI.
- An employee sees only products stocked in their warehouses (`loadAccessibleProductIds`); counts follow the same rule.
  The delete check stays tenant-wide (a category used by any product is not deletable).
- Bulk edit stays the only write path for the move (one outbox entity, offline replay unchanged).

## Tests

- API `*.pg.test.ts`: counts per category + "no category" for an owner and for a wh-1-only employee (products stocked
  only in wh-2 not counted); other tenant not counted; `category=__none__` returns only products without a category.
- Web: the move dialog calls bulk-edit with only `categoryId` and shows blocked names; offline `category=__none__`
  filter (Dexie test like `offlinePartyNames.dexie.test.ts`).
- Products page unchanged after the extract (existing tests green).
- All: API `typecheck` / `lint:ci` / `test`; web `typecheck` / `lint:ci` / `test` / `checkTranslations.mjs`.

## Docs

- `documentation/openapi.yaml`: `GET /categories/product-counts`, `category=__none__` on `GET /products`.
- `docs/elearning/03-products.md` (Arabic): a short section "الفئات" — open a category, move products.
- `docs/reference/master-data-rename.md` or a new line in `master-data-delete.md` only if a rule changes (none planned).

## Done when

- [x] Categories list shows counts and "No category"; a row opens its products.
- [x] Products of a category can be edited as on Products and moved to another category, online and offline.
- [x] Counts match the opened list for an owner and a single-warehouse employee.
- [x] Docs above updated. - [ ] Ticket deleted.
