# Master-data rename

Inline name edit in the customer, supplier, partner, category, brand, unit, expense type, and project
tables (same cell as the product name). Online only. Server is authoritative.

Code: `services/api-store-platform/src/shared/renameRecord.ts`,
`rename*` in the customer / supplier / partner / category controllers, `renameBrand`, `renameUnit` and `renameExpense`
(`apis/api.controller.ts`),
`patchProject` for projects, FE `web/.../components/list/EditableNameCell.tsx`.

---

## Endpoints

| Entity | Request | Permission |
| --- | --- | --- |
| Customer | `PATCH /api/data/customers/:id/name` `{ name }` | `customers.add` |
| Supplier | `PATCH /api/data/suppliers/:id/name` `{ name }` | `suppliers.add` |
| Partner | `PATCH /api/data/partners/:id/name` `{ name }` | `partners.add` |
| Category | `PATCH /api/data/categories/:id/name` `{ name }` | `categories.add` |
| Brand | `PATCH /api/data/brands/:id/name` `{ name }` | `brands.add` |
| Unit | `PATCH /api/data/units/:id/name` `{ name }` | `units.add` |
| Expense type | `PATCH /api/data/expenses/:id/name` `{ name }` | `expenses.add` (also on `PATCH /expenses/:id`; creating stays open to the entries right) |
| Project | `PATCH /api/data/projects/:id` `{ name }` (existing) | `projects.add` |

Customer and supplier keep `PATCH /:id` for the opening balance only. A rename
has its own path so it can never touch money fields.

## Rules

- The name is trimmed. Empty is refused.
- Same uniqueness as create: case-insensitive within the tenant, ignoring the
  record itself (changing only the case of its own name is allowed).
- Invoices and entries keep the name they saved at create (`customerName`,
  `supplierName`, `partnerName`, `unitName`, `expenseName`, invoice line `unit`). A rename changes the
  master record only.
- A rename bumps `updatedAt`, so the next `sync/changes` pull refreshes the
  offline snapshot.

## UI

- No optimistic update: the cell shows a spinner, waits for the server, then
  the list refetches through the tag invalidation.
- The cell is read-only while offline. `isOfflineCapableEndpoint` returns
  `false` for `*/:id/name`, so a rename never reaches the outbox (it would
  otherwise be queued as a customer/supplier update).
- A refused name (HTTP 422: empty or already in use) shows `common.renameRefused`; any other
  failure (network, server) shows `common.renameFailed`. Both keep the old name.

## Description (categories, brands)

`PATCH /api/data/categories/:id/description` and `PATCH /api/data/brands/:id/description`
`{ description }`, same permission as the rename (`categories.add` / `brands.add`).
Online only, like the rename (`isOfflineCapableEndpoint` returns `false` for
`(categories|brands)/:id/description`). The text is trimmed; an empty text or `null`
clears it; anything that is not text is refused. Code: `updateRecordDescription` in
`shared/renameRecord.ts`. A failed save shows `common.descriptionSaveFailed` and keeps the old text.
