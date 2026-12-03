# Later tickets (detailed)

Tickets that are **not** current merge work. Short product backlog:
[`product.md`](product.md). Profit **rules**:
[`../reference/total-profit.md`](../reference/total-profit.md).

Shipped / do not re-open:

- Selling invoice Total Profit (old “profit ≈ period sales”) →
  [`../reference/total-profit.md`](../reference/total-profit.md)
- Party FX summaries + opening balance →
  [`../reference/party-activity.md`](../reference/party-activity.md)
- Cash accounts offline / transfers →
  [`../reference/cash-accounts.md`](../reference/cash-accounts.md)
- Master-data delete (online + block reasons) →
  [`../reference/master-data-delete.md`](../reference/master-data-delete.md)
- INV-NUM-1 unique invoice numbers (advisory lock, `db/repos/invoices.ts`) and
  INV-MONEY-1 server money check (`shared/invoiceMoney.ts`)

---

## FE-NUM-1 — Amount inputs: thousand separators parsed as decimals

**Type:** Bug / tech debt  
**Priority:** Medium  
**Labels:** frontend, input, number-format, selling-invoice, daily-action  
**Implement:** later (hotfix already shipped on Quick Entry)

**Checked 2026-11-21:** typing `40000` with no comma stores `40000` (owner).
That path has no separator, so the parser leaves it alone. A grouped value is
still wrong: the last comma is the decimal, so `40,000` becomes `40.00` and
`4,000` becomes `4.00`. Ticket stays for paste / grouped input.

### Summary

Live amount fields that display `mapFee` / `formatNumber` (en-US commas) and
parse with `parseNumberValue` treat the last `,` as a **decimal**. Typing past
`4,000` (e.g. `40000`) collapses the value to `4`.

Hotfix on Quick Entry: stop formatting the live input (`value={form.amount}`).
The shared parser is still wrong if the user types or pastes `4,000`.

### Expected

- Typing or pasting `40000` / `40,000` / `4,000` stores **40000** / **40000** / **4000**.
- Real decimals still work: `4.50`, `4,50` → `4.50`.
- Money fields may show grouping **after blur**. While focused, stay parse-safe.

### How to implement

In `toDotDecimal` / `parseNumberValue`
(`web/store-platform-frontend/src/shared/numberParse.ts`): if the last separator
is `,` and digits after it are **greater than** `maximumDecimals` (default 2),
treat earlier `,` / `.` as thousands.

Optional: `InputLabel` `isAmount` prop (raw while focused, grouped on blur).
Do **not** wrap `EditableNumberField` inside `InputLabel`.

Add `web/store-platform-frontend/src/test/numberParse.test.ts`.

### Acceptance

- [ ] `parseNumberValue('4,0000', 2)` → `'40000'` (not `'4.00'`).
- [ ] `parseNumberValue('4,000', 2)` → `'4000'`.
- [ ] `parseNumberValue('4,50', 2)` / `'4.50'` → `'4.50'`.
- [ ] Quick Entry: type / paste large grouped amounts store correctly.
- [ ] Product / qty / name `InputLabel`s unchanged.

### Out of scope

Replacing `InputLabel` with `EditableNumberField`; HTML `type="number"`;
backend parsing. Broader EU formatter / `Fee` component is **FE-MONEY-1** below.

---

## FE-MONEY-1 — Shared `Fee` component + EU money formatting

**Issue type:** Story  
**Labels:** `frontend`, `money-formatting`, `shared-component`, `tech-debt`

### Summary

Introduce a reusable `Fee` component and shared money utilities to standardize
monetary display and editing. Migrate invoice, summary, and daily/list money
fields incrementally. Preserve currency conversion, storage, calculation, and
API behaviour.

Align parsing with **FE-NUM-1**. Do not invent a second FX path.

### Goals

- Shared EU-style formatting (e.g. `10.000,5`, `1.000,12`, `1.000`).
- `Fee` modes: `readOnly`, `editable` (inline draft), `input` (parent-owned draft).
- Default `maximumDecimals = 2`; omit useless trailing fractional zeros.
- `Fee` never resolves currency IDs or performs FX; caller owns conversion.

### Phases

0. Utilities + `Fee` + tests (no broad UI migration).
1. Reference integrations: invoice tooltip / Quick Entry amount.
2. Broader daily/list/product migrations by area.

### Acceptance (abbrev.)

- [ ] Canonical EU formatting + shared parse/sanitize/validate.
- [ ] Inline: Enter/blur commit, Escape cancel; no keystroke regrouping.
- [ ] Form mode does not auto-`onCommit` on blur.
- [ ] No storage-model or silent calculation changes.
- [ ] Invoice edits still convert display → primary via existing helpers.

### Out of scope

Product prices in Default Invoice Currency; backend FX; tenant number-locale
setting; percentage discounts as `Fee`.

**Related open item:** display all fees in default (invoice) currency — do with
or after this component, without changing stored amounts.

## INV-FILTER-2 — Currency exchanges in Today's Actions (Type filter "Exchange")

Today's Actions has a multi-select Type filter (`ACTION_TYPE_FILTER_OPTIONS` in
`SellingInvoice/constants.tsx`) with selling, buying, receipt, payment, expense, transfer. Currency
exchanges live only in the cash ledger (`cash-accounts/ledger`, `cash-accounts/exchanges`) and are not
rows of this table.

Scope: a new `exchange` row kind (mapper next to `mapWarehouseTransfersToTableRows`, badge, eye →
detail), loaded for the selected period, behind the cash-accounts permission; then add `exchange` to
the Type options. Decide first: one row per exchange (both legs) and what the amount columns show.

## INV-PAGE-1 — Server-side paging for Today's Actions

The table asks for the whole period, then pages 30 rows in the browser (`INVOICES_PER_PAGE`).
Current month at ~100 sales a day is ~3,000 full invoices with lines, plus entries and transfers.
`getBuyingInvoices` reads every buying invoice of the warehouse and drops other days in memory, and a
search drops the dates, so the selling list is then the whole history too.

`GET /daily-actions` (the entries in that table) has no paging either; it waits for this ticket rather than
being paged alone ([PERF-READ-1](perf-whole-table-reads.md) finding #1).

Scope: page on the server and move the Type and Status filters there with it (a bare `limit=30` would
make the page count and the browser-side filters wrong). Smaller first step, if a month gets slow:
bound the buying read to the period in SQL like selling (`issuedAtRangeToLoad`). Check first that
nothing reads the buying `summary` (`totalPayable` is over all loaded invoices) from a dated request.

## USER-WH-1 — Every non-owner user has at least one warehouse note

**Rule (owner 2026-11-30):** owners and the super admin are unrestricted; every other user must have at least one
warehouse. Today the server lets a non-owner end up with none, which the app reads as "no warehouse access"
(`getAllowedWarehouseIds` → `[]`, `shared/warehouseAccess.ts`):

1. Edit user: `tenantUserActions.ts` accepts an empty `warehouseIds` (owner unticks all).
2. Invite before any warehouse exists: the owner's invitee gets "all tenant warehouses" = `[]`
   (`apis/tenant/api.controller.ts`, invite).
3. Owner → other role: only `role` changes; `warehouseIds` stays missing.

Scope: refuse all three with a `BusinessLogicError` and a new `errorCode` (`shared/errorCodes.ts`), messages in
en / ar / de; the user form says why. A one-off read-only query on production lists non-owners that already have no
warehouse, so the owner can assign one. Tests: one per refusal.

Already safe without it: the offline copy stores an empty warehouse scope (`warehouseScopeKey` `''`) and does not
re-download on every pull (PERF-BOOT-1, `refreshOfflineDataOnLogin.dexie.test.ts`).

## MASTER-REF-1 — A deleted category, brand, unit or expense type can still be saved on a record

**Found:** pre-merge review 2026-12-04 (owner: ticket, not part of the review fixes).

Delete checks "is it used?" and refuses while a product or entry uses the id
([master-data-delete](../reference/master-data-delete.md)). But no write checks that the id still **exists**:

- Product create / update / bulk edit and the sync replay pass `categoryId`, `brandId`, `unitId` through
  (`apis/api.controller.ts`, product writes).
- Expense entries save `expenseId` + `expenseName` without looking the type up.

How it happens: a device stays offline with brand X in Dexie (`sync/changes` sends no deletions, see
[PERF-BOOT-1](perf-bootstrap-refresh.md)). The owner deletes X, which nothing uses yet. The device then creates a
product with brand X and its outbox replays it. The product appears in neither X's list (gone) nor "No brand"
(`__none__` matches only null or blank), and the counts return a group with no row. For expense types, the entry
belongs to no type's page; the money still posts correctly. Categories on `main` have the same gap.

Scope:
1. Product save and replay: an unknown `categoryId` / `brandId` / `unitId` is saved as empty (the product then shows
   under "No …"), not refused, so an offline sale is never lost over a label.
2. New expense entry (live and replay): an unknown `expenseId` that matches neither an id nor an internal code →
   `BusinessLogicError` with a new `errorCode` (en / ar / de text). Check first how the replay reports it to the
   device (failed outbox item the user can fix).
3. Not in a money-write commit with other changes (CLAUDE.md).

Tests (`*.pg.test.ts`): product with a deleted brand saved as no brand and listed under `__none__`; replay the
same; expense entry with a deleted type refused.
