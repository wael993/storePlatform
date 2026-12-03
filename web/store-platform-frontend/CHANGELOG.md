# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),

## [Unreleased]

## [1.4.0] - 2026-12-04

### Added

- Demo shops page for the super admin: create a filled shop, copy the login for WhatsApp, and see how many days are left
- A demo shop shows a Demo badge, a banner that the data is for testing and the shop is deleted when the trial ends, and a five-step guide on the first login
- Classifications page (was Categories) with four tabs: Categories, Brands, Units, and Expense types, each with a count, add, rename, delete when unused, and delete of several at once
- Click a category, brand, or unit to see its products in the product table, and move selected products to another one with "Move to …" (works offline). Moving to another unit does not convert quantities or prices
- A "No category", "No brand", or "No unit" button above the list opens the products without one
- Click an expense type to see its entries for today, this month, or last month (read-only)
- New rights under Classifications: rename and delete brands, units, and expense types
- On a phone, open a row to rename it (and edit its description)

### Changed

- A demo shop does not show the subscription renewal warning
- Category and brand descriptions can be edited in the list; the Created column is gone
- Signing in no longer downloads all offline data again when the device already has a copy; it fetches only the changes
- The Dashboard no longer shows a Beta badge
- The login page no longer shows a "Forgot password?" link that sent nothing

## [1.3.0] - 2026-11-25

### Added

- Stock movements table on the product card (online only), with kind, quantity, stock after, and stock value
- Stock count page: scan or search, mark a match, export to Excel, then apply to stock or close without changing stock
- Inline name edit on the customer, supplier, partner, category, and project lists (online)
- 80 mm receipt printing, a shop default of A4 or receipt, and print after save on a new selling invoice
- Review list for changes waiting to sync, including the error on a failed change
- Desktop uses the side menu, with one icon per page
- Dashboard charts for sales by category, sales by month, and sales and profit for the last 7, 30, or 90 days
- Today's Actions: pick a period (today, current month, last month, or a custom From–To) and filter by several types and statuses
- Product movements link the invoice or transfer number, which opens it in view mode
- Advertisements: the super admin sends a popup that every user sees until they click "I have seen"
- Public Home and Privacy Policy pages, linked from the welcome page

### Changed

- Quantities can be fractions, such as 0.5, typed with a dot
- A draft, held, or cancelled invoice prints with a large Draft or Cancelled mark, on A4 and on the receipt
- Dashboard and cash history open on the business day (Amman time)
- Friendlier subscription renewal messages, with payment by shamCash QR code
- A failed invoice save explains why: invalid data (such as a quantity or price), a server error, or a data conflict
- A new invoice opens faster: the next invoice number no longer loads the full invoice history
- The projects list is not loaded when the shop's Projects page is off
- Dashboard best-seller quantities are formatted like prices

### Fixed

- The super admin no longer gets a 403 on every page from warehouse and permission requests
- The product card no longer pushes its bottom off the screen, so the movement list can scroll
- Several requests or tabs refreshing the session at the same time no longer log the user out
- The offline copy is no longer downloaded again on every session refresh (every 14 minutes); logging in pulls only what changed, a setting changed offline is not overwritten before it is sent, and a change to the user's warehouses downloads the offline copy again

## [1.2.0] - 2026-11-20

### Added

- Backup settings for the owner: connect Google Drive, Dropbox, or OneDrive, back up now, see the history, and restore
- Currency exchange inside one cash account
- Upload images for the invoice logo, invoice QR code, subscription payment QR, and release notes, instead of pasting a link
- Click a Newsroom image to see it full size
- Filter the dashboard profit and best-seller cards by supplier

### Changed

- Work mode is server or offline only; the automatic mode is gone
- A write that fails because of a server or login error now shows the error instead of saving it offline
- Sync results show in the banner instead of toasts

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
