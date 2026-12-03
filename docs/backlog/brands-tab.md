# CAT-2 — Brands tab: list, rename, delete, see and move a brand's products

**Type:** Feature · **Priority:** Medium · **Labels:** web, api, master-data, permissions
**Status:** Done (shipped 2026-12-03, commits `6f7f56d`, `202e982`, `5b59297`). Delete this ticket when you no longer need it.
**Depends on:** CAT-1 (Categories: see and move a category's products) · **Follow-ups:** CAT-3 Units, CAT-4 Expense types

## Why

Brands can only be created today (product form, quick add). There is no screen to see them, fix a typo, delete an
unused one, or see which products carry a brand. CAT-1 built that screen for categories; this ticket gives brands the
same screen and adds the tab bar, because the page now has two tabs.

## What the user gets

1. **A tab bar** on the Categories page: **Categories | Brands**. The page gets its shared name (see Open questions).
2. **Brands tab** — the same list as Categories: name, description, product count, created at; add, rename, delete
   when unused, bulk delete; one link **"No brand: N"** above the list.
3. **Open a brand** (click its count) → its products in the same product table, with "Move to brand…".
   Only the product's `brandId` changes.

## What exists today (checked 2026-12-03)

| Need | Categories (CAT-1) | Brands now |
|---|---|---|
| List | `GET /categories` (Redis-cached) | `GET /brands` (Redis-cached, `buildBrandListKey`), in `api.controller.ts` |
| Create | `POST /categories` | `POST /brands` (client id, unique name case-insensitive) |
| Rename | `PATCH /categories/:id/name` via `renameRecord` | **missing** |
| Delete / bulk delete | `DELETE /categories/:id`, `POST /categories/bulk-delete`, `findCategoryDeleteBlocks` | **missing** |
| Delete flags on rows | `withCategoryDeleteFlags` → `isDeletable`, `deleteBlockReason` | **missing** |
| Product counts | `GET /categories/product-counts` → `countProductsByCategory` | **missing** |
| "None" filter on `GET /products` | `category=__none__` (`NO_CATEGORY_FILTER_VALUE`) | `brand=<id>` only |
| Move products | `bulk-edit { categoryId }` | `bulk-edit { brandId }` already works, online and offline |
| Permissions | `SEE.categories`, `categories.add`, `categories.delete` | none: `COLLECTION_NAMES.BRANDS` is gated by `SEE.products` (`seePermissions.ts`) |
| Product rows | — | carry `brandId` only; the name is looked up on read (`brandNameById`), so a rename shows everywhere at once |
| Web | `CategoryPage` + 8 list components in `components/category/list/` | no page, no list |

## Scope

### Step 1 — make the CAT-1 parts work for any product grouping (refactor, own commit) — Done

Brands is the second user, units (CAT-3) and shelves follow. Copying eight list components per tab would be three
stacks of the same screen. So first turn the CAT-1 parts into one, with a small config per kind
(`category` | `brand`): id field, list/rename/delete hooks, i18n keys, `SEE` ids, product filter field.

- `countProductsByCategory` → `countProductsByField(tenantId, productIds, 'categoryId' | 'brandId')`.
- `NO_CATEGORY_FILTER_VALUE` / `hasNoCategory` → `NO_VALUE_FILTER = '__none__'` / `isBlankId` in `store-domain`
  (same value, so links and offline data stay valid); the "none" branch of the category filter in `getProducts` and
  `filterProducts` (offline) becomes one helper used by `category` and `brand`.
- `CategoryProductsPage`, `CategoryProductCountLink`, `MoveToCategoryModal` and the `components/category/list/*`
  components take the kind config. Categories must look and behave exactly as after CAT-1.

Same behaviour, all tests green, before any brand code.

### Step 2 — API (brands) — Done

Brand code stays next to `getBrands` in `apis/api.controller.ts` (moving it waits for ARCH-STRUCT-1).

1. `PATCH /brands/:id/name` → `renameRecord` (trim, refuse empty, unique case-insensitive ignoring itself).
2. `DELETE /brands/:id` and `POST /brands/bulk-delete` (partial success `{ deleted, blocked }`), blocked when any
   product row of the tenant uses the brand (`DeleteBlockReason.products`), shop-wide, not per warehouse.
3. `GET /brands` rows get `isDeletable` / `deleteBlockReason` like categories. **Careful:** the list is Redis-cached
   per tenant. The flags are tenant-wide, so caching them is allowed, but every product write that changes `brandId`
   (create, edit, bulk edit, import, delete) must already invalidate the tenant cache. Check this; if a path does not,
   compute the flags outside the cached part, as categories do.
4. `GET /brands/product-counts` → same shape and visibility rule as the category counts (`loadAccessibleProductIds`).
5. `GET /products?brand=__none__` → products without a brand.
6. Every write calls `redisCache.invalidate(tenantId)` after commit (rule in [warehouse.md](../reference/warehouse.md)).

### Step 3 — permissions — Done

New ids `brands.add` and `brands.delete` as children of `SEE.categories` in `seeCatalog.ts`, so no new tenant page.
The server checks them on rename, delete and bulk delete (`ensureSeeIds`). Reading brands stays on `SEE.products`
(the product form needs the list). Creating stays as today (`postBrand` has no extra flag; quick add from the product
form must keep working). Owners get the new ids automatically (`defaultSeeIds`); employees with stored rights do not
get them until the owner ticks them, which is the safe default. Add both to the roles screen texts.

### Step 4 — web — Done

1. **Tab bar** above the list, shared by both tabs: tabs are links to `/categories` and `/brands`, so existing links
   and bookmarks keep working. Brands tab shown with `SEE.categories` + `SEE.products`.
2. **Routes** `/brands`, `/brands/:brandId` with nested `:productId` → `ProductModal` (close goes to the parent path,
   as fixed in CAT-1), same guards as the category routes.
3. **Brands list** = the step-1 list with the brand config. **"No brand: N"** link above it.
4. **Brand page** = the step-1 products page with `brand: [id]`, action **"Move to brand…"** → `bulk-edit { productIds, brandId }`.
5. **Offline:** list and counts and `brand=__none__` answered from Dexie (as categories). Rename and delete stay
   online-only (master-data rule). Move works offline through bulk edit.
6. **Texts** in en, ar, de: tab names, page name, brand list columns, "No brand", "Move to brand…", move dialog,
   result toasts, delete/rename messages, the two permission names.

### Out of scope

- Units, shelves, expense types (CAT-3, CAT-4). Units need a rule first: moving a product to another unit does not
  convert its quantities.
- Brand logos, brand fields beyond name and description.
- Renaming the route `/categories`.

## Rules to keep

- Every query tenant-scoped; the server enforces `brands.add` / `brands.delete`, not only the UI.
- Counts follow the user's product visibility; the delete check is shop-wide.
- Bulk edit stays the only write path for moving products.

## Tests

- API `*.pg.test.ts`: rename (empty refused, duplicate refused, own case change allowed); delete blocked while a
  product uses the brand, allowed after moving it away; bulk delete partial success; counts for owner and wh-1
  employee; `brand=__none__`; an employee without `brands.delete` is refused (403).
- Web: the move dialog sends only `brandId`; offline counts and `brand=__none__` (Dexie); the tab bar shows Brands only
  with the right flags.
- Step 1: all existing CAT-1 tests green without changing what they assert.
- All: API `typecheck` / `lint:ci` / `test`; web `typecheck` / `lint:ci` / `test` / `checkTranslations.mjs`.

## Docs

- `documentation/openapi.yaml`: the four new brand endpoints, `brand=__none__`.
- `docs/reference/master-data-delete.md` and `master-data-rename.md`: add brand rows.
- `docs/elearning/03-products.md` (Arabic): the tab bar and a «العلامات التجارية» section.

## Decisions (2026-12-03)

1. **Page name:** en "Classifications", ar «التصنيفات», de "Klassifizierungen" — nav item, page header and the
   `SEE.categories` label.
2. **Permissions:** `brands.add` / `brands.delete` as children of `SEE.categories` (no new tenant page).

## Progress

- **Step 1 done (2026-12-03):** shared parts live in `web/.../components/classification/` (`classificationKinds.ts`
  holds `CATEGORY_KIND`; a brand tab = one more kind). Generic RTK endpoints `getProductCounts(resource)`,
  `renameClassification`, `deleteClassification`, `bulkDeleteClassifications` (same URLs and bodies as before).
  `NO_VALUE_FILTER` / `isBlankId` in `store-domain`; `buildIdFilterClause` in `getProducts` and `matchesIdFilter`
  offline already accept `brand=__none__`; offline `brands/product-counts` is answered. The category counts response
  keeps `{ categoryId, count }` (CAT-1 is live). Step 2 still needs: brand rename in the online-only regex of
  `isOfflineCapableEndpoint`, and a check that `DELETE brands/:id` is never queued offline.

- **Step 2 done (2026-12-03):** `GET /brands` rows carry `isDeletable` / `deleteBlockReason` (stamped outside the
  cache, like categories); `GET /brands/product-counts`, `PATCH /brands/:id/name`, `DELETE /brands/:id`,
  `POST /brands/bulk-delete { brandIds }` in `apis/api.controller.ts` + `api.routes.ts`. The "in use" check is a
  `SELECT DISTINCT` over the asked ids (`findUsedGroupIds`), not a read of every product row. `brands.add` /
  `brands.delete` are in the **API** catalog under `SEE.categories` and checked on rename / delete; web `seeFlags`
  and the roles screen follow in step 3. Offline: brand rename and delete are online-only (rename regex in
  `isOfflineCapableEndpoint`, `brand` in the master-delete set). Tests: `brands.pg.test.ts`, offline brand counts
  and refused offline delete. Docs: openapi, master-data-delete / -rename.

- **Step 3 done (2026-12-03):** web `seeFlags` has `brandsAdd` / `brandsDelete`. The roles screen needs no code: it
  draws the server catalog, so the two rights show as sub-rows under Categories with their own checkbox, labelled
  "Can add and rename brands" / "Can delete brands" (en, ar, de). Unticking Categories clears them (tree rule, also
  enforced on save by `sanitizeSeeIdsForSave`). Owners get them; saved employee roles do not until ticked
  (`brandSee.test.ts`). Arabic lesson `13-users-permissions.md` mentions them. The `SEE.categories` label
  ("Can see Categories page") changes with the page name in step 4.

- **Step 4 done (2026-12-03):** `BRAND_KIND` + `CLASSIFICATION_KINDS` in `classificationKinds.ts`; tab bar
  `ClassificationTabs` (tabs are the routes `/categories`, `/brands`; Brands only with `useCanOpenProducts`). Routes
  `/brands`, `/brands/:id` (+ `:productId` → `ProductModal`), keyed per tab so the shared page never keeps state across
  tabs. Page name "Classifications" via `components.pageHeaders.classifications` (nav, breadcrumbs, tenant page list,
  role label); the side menu highlights it on `/brands` too (`TopBar` `navPathname`). Adding a category or brand now
  shows an error toast instead of failing silently. Tests: `classificationTabs.test.tsx`, brand case in
  `moveToClassificationModal.test.tsx`. Arabic lessons 01, 03, 13 and the README use «التصنيفات».

## Done when

- [x] Step 1 merged with Categories unchanged.
- [x] Brands can be listed, renamed, deleted when unused, and their products seen and moved, online (move also offline).
- [x] Rename/delete refused on the server without the new rights.
- [x] Docs above updated. - [ ] Ticket deleted (once shipped).
