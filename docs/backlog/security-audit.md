# Security audit — SA (API, 2026-12-01)

Leads from a source-only security audit of `services/api-store-platform` (branch `dev`,
commit `43e41c1`). Scope: the API only. The web app and `packages/store-domain` were not audited.

**Every item below is unconfirmed.** Each one has a source trace, and a second reviewer re-read
the code and could not refute it. No code was run during the audit, so each item must first be
reproduced with its **Check** step (local test DB or unit test, dummy tenant), then fixed.
If the check does not reproduce the problem, delete the ticket.

Already tracked elsewhere (the audit found them too, no new ticket):
[AUTH-RATE-1](rate-limit.md) login limiter shares one bucket behind nginx ·
[RA-BUG-1](../reference/report-ai.md) RIVO ignores the warehouse ACL ·
[RA-BUG-6](../reference/report-ai.md) no chat quota.

Paths below are relative to `services/api-store-platform/src/`.

## Order

| ID | Short | Area | Priority |
| --- | --- | --- | --- |
| SA-1 | `{"$ne":null}` as `clientMutationId` returns other users' sync results | sync, filters | High |
| SA-2 | Non-owner with users list / invite can demote the owner and delete admins | users | High |
| SA-3 | Container start can seed known passwords | startup | High (check prod first) |
| SA-4 | Anonymous gzip body → 45 MB JSON parse before login | body parser | High |
| SA-5 | Invoice PATCH can rename `invoiceId` → orphaned stock / cash rows | invoices, money | High |
| SA-6 | Mixed-case URL (`/API/data/...`) skips the page gate | page access | Medium |
| SA-7 | Cash ledger history has no SEE check | cash accounts | Medium |
| SA-8 | Invoice AI extract ignores `sellingInvoices.aiRead` | invoice AI | Medium |
| SA-9 | xlsx import inflates zip entries with no size cap | product import | Medium |
| SA-10 | Cross-site POST to `/logout-all` logs the user out everywhere | auth | Low |
| SA-11 | Invoice AI credit refunded after the paid provider call | invoice AI | Low |

---

## SA-1 — Operator object in `clientMutationId` leaks other users' sync results

**Where:** `apis/api.controller.ts` `processSyncPushEntry` (~6310) → `getProcessedSyncMutation` (~5551)
→ `db/filterQuery.ts` `isOperatorObject` (222).

`POST /sync/push` takes `entries[].clientMutationId` as any JSON value. The filter layer treats
an object with `$` keys as an operator, so `{"$ne":null}` matches the first `SyncMutation` row of the
whole tenant and its stored result is returned. Those results hold full invoices (with costs)
written by other users, in other warehouses. A user with an unknown `entity` and no warehouse in the
entry skips the warehouse ACL. Same root cause in REST `postInvoice` / `postBuyingInvoice`
(`clientMutationId` lookup). `castString` in `db/modelSchema.ts` protects writes only, not filters.

**Check:** test DB, offline on. Owner pushes an invoice PATCH in warehouse B. Cashier limited to A
pushes `{"entries":[{"clientMutationId":{"$ne":null},"entity":"x","operation":"x","url":"","method":"GET","payload":{}}]}`.
Bug if `results[0].data` is the B invoice.

**Fix:** refuse a non-string `clientMutationId` (sync and REST) with `InvalidParameterError`.
Consider the same guard in one place for every request value that reaches `pgFind`/`pgFindOne`.
Hardening: add a user/device owner to `SyncMutation`; `retryClientMutationIds` should only delete
the caller's own failed rows.

**Test:** `refuses a sync entry whose clientMutationId is not a string`.

## SA-2 — Non-owner can change other users' roles and demote the owner

**Where:** `shared/documents/tenantUserActions.ts` `updateTenantUser` (30, 65), `deleteTenantUser` (186);
`shared/seePermissions.ts` `RESOURCE_SEE.users` (119).

PATCH / DELETE `/users/:id` only need `users.list` OR `users.invite`. The only owner guard stops an
owner demoting **themselves**. So a non-owner with `users.list` can set the owner to `employee`
(nobody can restore it: only an owner may grant `owner`), change any other user's role, and delete
admins. The UI shows these controls to owners only; role access and warehouse ACL are owner-only on
the server, so user role changes should be too.

**Check:** test DB. Owner grants cashier `users.list`. Cashier PATCHes the owner `{"role":"employee"}`
and DELETEs an admin. Bug if either returns 2xx.

**Fix:** require `role === 'owner'` to change another user's role or delete a user (same as the
warehouse-ACL guard at line 80).

**Test:** `refuses a role change by a non-owner`, `refuses a user delete by a non-owner`.

## SA-3 — Container start can seed known passwords

**Where:** `docker-entrypoint.sh:8` → `scripts/seed-if-empty.ts` (9, 18, 59, 63) →
`scripts/create-super-admin-user.ts`, `scripts/seed-app-tenant.ts` (41).

The image runs `seed-if-empty` on every start, with `NODE_ENV=production` and no guard.
- Super-admin tenant missing + `SUPER_ADMIN_PASSWORD` unset → super admin `admin@example.com` / `admin1234`.
- `app` tenant missing → active demo tenant `app.com`, users share `W123-456z`, password logged.

[databases.md](../reference/databases.md) describes this script as a local step.

**Check first (owner, read-only):** does production start through the image entrypoint? Is
`SUPER_ADMIN_PASSWORD` set? Do tenants `app` / `app.com` / `example.com` exist in production?

**Fix:** `seed-if-empty` refuses to run when `NODE_ENV=production` unless an explicit opt-in env is set;
no password fallback; never seed the demo tenant in production.

## SA-4 — Anonymous gzip body is parsed up to 45 MB before login

**Where:** `app.ts:166-194` (first middleware, before routes and auth).

The body limit is picked by `req.path.includes(...)`: 45 MB for `/product-import/parse`, 17 MB
subscription payment, 12 MB extract / newsroom. body-parser inflates gzip by default and the limit
counts decoded bytes. A ~50 KB gzip of `[{},{},...]` from an anonymous caller becomes millions of
objects on the shared heap. No global rate limit.

**Check:** memory-capped container (e.g. 512 MB), anonymous POST with `Content-Encoding: gzip`,
growing body; watch heap. Owner: Render instance memory, `NODE_OPTIONS`, edge body limits.

**Fix:** large parsers only on the exact authenticated routes (after `authorizationValidator`),
`inflate: false` for them, and exact path match instead of `includes`.

## SA-5 — Invoice PATCH can rename `invoiceId`

**Where:** `apis/selling-invoice/api.controller.ts:1555` (and buying `:1033`, sync PATCH replay)
→ `shared/documents/documentActions.ts` `omitIdentityFields` (51) → `db/docs.ts` `updateDoc` (619).

The PATCH body is spread into the update; only `tenantId`, `createdBy`, `updatedBy` are stripped.
`invoiceId` (also `invoiceNumber`, `issuedAt`) can be rewritten. Stock movings and cash ledger rows
keep `referenceId` = old id. A later edit posts cash again; delete returns stock and clears cash only
for the new id, leaving the old sale movings (COGS) and cash posts. Breaks
[total-profit.md](../reference/total-profit.md) frozen cost and the cash-ledger mirror rule.

**Check:** test DB. Confirmed cash invoice OLD → PATCH `{"invoiceId":"NEW"}` → DELETE NEW.
Bug if cash rows / sale movings with `referenceId` OLD remain.

**Fix:** `omitIdentityFields` also drops the resource's business id (`invoiceId`,
`buyingInvoiceId`); decide whether `invoiceNumber` is editable.

**Test:** `ignores invoiceId in an invoice PATCH`.

## SA-6 — Mixed-case URL skips the tenant page gate

**Where:** `shared/constants/tenantPageAccess.ts` `requestSegments` (95), lookups (150-171).

Express routes case-insensitively; the page gate compares the raw path case-sensitively and returns
`null` (allow) when nothing matches. `/API/data/buying-invoices/extract` runs Invoice AI for a tenant
without the INVOICE_AI page (credits are auto-provisioned). Same for `/API/data/backup/*` and
stock count, whose handlers do not re-check the page. The expiry write-block still holds.

**Check:** unit-test `getRequiredAccessiblePages('/API/data/buying-invoices/extract','POST')`;
should be `[INVOICE_AI]`, is `null`.

**Fix:** lowercase the path in `requestSegments` (or `app.set('case sensitive routing', true)`),
and deny unknown `/api/data` segments instead of allowing them.

## SA-7 — Cash ledger history has no SEE check

**Where:** `apis/api.controller.ts` `getCashAccountLedger` (4001).

Any logged-in user (default cashier) can read the full cash ledger of their warehouses. The UI only
opens it with the `dashboard.*Click` cash SEE ids. Balances (`/cash-accounts/balances`) without SEE
are intended (offline bootstrap), so only the ledger is affected.

**Fix:** `ensureSeeIds` with the dashboard cash-click ids at the top of `getCashAccountLedger`.

**Test:** `refuses the cash ledger to a role without cash history access`.

## SA-8 — Invoice AI extract ignores `sellingInvoices.aiRead`

**Where:** `apis/buying-invoice/api.controller.ts` `extractBuyingInvoice` (1183).

The web app gates Invoice AI on `SEE.sellingInvoicesAiRead`, the server never checks it. A role the
owner denied "AI read" can still run extractions and spend the tenant's credits.

**Fix:** `ensureSeeIds(requestContext, [SEE.sellingInvoicesAiRead])` in extract, confirm-match and usage.

## SA-9 — xlsx import inflates zip entries with no size cap

**Where:** `shared/productImport/parse.ts:69` (`workbook.xlsx.load`), `service.ts:111, 367`.

Only the compressed size (8 MB) is checked; exceljs inflates every entry and builds the full cell model
before the 10k-row cap. A crafted sheet can exhaust shared memory. Reachable by owner/admin while the
initial import is open (zero products).

**Fix:** check the zip's uncompressed entry sizes before `load` (or use the streaming reader with a
row/cell cap).

## SA-10 — Cross-site POST to `/logout-all`

**Where:** `apis/api.routes.ts:316`, cookie `SameSite=None` in production (`:489`).

`/logout-all` uses only the refresh cookie and checks no Origin. Any site can auto-submit a form and
log the user out on all devices. Nuisance only (no takeover). Related: S-4 in
[postgres-audit.md](postgres-audit.md) (the app never calls logout-all).

**Fix:** reject `/refresh`, `/logout`, `/logout-all` when `Origin` is not `FRONTEND_URL`, or use
`SameSite=Lax` if frontend and API are same-site.

## SA-11 — Invoice AI credit refunded after the paid call

**Where:** `apis/buying-invoice/api.controller.ts:1214-1216`.

Any error refunds the credit, including errors after the provider already worked (Azure polling
timeout after 30 s, truncated JSON, `rankMatch`). Repeated forced failures = paid calls without
using quota. Depends on provider billing.

**Fix:** refund only for failures before the provider request was sent.

---

## Not audited yet (next pass)

- Sync pull (`/sync/bootstrap`, `/sync/changes`) vs REST field-SEE stripping (e.g. product cost).
- Money / stock writes outside invoices: transfers, exchanges, expenses, daily actions, opening balances, partners, warehouse transfers.
- Each sync push replay branch vs its REST twin (SEE, field SEE, warehouse ACL, validators).
- Super-admin, subscription, tenant delete cleanup.
- Newsroom.
- Excel exports (field SEE, warehouse ACL, formula injection).
- Cron jobs that read `ALL_TENANTS` then write per tenant.
- Web frontend.

## Small hardening notes

- `apis/api.authorize.ts:133` sends the raw error object in a 500. Send a generic message, log the error.
- `getClientInfo` trusts `X-Forwarded-For` for logged / stored IPs (log only).
- `create-super-admin-user` bumps `tokenVersion` but keeps refresh tokens. Refresh does not check
  `tokenVersion`, so old sessions live up to 7 days after a script password rotation.
- Backup OAuth `state` is not bound to the browser that started the connect.
- `shared/backup/archive.ts` gunzips before checking the GCM tag, with no size cap.
- Invoice AI `carryOver` grows without limit.
