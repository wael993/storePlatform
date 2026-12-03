# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),

## [Unreleased]

## [1.4.0] - 2026-12-04

### Added

- Demo shops for the super admin: create a shop of a chosen type already filled with sample products, one purchase, and four sales, then list and delete those shops
- A demo ends on a date (7 days unless another date is set). After that the owner can still sign in and look, and every write is refused
- Login and session refresh say whether the shop is a demo, its type, and its end date
- Product counts per category, brand, and unit (`GET /categories|brands|units/product-counts`), and `category|brand|unit=__none__` on `GET /products`
- Brands and units: rename, delete when no product uses them, and bulk delete; rights `brands.add` / `brands.delete` and `units.add` / `units.delete`
- Expense types: rename, bulk delete, entry counts (`GET /expenses/entry-counts`), and `expense=` on `GET /daily-actions` (older entries that stored the internal code match too); rights `expenses.add` / `expenses.delete`
- Migration 0011: index on daily actions by tenant and expense type

### Changed

- A demo cannot request or apply a renewal, turn offline on, or open Invoice AI, Backup, or Stock count
- Deleting a tenant removes every row that belongs to it, in one transaction
- `PATCH /expenses/:id` and `DELETE /expenses/:id` now need `expenses.add` / `expenses.delete`, and a name change refuses a name another expense type has
- Sync changes also return the user, currency, and invoice settings, so a device can stay current without a full download
- Party balances and currency delete checks are summed in SQL instead of loading every invoice
- Product detail no longer returns the product's entry history
- Product reads no longer run the brand and unit delete checks

## [1.3.0] - 2026-11-25

### Added

- Stock movement history for one product: newest first, with the quantity and stock value after each movement
- Warehouse stock count: scan what is on the shelf, then apply it to stock or close without changing stock, and export the sheet to Excel
- Rename a customer, supplier, partner, category, or project from its list (online)
- Shop default for selling-invoice printing: A4 or an 80 mm receipt
- Dashboard sales by category, and registered and new customer counts for the selected days
- Selling and buying invoice lists accept an issued-date range (`issuedDateFrom` / `issuedDateTo`) for Today's Actions
- Product movements return `invoiceId` and `invoiceKind`, or `transferId`, so the web can open the source
- Newsroom advertisements: create, send, stop, show again, and delete (super admin); current advertisement and "I have seen" for users

### Changed

- Invoice, transfer, and stock-count quantities can be fractions
- Dashboard party balances are loaded once per request
- Dashboard and cash history default to the business day (`BUSINESS_TIME_ZONE`)
- Mongoose removed; model write rules run in `db/modelSchema`
- A write the data model rejects returns 400 `FIELD_IN_NOT_VALID_FORMAT`; a database integrity violation returns 409 `DATA_CONFLICT`; other database failures and server bugs return 500 `INTERNAL_SERVER_ERROR`, never with SQL or its parameters
- Database errors are logged with only their code, table, and constraint, never the SQL or the values
- `sync/changes` also returns the current user, currency, and invoice settings; `sync/bootstrap` and `sync/changes` return `warehouseScopeKey`, the warehouses the offline copy covers
- Customer, supplier, and dashboard balances sum invoices in the database instead of loading every invoice; the currency settings delete check asks only whether a currency is used

### Fixed

- Uploaded QR images are accepted in subscription payment settings
- A restore compares sync records and the snapshot on the database clock, to the microsecond
- Stock ids stay UUIDs and report `createdBy` stays text after the Mongoose removal
- The API refuses to start without `DATABASE_URL`

### Security

- Patch bumps for express, qs, body-parser, and dd-trace

## [1.2.0] - 2026-11-20

### Added

- Tenant backup and restore to Google Drive, Dropbox, or OneDrive: encrypted, scheduled, with retention (owner only)
- Currency exchange inside one cash account (`POST /cash-accounts/exchanges`)
- Image values are checked and converted on upload, for invoice settings, subscription payments, and release notes
- Selling invoice summary filter by supplier

### Changed

- Data store moved from MongoDB to PostgreSQL (Drizzle), live since 2026-11-20
- Redis caches only master data, keyed by generation; scoped data is no longer cached
- Request logging runs in one app-level middleware

### Fixed

- Invoice numbers are allocated one at a time per tenant, so two sales never get the same number
- An invoice edit based on an old copy is refused
- Daily actions keep the exchange rate saved when they were created
- Owner warehouse scope is limited to the tenant's warehouses, and settings writes check permissions
- Server checks invoice money totals
- Deleting a purchase or sale locks the rows and runs in one transaction
- A rate of 0 is refused

## [1.1.0] - 2026-10-19

### Fixed

- Raise the invoice-settings body limit so logo and QR code uploads are not rejected for size
- A project receipt or payment can be saved with only the project

### Added

- Newsroom API for topics, release notes, public feed, pin, and unread count
- Project page api and it'S new controller
- Employee costs and other costs on a project, stored as credit with no cash movement
- Contract cost on a project, and profit from that cost minus selling invoices, employee costs, and other costs
- Cash ledger totals by currency for the current history filters
- Customer and supplier opening balances, per currency, with a patch endpoint
- Cash tender on selling and buying invoices (tendered, applied, and change), plus the invoice currency and cash account
- Cash accounts keep a balance per currency, and ledger entries record that currency
- Bulk edit for products
- Delete is blocked, with a reason, for products, categories, customers, suppliers, partners, currencies, and expenses that are still in use
- Party invoice summaries grouped by party, using the exchange rate saved on each entry
- Selling invoices can be listed as a summary only
- Daily actions store the exchange rate used when they were saved
- Request logs include a request id

### Changed

- Cash account balance is stored per currency
- Invoice and party summaries convert amounts with the saved exchange rate
- Daily actions and party entries follow the selected warehouse
- Project owed amount includes employee costs and other costs
- Deleting a project is blocked when it still has a daily action
- Project totals match the project id, not its internal code

### Removed

- Unused mocks, the Content model, the initial product seed scripts, and unused request helpers
