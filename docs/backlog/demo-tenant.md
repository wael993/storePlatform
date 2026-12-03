# Demo tenants — superadmin creates, prospect tests, then delete

**Status:** steps 1–6 done 2026-12-01 (full tenant wipe `src/db/repos/tenants.ts`; `isDemo`/`shopType`
+ migration 0010 + demo guards; six fixtures + `seedDemoShop`; `POST /tenants/demos`,
`DELETE /tenants/demos/:tenantId`; demo page `DemoTenantsPage.tsx` + `GET /tenants/demos`; `demo` on login/refresh, `DemoShop.tsx` badge/banner/guide). Docs: `docs/reference/demo-tenants.md`, `docs/elearning/17-demo-shop.md`. Open: eLearning link in the guide (no hosted PDF URL). Replaces the old self-service QR spec (that file assumed Mongo
and a public landing page). Owner 2026-12-01.

A shop owner gets a paper flyer and writes on WhatsApp. The superadmin creates a demo
shop of the right type, already filled with sample data, and sends the login. The owner
uses it only to try the app. When the date ends, writes lock. If they pay, the superadmin
deletes the demo and creates a **new empty shop** on the existing Add tenant page.

WhatsApp and the flyer are outside the app. There is no public signup.

## Summary

Superadmin opens a demo shop by typing the shop name, a short shop code, and a password,
choosing a shop type, and confirming the end date (prefilled to 7 days ahead). The server
builds the login from the shop code (`owner@<code>.demo`). The owner logs into a shop
that already has products, sales, stock, and cash, and the screen tells them this data
is a test and will be deleted.

## Type

Feature

## Docs read

- `docs/reference/business-day.md` — the end date is a business day (Asia/Amman)
- `docs/reference/warehouse.md` — one warehouse in each demo, offline off
- `docs/reference/cash-accounts.md`, `docs/reference/total-profit.md` — sample numbers must agree
- `docs/architecture/product-inventory-offline.md` — demos are online only

## Current / expected behavior

**Today.** Add tenant (`pages/AddNewTenant.tsx`) creates an empty paying shop. The owner
email domain must equal the tenant domain; `domain` and `name` are unique on the tenant
table. `deleteTenant` removes only users, refresh tokens, products, projects, invoices,
inventory, reports, renewal requests, and the tenant. Customers, suppliers, warehouses,
cash, stock movements, and the other tenant tables stay behind as orphans.

**Expected.** A separate demo page. The superadmin fills:

| Field | Rule |
| --- | --- |
| Shop name | Required. Stored as `<name> (<code>)`. Tenant names are unique (`addTenant`); the code is unique, so two demos both named “Ahmad” work, and the real shop's name is free later. |
| Shop code | Required. `a–z`, `0–9`, `-`, 3–30 characters. Prefilled from the shop name when the name has Latin letters; the superadmin types it for an Arabic name. Unique among demos. |
| Password | Required. Same rules as Add tenant (8 characters, one lowercase letter, one number). The superadmin types it, so they save it before Create. The API never returns it and there is no password reset yet (`reset-pass.md`): a lost demo password = delete the demo and create it again. |
| Shop type | Required. One of the six below. |
| End date | A date. Prefilled to **7 calendar days** after today (Asia/Amman). The superadmin can change it before saving. |

From the shop code the server writes:

- tenant domain `<code>.demo`
- owner email `owner@<code>.demo`
- owner first name `Demo`, last name `Owner` (the user model requires both, 3–30 characters)

The email domain equals the tenant domain, so the existing Add tenant rule still holds and
both unique columns are filled. `validator.isEmail` (used by `validateEmail`) and the
tenant `domain` pattern both accept `.demo` (checked 2026-12-01). `.demo` is not a real
top-level domain: no mail can ever reach anyone, and no real tenant can use it (Add tenant
refuses a domain ending in `.demo`).
The demo never uses the prospect's Gmail or phone, so the later paid shop is free to use
any real email.

The server stores the end date as `subscription.renewalDate` (start date = today). No
second expiry clock. After that date the existing expired-subscription rule blocks writes;
an expired tenant can still log in and read (`api.controller.ts`, `tenantMaySignIn`).
The daily tick only marks a subscription expired; it never moves `renewalDate`.
**Renewal is refused for a demo** (server), and the UI hides both the renew button and
`SubscriptionRenewalBanner`: a 7-day demo sits inside the 30-day warning window
(`config.subscription.warningDays`) the whole time, so without this the banner would tell
the prospect to renew. A demo never becomes the paid shop. The superadmin deletes the demo by hand. Nothing is deleted
on a timer.

Offline is off. Invoice AI and backup are off. `patchTenant` refuses to turn any of them
on for a demo.

## Shop types

| Key | Label |
| --- | --- |
| `clothing` | Clothing shop |
| `smoking` | Smoking accessories shop |
| `electronics` | Electronics shop |
| `cosmetics` | Cosmetics shop |
| `minimarket` | Mini market |
| `phones` | Mobile phones and accessories |

More types (shoes, household, perfume, stationery, auto parts) wait until an owner asks.
No pharmacy, gold, restaurant, or “other”.

## Sample data: fixtures, not template tenants

Each type has one **fixture in the API code** (`src/apis/tenant/demoFixtures.ts`, no
template tenant in the database): 22 products (Arabic name + English `latinName`, USD
prices), one supplier. Shared by all types: one warehouse, USD (`$`) primary and SYP
(`ليرة سورية`, 15000 per USD, same as `seed-app-tenant.ts`) secondary, two
customers, and the same four sales (three cash, one credit to the first customer).

`seedDemoShop` (`src/apis/tenant/demoShop.ts`) runs the fixture **through the existing
controllers** as the owner, in this order (proven in step 3):

1. `postWarehouse` — also creates the three cash accounts.
2. `applyCurrencySettingsUpdate` with USD primary and SYP secondary — also creates the currency rows.
   Invoice currency rows come from `buildInvoiceCurrencyAmounts` (USD + SYP at today's rate); cash posts in USD.
3. `postUnit` `قطعة` (PCS): the products page disables "Add product" until the shop has a
   primary currency, a warehouse and a unit (`ProductsPage.tsx`).
   `postProduct` for each product with that unit and quantity 0 (opening stock writes no
   stock movement).
4. `postSupplier`, `postCustomer` ×2.
5. One `postBuyingInvoice` **on supplier credit** for all products: stock and average cost
   come in with real purchase movements. Cash would fail: a new drawer is empty and may
   not go negative. So the shop owes the supplier the purchase total.
6. `postInvoice` for the four sales: cash goes into Daily cash (USD only), the credit sale
   is what the first customer owes (the second owes 0), COGS comes from the purchase cost.
   Verified per shop type in `demoShop.pg.test.ts` through the customer list, supplier list
   and dashboard balances, with the owner's real SEE set.

Stock, cash, and profit then agree on their own, because the same code that runs for a real
shop computes them. No id remapping, no copy engine, nothing to hide from delete.
The owner context needs exactly one warehouse in scope, and the tenant must already have
`DEMO_ACCESSIBLE_PAGES` (otherwise SEE refuses suppliers, customers, and invoices).

Rationale: copying template rows would need new ids on every foreign key (products in
invoices, stock movements, the cash ledger) and six hand-balanced ledgers. Replaying
through the real paths is less code and cannot drift from the real rules.

## What the demo user sees

Online only, on every page, until the shop is deleted:

- A **Demo** badge immediately to the right of the logo in the top bar. Clicking it opens the guide again.
- A banner that cannot be closed, in en / ar / de:

  “Test data. This shop is deleted when the trial ends on {date}. If you subscribe, you get a new empty shop with none of this data. Do not enter your real products or customers.”

- A guide modal the first time they log in (remembered in the browser). One line names
  the shop type. Then the same five steps for every type:

  1. Open the sales list and read the sample sales, then the cash balance.

  (Not “today’s sales”: the samples are posted on the create day, so from day 2 the
  dashboard's today is empty.)
  2. Open a product and read its price and stock.
  3. Make one cash sale.
  4. Check that the stock went down and the cash went up.
  5. Open a customer and read what they owe.

  The eLearning PDFs are a link under those steps, not the modal itself.

Paying customers never see the badge, the banner, or the guide.

## Superadmin list

On the demo page, each row shows shop type, shop name, login email, end date, and days
left. Delete asks the superadmin to confirm the shop name. The demo endpoint deletes only
a tenant marked demo; a paying tenant and the superadmin tenant are refused there.

## Full tenant wipe (all tenants, not only demos)

`deleteTenant` today leaves orphan rows (see Current behavior). This ticket replaces its
hand-written model list with **one wipe for every tenant delete**, demo or paying:

- The list of tables is built from the schema: every table with a `tenant_id` column
  (`src/db/schema`), deleted children first so foreign keys do not block. A new table is
  covered without touching the wipe.
- Then the tenant's catalog cache is dropped.
- One `inTransaction()`. A failed delete leaves the tenant and all its rows in place.
- The existing guards stay: superadmin only, `getTenantPermissions(...).canDelete`.
- Database rows only. A paying shop's backup files on Drive are **not** deleted by this
  ticket. Demos never turn backup on, so they have none.

The demo endpoint is that wipe plus the `isDemo` check.

## Non-goals

- Public QR page, self-service create, or creating a tenant from WhatsApp.
- Turning the demo into the paid shop, or renewing a demo.
- A scheduled cleanup job. The superadmin deletes.
- Sending the password by email (`.demo` addresses receive nothing).
- A password reset for demos. Delete and recreate; the general reset is `reset-pass.md`.
- Deleting Drive backup files on tenant delete.
- Offline on a demo.
- Editing fixtures from the UI.

## Trace (happy path)

Demo page → `POST` create-demo (superadmin) → one transaction: create tenant (`isDemo`,
`shopType`, `<code>.demo`, `offlineEnabled: false`, `DEMO_ACCESSIBLE_PAGES`,
`subscription.renewalDate` = end date) and owner `Demo Owner`, `owner@<code>.demo`, typed
password → `seedDemoShop` (on a throw: `deleteTenantRows`, return the error) → success box shows the email (the password stays
in the form) → owner logs in → badge, demo banner, guide (no renewal banner) → on the end date, writes return the existing subscription-expired 403 →
superadmin Delete → every row for that `tenantId` is gone.

## Layers touched

UI (new demo page, top-bar badge, banner, guide, hide renew button and renewal banner for demos) · apiStore · API ·
OpenAPI · `docs/reference` when it ships · i18n en/ar/de. No offline entity.

## Permissions

SEE: superadmin only for create and delete. The demo owner is a normal owner of that
tenant. Pages: `DEMO_ACCESSIBLE_PAGES` = every configurable page except Invoice AI, Backup,
and Stock count (the default pages have no customers or sales, which the guide needs). Warehouse: the one
warehouse in the fixture. Offline: no.

## Contract

`POST /api/data/tenants/demos`

Request: `{ name, shopCode, password, shopType, endsOn }` — `endsOn` is `YYYY-MM-DD`.
Omitted `endsOn` means today + 7 calendar days (Asia/Amman).

Response: `{ tenantId, name, email, shopType, endsOn }`. The password is not echoed; the
form still holds it for the success box. It is stored hashed.

`DELETE /api/data/tenants/demos/:tenantId` — 204. Refuses a tenant that is not a demo.

`DELETE` of a paying tenant (existing endpoint) — same contract, now removes every tenant row.

Login and `GET` session include `isDemo`, `shopType`, and `endsOn` so the web can show
the badge and the date. Sync does not apply (offline is off).

## Failure scenarios

1. Double-click on Create → the second request hits the unique domain and is refused; one demo, one owner.
2. Shop code already used → refused, nothing created. Same shop name with a different code → allowed.
3. Shop name has no Latin letters and no code typed → refused with a field error.
4. Fixture replay fails halfway → create calls `deleteTenantRows` on the new tenant in the
   same request and returns the error; no tenant is left behind. (Each controller opens its
   own transaction, so one outer transaction is not possible.)
5. Demo delete of a paying tenant id → refused, no rows removed.
6. End date is today or in the past → refused.
7. End date arrives → sales and other writes 403; the demo rows are still there until Delete.
8. Demo owner presses renew → refused; the button is hidden anyway.
9. Owner enters real products anyway → those rows are deleted with the demo. The banner said so.
10. Add tenant with a domain ending in `.demo` → refused.
11. Superadmin loses the password → delete the demo and create it again.

## Implementation order

1. Full tenant wipe from the schema, used by the existing `deleteTenant`. Test it on a paying tenant first.
2. Mark a tenant as demo (`isDemo`, `shopType`), refuse renewal and offline/Invoice AI/backup for demos, refuse `.demo` in Add tenant.
3. One fixture (`clothing`) replayed through the write paths; prove the numbers agree. Then the other five.
4. Create and delete demo API.
5. Superadmin page: the form (name, code, password, type, end date default +7) and the list.
6. Badge, banner, and guide for demo logins only.

## Test plan

- Create with the end date left as default stores renewal 7 days out; a typed date is the one stored.
- Two demos with different codes both succeed, even with the same shop name; the same code twice is refused.
- Email and domain are `owner@<code>.demo` / `<code>.demo`; the name is `<name> (<code>)`; the owner is `Demo Owner`.
- The create response contains no password.
- Each fixture: dashboard sales, cash balance, stock of one product, and one customer's balance match the fixture's expected numbers.
- Deleting a paying tenant now also removes its customers, cash-ledger rows, and stock movements; another tenant's rows are untouched.
- A table with `tenant_id` that is missing from the wipe fails a test (schema-driven list check).
- Demo delete of a non-demo id fails.
- Renewal request on a demo fails.
- A demo login renders the badge and the end date and no renewal banner; a paying login does not render the badge.

## Acceptance criteria

- [ ] Superadmin sets shop name, shop code, password, shop type, and end date; the date starts at 7 days ahead and can be changed
- [ ] The login is `owner@<code>.demo`; the shop is filled from that type's fixture and the owner can log in
- [ ] Demo login shows the badge, the banner with the end date, and the five-step guide (en, ar, de)
- [ ] A paying shop shows none of those
- [ ] A demo never shows the renewal banner or the renew button
- [ ] After the end date, writes are blocked, the data is still there, and renewal is refused
- [ ] Any tenant delete removes every row for that tenant; demo delete refuses a paying shop
- [ ] `documentation/openapi.yaml` and `docs/reference` updated when this ships
