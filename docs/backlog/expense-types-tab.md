# CAT-4 — Expense types tab: list, rename, delete, see an expense type's entries

**Type:** Feature · **Priority:** Medium · **Labels:** web, api, master-data, permissions, entries
**Status:** Done (shipped 2026-12-03, steps 0–3 in `84ab6c4`, step 4 in the commit that follows). Delete this ticket
when you no longer need it.
**Depends on:** CAT-3 (Units tab) · **Related:** INV-PAGE-1 (paging for Today's Actions)

## Why

Expense types (rent, electricity, salaries…) can only be created today, from the entry form. There is no screen
to see them, fix a typo, delete an unused one, or see what was spent on one. The Classifications page already does
this for categories, brands and units. Expense types become its fourth tab.

Expense types group **entries**, not products. Opening one shows its expense entries, **read-only**: there is no
"Move to…", because moving an entry to another expense type would change past bookkeeping.

## What the user gets

1. **A fourth tab** on the Classifications page: **Categories | Brands | Units | Expense types**.
2. **Expense types tab**: name and entry count. Add, rename, delete when unused, bulk delete. No description and no
   "No expense type" button: an expense entry always has an expense type (`api.validator.ts` requires
   `expenseId` and `expenseName`).
3. **Open an expense type** (click its row) → its expense entries for a period (default: this month), in the same
   entries table the customer / supplier / partner pages use. Clicking an entry opens it as it does there, with
   the user's existing entry rights.

## What exists today (checked 2026-12-03)

| Need | Units (CAT-3) | Expense types now |
|---|---|---|
| Model | `units`: name, internalCode | `expenses`: `expenseId`, `name`, `internalCode`. No description |
| List | `GET /units` + delete flags | `GET /expenses` + delete flags (`withExpenseDeleteFlags`). Not Redis-cached |
| Create | `POST /units` | `POST /expenses` (client id, unique name case-insensitive), used by the entry form |
| Rename | `PATCH /units/:id/name` via `renameRecord` | `PATCH /expenses/:id` updates `name` with **no uniqueness check** (internal code is kept, see Step 0) |
| Delete | `DELETE /units/:id`, `POST /units/bulk-delete` | `DELETE /expenses/:id` exists, blocked while an entry uses it (`findExpenseDeleteBlocks`, also matches the internal code older entries stored). **No bulk delete** |
| Rights | `units.add` / `units.delete` (under `SEE.categories`) | none. Reading is gated by the entries right (`SEE.sellingInvoicesEntriesButton`, `seePermissions.ts`). Patch and delete only check tenant access, so **anyone who sees entries can rename or delete an expense type through the API** |
| Counts | `GET /units/product-counts` | **missing** |
| The type's entries | — | `GET /expenses/:id` returns **all** its entries (`actions`), with no period and no paging. `GET /daily-actions` has no `expense` filter (the controller already accepts `expenseIds`) |
| Entries | — | save `expenseId` + `expenseName` (a snapshot). Older entries may store the internal code in `expenseId` |
| Web | Units tab | no screen. The entry form lists expense types (`useGetExpensesQuery`). `updateExpense` / `deleteExpense` mutations exist but no component uses them |
| Offline | Dexie `units` | Dexie `expenses`. Create and update are handled offline. Delete is refused offline (`masterDeleteEntities` includes `'expense'`) |

## Scope

### Step 0 — checked: no bug — Done

The ticket first assumed `patchExpense` clears `internalCode` on a name-only patch (`internalCode: … || undefined`).
It does not: the Postgres layer skips `undefined` values on write (`db/docRows.ts`), so the column keeps its value.
Kept as a guard: `expenses.pg.test.ts` (a name-only patch keeps the internal code, delete stays blocked by an entry
that stores it, a sent internal code is saved).

### Step 1 — the shared screen learns to open entries (refactor, own commit) — Done

The kind config is product-shaped today: `productFilter`, `productField`, the move texts, `useProductCount`,
`ClassificationProductsPage`. Move these into one optional `products` block of `ClassificationKind`. A kind then
has either `products` (category, brand, unit) or `entries` (expense type), and the list and page choose by which
one is set. The count column and the count hook read the kind's own counts endpoint and column label
("Products" / "Entries"). Categories, brands and units must look and behave exactly as before, with all tests green
and no assertion changed.

### Step 2 — API — Done

Expense code stays next to `getExpenses` in `apis/api.controller.ts`.

1. `PATCH /expenses/:id/name` → `renameRecord` (add `'expenseId'` to its `idField`): trim, refuse empty, unique
   case-insensitive ignoring itself. Entries keep the name they saved.
2. `POST /expenses/bulk-delete` → partial success `{ deleted, blocked }`, same block rule as `DELETE /expenses/:id`
   (`dailyAction`).
3. `GET /expenses/entry-counts` → `{ data: [{ expenseId, count }] }`, counting expense entries the user may see
   (same warehouse rule as `getDailyActions`). Entries that store the internal code count for their expense type.
   Not cached.
4. `GET /daily-actions?expense=<id>` → the existing `expenseIds` filter, resolving the type's id **and** internal
   code. The web always sends a period with it (no whole-table read; paging belongs to INV-PAGE-1).
5. `findExpenseDeleteBlocks` loads every matching entry row: switch it to one `SELECT DISTINCT` (like
   `findUsedGroupIds`), same result.

### Step 3 — rights — Done

New ids `expenses.add` and `expenses.delete` under `SEE.categories` (API `seeCatalog.ts`, web `seeFlags.ts`, roles
screen labels `users.roleAccess.items.expenses_add` / `expenses_delete`). Checked on rename, `PATCH /expenses/:id`,
delete and bulk delete. **Creating stays open** to anyone with the entries right: the entry form must keep working
(same as brands and units). Owners get the new ids by default; employees with saved rights do not until the owner
ticks them. This tightens today's API (patch and delete were open to every entries user); no screen calls them, so
no user loses a button.

### Step 4 — web — Done

1. `EXPENSE_KIND` (`resource: 'expenses'`, `entries` block, no description), routes `/expense-types`,
   `/expense-types/:id`, breadcrumbs, `App.tsx` keyed page, TopBar highlight. Tab shown with the entries right
   (`SEE.sellingInvoicesEntriesButton`), not the products right.
2. **Entries page**: name, a period picker (default this month, same presets as Today's Actions), and the entries
   table cloned from `PartyActivityTable` with an `expense` party (no balance column). Read-only list: opening an
   entry follows the existing entry rights.
3. **Offline**: entry counts and `daily-actions?expense=` answered from Dexie; rename and delete online-only
   (`isOfflineCapableEndpoint`, `masterDeleteEntities` already has `'expense'`).
4. **Texts** in en, ar, de: tab, columns, "Entries", entries page title and empty state, toasts, the two permission
   names.

### Out of scope

- Moving entries to another expense type, or editing entries from this page beyond what the entry form allows.
- Amount totals per expense type (they would need one total per currency, never converted; a follow-up if wanted).
- Paging the entries list (INV-PAGE-1).
- Editing `internalCode`.

## Rules to keep

- Entries keep the expense name they saved. A rename changes the expense type only; past entries, reports and
  exports are unchanged.
- The delete check also covers older entries that store the internal code.
- Every query tenant-scoped; the server enforces `expenses.add` / `expenses.delete`, not only the UI.
- Counts and the entries list follow the user's warehouse scope; the delete check is shop-wide.

## Tests

- Step 0 (done): a name-only `PATCH /expenses/:id` keeps `internalCode`; delete stays blocked by an entry that
  stores the internal code.
- API `*.pg.test.ts`: rename (empty / duplicate refused, own case change allowed); bulk delete partial success;
  entry counts for owner and a wh-1 employee, including an internal-code entry; `daily-actions?expense=` with a
  period; refused (403) without `expenses.add` / `expenses.delete`; `POST /expenses` still works with only the
  entries right.
- Web: Expense types tab only with the entries right; no description column, no "No …" button, no "Move to…";
  offline counts and filter (Dexie); step 1 refactor keeps every existing classification test green.
- All: API `typecheck` / `lint:ci` / `test`; web `typecheck` / `lint:ci` / `test` / `checkTranslations.mjs`.

## Docs

- `documentation/openapi.yaml`: rename, bulk delete, entry counts, `expense=` on `GET /daily-actions`, the rights on
  `PATCH` / `DELETE /expenses/:id`.
- `docs/reference/master-data-delete.md` and `master-data-rename.md`: expense type rows.
- `docs/elearning/03-products.md` (Arabic, Classifications section): «أنواع المصاريف»; and the permissions page
  `13-users-permissions.md`.

## Decisions (2026-12-03)

1. **Tab name:** "Expense types" (en), «أنواع المصاريف» (ar), "Ausgabenarten" (de). Route `/expense-types`.
2. **Entries page period:** default this month.
3. **Totals:** not in this ticket; the list shows the entry count only.

## Progress

- **Step 0 (2026-12-03):** no bug; guard tests in `expenses.pg.test.ts`.
- **Step 1 (2026-12-03):** `ClassificationKind` has `useCanOpen` and an optional `products` block (filter, field,
  "No …" and move texts); `ProductGroupingKind` = a kind with it, required by the products page, the move dialog and
  `MoveFrom`. `texts.productCount` → `texts.count`; `useProductCount` → `useRowCount`. The "No …" button shows only
  for product kinds. Still product-only, for step 4: `useRowCount` reads `getProductCounts(resource)` (swap the URL
  per resource for `expenses/entry-counts`), and `ClassificationTabs` gates non-category tabs with
  `useCanOpenProducts` (expense types need the entries right).
- **Step 2 (2026-12-03):** `PATCH /expenses/:id/name` (`renameExpense` → `renameRecord`, idField `expenseId`),
  `POST /expenses/bulk-delete { expenseIds }` (unknown ids come back blocked with `Expense not found.`),
  `GET /expenses/entry-counts` (`countEntriesByExpenseKey`: one `GROUP BY` in SQL, warehouse-scoped; internal-code
  keys mapped to their type), `GET /daily-actions?expense=` (`findExpenseKeys` adds the internal codes).
  `findExpenseDeleteBlocks` uses `findUsedExpenseKeys` (`SELECT DISTINCT`) instead of loading entry rows. Rename
  and bulk delete check tenant access only, like the existing `PATCH` / `DELETE`; step 3 puts `expenses.add` /
  `expenses.delete` on all four. Tests: `expenses.pg.test.ts` (7).
- **Step 3 (2026-12-03):** `expenses.add` / `expenses.delete` under `SEE.categories` (API catalog, web `seeFlags`,
  roles labels "Can rename expense types" / "Can delete expense types": creating stays open, so the label says
  rename). Checked on `PATCH /expenses/:id`, `PATCH /expenses/:id/name`, `DELETE /expenses/:id`,
  `POST /expenses/bulk-delete`. The sync replay of a queued expense `PATCH` now needs `expenses.add` too (no screen
  queues one today). Tests: refused without the rights, `POST /expenses` still works with only the entries right,
  owner defaults (`brandSee.test.ts`).
- **Step 4 (2026-12-03):** `EXPENSE_KIND` (no `products` block, no description, `useCanOpenEntries`), routes
  `/expense-types` and `/expense-types/:id`, tab shown with the entries right. `ExpenseTypeEntriesPage`: period menu
  (`PERIOD_PRESETS`, default this month, `businessToday` moved to `SellingInvoice/utils.ts`), entries from
  `daily-actions?expense=<id>&expense=<internalCode>` in `PartyActivityTable` with party `expense` (no balance column,
  no create buttons, no filter chips). `getProductCounts` → `getClassificationCounts` (expenses read
  `expenses/entry-counts`, tagged `daily-actions`). Offline: entry counts (`countEntriesByExpenseType`) and the
  `expense` filter from Dexie; rename online-only. The "Add expense type" button follows `expenses.add` on this page;
  the entry form still creates types for every entries user. Tests: tab gating, offline counts and filter,
  online-only rename. Arabic lesson in `03-products.md` (openapi, `docs/reference` and `13-users-permissions.md`
  were updated in steps 2–3). All four steps done.
