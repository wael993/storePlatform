# Demo tenants (superadmin trial shops)

A prospect writes on WhatsApp. The superadmin creates a demo shop of the right type, already
filled with sample data, and sends the login. The prospect only tries the app. On the end date
writes lock. If they pay, the superadmin deletes the demo and creates a **new empty shop** with
Add tenant. A demo never becomes the paid shop. No public signup, no cleanup job.

Code: API `apis/tenant/api.controller.ts` (`createDemoTenant`, `listDemoTenants`,
`deleteDemoTenant`, `parseDemoTenantRequest`), `apis/tenant/demoShop.ts` (`seedDemoShop`,
`demoSessionOf`), `apis/tenant/demoFixtures.ts` (sample data), `db/repos/tenants.ts`
(`deleteTenantRows`), `shared/constants/tenant.constants.ts` (`DEMO_*`),
`shared/constants/tenantAccessiblePages.ts` (`DEMO_ACCESSIBLE_PAGES`, `DEMO_EXCLUDED_PAGES`).
Web `pages/DemoTenantsPage.tsx` (superadmin) and `components/DemoShop.tsx` (badge, banner,
guide; mounted in `TenantLayout` / `TopBar`). Migration `0010_demo_tenant`
(`tenants.is_demo`, `tenants.shop_type`).

## Create — `POST /api/data/tenants/demos` (superadmin)

Request `{ name, shopCode, password, shopType, endsOn? }`.

- `shopCode`: `^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$` (lower-cased; no `-` at the start or end, or the login email is invalid). It builds everything that must be unique:
  domain `<code>.demo`, login `owner@<code>.demo` (`demoOwnerEmail`), tenant name
  `<name> (<code>)`. Two demos may share a shop name; a used code (name or domain taken) →
  `DEMO_SHOP_CODE_TAKEN`. A double-click passes the check twice; the unique `domain` stops the
  second insert, mapped to the same error.
- `.demo` is not a real top-level domain: no mail ever arrives, so there is no password mail
  or reset for a demo. Add tenant refuses domains ending in `.demo` (`DEMO_DOMAIN_RESERVED`).
- `shopType`: `clothing`, `smoking`, `electronics`, `cosmetics`, `minimarket`, `phones`.
- Password: same rules as Add tenant (`validatePasswordStrength`), stored hashed, **never
  returned**. The superadmin page keeps the typed password only in the success box.
- `endsOn`: `YYYY-MM-DD`, a business day ([business-day.md](business-day.md)) **after** today;
  omitted = today + `DEMO_TRIAL_DAYS` (7). Stored as `subscription.renewalDate`
  (`createSubscriptionEndingOn`, `renewalEnabled: false`). No second expiry clock.
- Owner user: `Demo` / `Owner`, role `owner`.
- Tenant: `isDemo: true`, `shopType`, `offlineEnabled: false`, `accessiblePages` =
  `DEMO_ACCESSIBLE_PAGES` (every configurable page except Invoice AI, Backup, Stock count),
  `productImport.status: SKIPPED` (the import wizard would cover the guide).
- Order: tenant + owner in **one transaction**, then `seedDemoShop`. Each write in the seed
  runs its own transaction (the controllers open them), so a seed failure calls
  `deleteTenantRows` on the new tenant and returns the error: nothing is left behind.

Response `{ tenantId, name, email, shopType, endsOn }` (201).

## Sample data — `seedDemoShop`

Fixtures are code, not template tenants. They are posted **through the real controllers** as
the owner (one warehouse in scope; `see` left unset so SEE loads from the tenant's pages), so
stock, cash, cost and debts come out of the same rules a paying shop runs:

1. Warehouse `المحل الرئيسي` (creates the three cash accounts).
2. Currencies: `$` (USD) primary, `ليرة سورية` (SYP) secondary at 15000 per USD.
3. Unit `قطعة` (PCS). The products page disables "Add product" without a unit.
4. 22 products per type (Arabic name, English `latinName`, USD prices), quantity 0.
5. One supplier, two customers (`أحمد خالد`, `سارة محمود`).
6. One purchase of every product **on supplier credit** (a new drawer is empty and may not go
   negative): stock and average cost come in with real purchase movements; the shop owes the
   supplier the purchase total.
7. Four sales, the same for every type: three cash (Daily cash, USD), one credit that the first
   customer owes. Invoice currency rows come from `buildInvoiceCurrencyAmounts` (USD + SYP at
   today's rate). COGS = purchase price.

All sample rows are dated the create day.

## What a demo may not do

- **Renew.** `createRenewalRequest` and `applySubscriptionRenewal` refuse with
  `DEMO_TENANT_NOT_ALLOWED`; `GET /subscription` returns `canRequestRenewal: false`.
- **Offline, Invoice AI, Backup.** `patchTenant` refuses `offlineEnabled: true` and any of
  `DEMO_EXCLUDED_PAGES` for a demo. The backup job only picks tenants with the Backup page.
- After `endsOn` the normal expired-subscription rule applies (`api.authorize.ts`): the owner
  can sign in and read, every write gets 403. For a demo the code is `DEMO_TRIAL_ENDED`
  ("the demo has ended, read only"), not the paying shop's "renew it" `FORBIDDEN`. The rows stay
  until the superadmin deletes the demo.

## What the demo owner sees (web)

Login and refresh return `demo: { shopType, endsOn } | null` (`demoSessionOf`); the web keeps
it on the user. With `demo` set, online, on every page:

- **Demo** badge right of the logo; it opens the guide again.
- `DemoBanner` (warning, cannot be closed): test data, deleted on `endsOn`, a subscription gives
  a new empty shop, do not enter real products or customers. It **replaces**
  `SubscriptionRenewalBanner`, and the bell drops its renewal warning: a 7-day demo sits in the
  30-day warning window the whole trial.
- Guide modal on the first login to that shop (remembered per tenant in `localStorage`; blocked
  storage just shows it again): shop type + five steps (sample sales and cash, a product's price
  and stock, one cash sale, stock down / cash up, what a customer owes).

Paying shops get `demo: null` and none of this.

## Superadmin page — Demo shops (`/demo-tenants`)

Same gate as Tenants list / Renewal requests. Form: shop name, shop code (filled from a Latin
name until edited; empty for an Arabic name), password, shop type, end date (prefilled +7).
Success box: email, password, end date, **Copy for WhatsApp**. List (`GET
/api/data/tenants/demos`, ending soonest first): type, name, login, end date, days left (red
"Ended" at 0 or less).

## Delete

- `DELETE /api/data/tenants/demos/:tenantId` refuses a non-demo (`NOT_A_DEMO_TENANT`), then runs
  the normal tenant delete. The page asks the superadmin to type the shop name first.
- **Every** tenant delete (demo or paying) is `deleteTenantRows`: every table with `tenant_id`
  (read from the schema, children before parents) plus the tenant users' `newsroom_user_states`,
  in one transaction, then the tenant's Redis cache is dropped. A failure keeps all rows.
  Tables without `tenant_id` must be listed in `TABLES_WITHOUT_TENANT_ID` (a test fails
  otherwise). Backup files on Drive are not deleted.

## Lost password

There is no reset (`backlog/reset-pass.md`). Delete the demo and create it again.

Not built: public QR / self-service signup, scheduled cleanup, converting a demo into the paid
shop, editing fixtures from the UI, an eLearning link in the guide.
