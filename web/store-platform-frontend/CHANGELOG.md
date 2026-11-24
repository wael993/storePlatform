# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),

## [Unreleased]

### Added

- Stock movements table on the product card (online only), with kind, quantity, stock after, and stock value
- Stock count page: scan or search, mark a match, export to Excel, then apply to stock or close without changing stock
- Inline name edit on the customer, supplier, partner, category, and project lists (online)
- 80 mm receipt printing, a shop default of A4 or receipt, and print after save on a new selling invoice
- Review list for changes waiting to sync, including the error on a failed change
- Desktop uses the side menu, with one icon per page and links to Home and Privacy
- Dashboard charts for sales by category, sales by month, and sales and profit for the last 7 days

### Changed

- Quantities can be fractions, such as 0.5, typed with a dot
- A draft, held, or cancelled invoice prints with a large Draft or Cancelled mark, on A4 and on the receipt

### Fixed

- The product card no longer pushes its bottom off the screen, so the movement list can scroll

## [1.1.0] - 2026-10-19

### Fixed

- Project list total shows what the project owes us, or what we owe the project

### Added

- Newsroom feed of release notes, with pin and unread, plus Super Admin topics and editor
- New Project page with it's all invoices and entries
- Employee costs and other costs on a project, as credit owed to us
- Contract cost on a project, and profit from that cost minus selling invoices, employee costs, and other costs
- Cash history shows the sum of a filtered movement type, by currency
- Dashboard cards for sales, profit, receivables, best sellers, and cash balances by currency
- Bulk edit for selected products
- Opening balances on customer and supplier summaries
- Paid and change amounts on invoices, including cash tendered
- Shared activity list for customers and suppliers
- Top bar shortcuts to dashboard, products, projects, customers, suppliers, and selling invoices
- Offline cash transfers and cash balances per currency
- New Rivo logo, favicon, and app icons

### Changed

- Invoice summaries and party balances use the saved exchange rate
- Lists explain why a record cannot be deleted when it is still in use
- A selling invoice or a receipt can be assigned to a project
- Customer, supplier, and partner codes are generated the same way as project codes
- A new app build reloads hidden tabs; hashed assets stay cached and the shell is fetched fresh

### Removed

- Old TopBar announcement popup images (replaced by Newsroom)
- Unused daily-action screens, the old customer and supplier invoice tabs, and other unused UI
