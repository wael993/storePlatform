# CAT-3 — Units tab: list, rename, delete, see and move a unit's products

**Type:** Feature · **Priority:** Medium · **Labels:** web, api, master-data, permissions
**Status:** Done (shipped 2026-12-03, commits `63d8635`, `70eb54c`). Delete this ticket when you no longer need it.
**Depends on:** CAT-2 (Brands tab, shared Classifications screens) · **Follow-ups:** CAT-4 Expense types

## Why

Units (piece, kg, box…) can only be created today (product form, quick add). There is no screen to see them, fix a
typo, delete an unused one, or see which products use a unit. CAT-2 made the Classifications screens work for any
product grouping; this ticket adds units as the third tab, using the same screens.

## What the user gets

1. **A third tab** on the Classifications page: **Categories | Brands | Units**.
2. **Units tab**: the same list as Brands: name, product count; add, rename, delete when unused, bulk delete. A
   **"No unit: N"** button above the list. Click a row to open its products.
3. **Open a unit** → its products in the same product table, with **"Move to unit…"**. Only the product's `unitId`
   changes. **Quantities, prices and costs are not converted** (see Rules).

## What exists today (checked 2026-12-03)

| Need | Brands (CAT-2) | Units now |
|---|---|---|
| Model | `brands`: name, description | `units`: `unitId`, `name`, `internalCode`. **No `description` column** |
| List | `GET /brands` (Redis, `buildBrandListKey`), flags stamped outside the cache | `GET /units` (Redis, `buildUnitListKey`), `getUnits` in `apis/api.controller.ts`, no flags |
| Create | `POST /brands` | `POST /units` (client id, unique name case-insensitive) |
| Rename / description | `PATCH /brands/:id/name`, `/description` | **missing** |
| Delete / bulk delete | `DELETE /brands/:id`, `POST /brands/bulk-delete`, `findBrandDeleteBlocks` | **missing** |
| Product counts | `GET /brands/product-counts` → `countProductsByField('brandId')` | **missing** |
| Filter on `GET /products` | `brand=<id>` / `__none__` (`buildIdFilterClause`) | **missing** (no `unit` filter) |
| Move products | `bulk-edit { brandId }` | `bulk-edit { unitId }` already works, online and offline (`BulkEditModal`) |
| Read right | `SEE.products` | `SEE.products` (`seePermissions.ts`: `COLLECTION_NAMES.UNITS`) |
| Product rows | `brandId`, name looked up on read | `unitId`, name looked up on read (`unitNameById`), so a rename shows on products at once |
| Entries / invoices | — | daily actions save `unitId` + `unitName`; invoice lines save `unit` (text). Both are snapshots |
| Offline | Dexie `brands`, counts and `__none__` answered locally | Dexie `units` table and `GET units` exist; no counts, no filter |

## Scope

The stack exists; this is mostly a third `ClassificationKind` (`UNIT_KIND` in `classificationKinds.ts`) and the API
endpoints next to `getUnits` in `apis/api.controller.ts` (moving them waits for ARCH-STRUCT-1).

### Step 1 — API — Done

1. `PATCH /units/:id/name` → `renameRecord` (trim, refuse empty, unique case-insensitive ignoring itself).
2. `DELETE /units/:id` and `POST /units/bulk-delete` (partial success `{ deleted, blocked }`), blocked while any
   product of the tenant uses the unit (`DeleteBlockReason.products`, `findUsedGroupIds({ field: 'unitId' })`),
   shop-wide, not per warehouse.
3. `GET /units` rows get `isDeletable` / `deleteBlockReason`, stamped outside the Redis cache like brands.
4. `GET /units/product-counts` → `countProductsByField('unitId')`, same visibility rule as the brand counts.
5. `GET /products?unit=<id>|__none__` → one more `buildIdFilterClause('unitId', filters.unit)`.
6. Every write calls `redisCache.invalidate(tenantId)` after commit.

### Step 2 — permissions — Done

New ids `units.add` and `units.delete` as children of `SEE.categories` (API `seeCatalog.ts`, web `seeFlags.ts`), checked
on rename, delete and bulk delete. Reading stays on `SEE.products`; creating stays as today (quick add from the product
form must keep working). Owners get them by default; employees with saved rights do not until the owner ticks them.
Roles screen labels `users.roleAccess.items.units_add` / `units_delete`.

### Step 3 — web — Done

1. `UNIT_KIND` in `classificationKinds.ts`, added to `CLASSIFICATION_KINDS`; routes `/units`, `/units/:unitId` (+ nested
   `:productId`), `BreadCrumbItem.UNITS` / `UNIT`, keyed page in `App.tsx` like brands.
2. **No description column** for units (see Open questions): the kind config gets a flag that hides the description
   column, the description field in the add dialog and the mobile description box.
3. **Move dialog** "Move to unit…" shows one extra line: *"Quantities and prices stay as they are. They are not
   converted to the new unit."*
4. **Offline:** counts and `unit=__none__` answered from Dexie (`filterProducts`, the product-counts branch in
   `localHandlers.ts`), `'unit'` in `masterDeleteEntities`, `units` in the online-only rename regex. Move works
   offline through bulk edit.
5. **Texts** in en, ar, de: tab, list columns, "No unit", "Move to unit…", the no-conversion line, toasts, the two
   permission names.

### Out of scope

- Unit conversion (1 box = 12 pieces), base units, decimal places per unit.
- Editing `internalCode` (kept as is, not shown).
- Changing the unit text saved on old entries and invoice lines.

## Rules to keep

- **Moving products to another unit never converts.** Stock, minimum quantity, prices and costs are plain numbers
  and stay the same; only `unitId` changes. A shop that moves "kg" products to "g" must fix quantities itself
  (stock count). The move dialog says so.
- A rename changes the unit record only. Entries and invoices keep the unit name they saved at create.
- Every query tenant-scoped; the server enforces `units.add` / `units.delete`, not only the UI.
- Counts follow the user's product visibility; the delete check is shop-wide.
- Bulk edit stays the only write path for moving products.

## Tests

- API `*.pg.test.ts` (extend `brands.pg.test.ts` or a sibling): rename (empty / duplicate refused, own case change
  allowed); delete blocked while a product uses the unit, allowed after moving it away; bulk delete partial
  success; counts; `unit=__none__`; an employee without `units.delete` is refused (403).
- API: moving a product to another unit keeps its inventory quantity and prices unchanged.
- Web: the move dialog sends only `unitId` and shows the no-conversion line; offline counts and `unit=__none__`
  (Dexie); the Units tab shows only with `SEE.products`; no description column for units.
- All: API `typecheck` / `lint:ci` / `test`; web `typecheck` / `lint:ci` / `test` / `checkTranslations.mjs`.

## Docs

- `documentation/openapi.yaml`: the new unit endpoints, `unit=__none__`.
- `docs/reference/master-data-delete.md` and `master-data-rename.md`: unit rows.
- `docs/elearning/03-products.md` (Arabic): a «الوحدات» section with the no-conversion warning.

## Decisions (2026-12-03)

1. **No description for units:** the Units tab hides the description column, the description field in the add
   dialog and the mobile description box. No migration.
2. **Delete check:** products only, like brands. Entries and invoice lines keep their own unit name, so deleting an
   unused unit breaks nothing.

## Progress

- **Steps 1–2 done (2026-12-03, `63d8635`):** unit rename, delete, bulk delete, product counts, `unit=` filter,
  `units.add` / `units.delete` with roles-screen labels.
- **Step 3 done (2026-12-03, `70eb54c`):** Units tab, no description, "Move to unit…" with the no-conversion
  text, offline counts and filter, Arabic lesson.
