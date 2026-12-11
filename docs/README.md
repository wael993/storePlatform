# Docs

Tracked in git. Package `README.md` files stay run/scripts only.

Before each implementation, read the matching files under [`architecture/`](architecture/) and
[`reference/`](reference/). They are constraints, not background.

| Folder | What goes here |
| --- | --- |
| [`backlog/`](backlog/) | Work still to do. Delete a ticket once shipped (git keeps the history). |
| [`reference/`](reference/) | How a shipped feature works |
| [`architecture/`](architecture/) | Invariants and review rules |
| [`elearning/`](elearning/) | End-user operating guide, **Arabic**, one file per section (source for the PDFs) |

---

## Backlog (still open)

Important now: the [invoice-number lock scan](backlog/postgres-audit.md) (`latestInvoiceSequence`),
and [password reset](backlog/reset-pass.md) (in clarification — do not build the design in that file).

| Area | File | Open work (short) |
| --- | --- | --- |
| Roadmap | [roadmap.md](backlog/roadmap.md) | PG-MIG-4-AFTER is later → smoke → Mongo ops leftovers → structure → clean code |
| Postgres | [postgres-audit.md](backlog/postgres-audit.md) | S-4 logout-all failed again; S-1/5/7/8; Part B checks; proofs P1, P3–P5, P8–P10. Backup 9.3 / 9.8 / P7 done |
| QA | [smoke-test-plan.md](backlog/smoke-test-plan.md) | Smoke test from zero (★ = critical path). Row 2.5 failed (S-4) |
| eLearning | [elearning-onboarding.md](backlog/elearning-onboarding.md) | EL-1 Welcome-page card linking to the PDF folder |
| Warehouse | [warehouse-tickets.md](backlog/warehouse-tickets.md) | Polish only: WH-ARCH-1/3/7/9/10 |
| Product / nav | [product.md](backlog/product.md) | Daily rename, optimistic UI, return/replace, import + profit follow-ups |
| Employees | [employees.md](backlog/employees.md) | EMP-1 profile header, balance circle, payout posts to cash, hand attendance |
| FE / offline | [later-tickets.md](backlog/later-tickets.md) | FE-NUM-1 (grouped paste still wrong), FE-MONEY-1, MASTER-REF-1 (deleted ids still saved) |
| Dashboard | [dashboard.md](backlog/dashboard.md) | RIVO nav rename, charts, activity, trends, DASH-030, Owner dashboard, SEC-001…003 |
| RIVO | [reference/report-ai.md](reference/report-ai.md) | RA-BUG-1, 3, 4 (still UTC), 5 (still mismatches), 6, 7 + build-next list. RA-BUG-2 is intended |
| Permissions | [permissions-refactor.md](backlog/permissions-refactor.md) | PERM-1 session capabilities |
| Performance | [perf-diagnostics.md](backlog/perf-diagnostics.md) | PERF-DIAG-1 temporary request-speed logging: deploy, collect 3–4 days, analyse, remove |
| Performance | [perf-bootstrap-refresh.md](backlog/perf-bootstrap-refresh.md) | PERF-BOOT-1 full offline download repeated on every token refresh (deployed: no more bootstrap rhythm; confirm the login `sync/changes` pull) |
| Performance | [perf-party-balances.md](backlog/perf-party-balances.md) | PERF-BAL-1 customer / supplier balances and currency delete check without loading the whole invoice history |
| Auth | [rate-limit.md](backlog/rate-limit.md) | AUTH-RATE-1 login rate limit (Redis, real client IP) |
| Security | [security-audit.md](backlog/security-audit.md) | SA-1…11 audit leads (2026-12-01), each to reproduce then fix; SA-1/2/3/4/5 first |
| Auth | [reset-pass.md](backlog/reset-pass.md) | Password reset via Superadmin — in clarification, architecture not accepted |
| Plans | [plans.md](backlog/plans.md) | PLAN-1 Basic / Plus / Premium as radio buttons in the superadmin page dialog. Label print, A4, PDF, ledger, import from Plus. RIVO, projects, backup on Premium. Invoice AI paid add-on |
| Naming | [rivo-rename.md](backlog/rivo-rename.md) | RIVO-1 rename "Reports" to "RIVO" everywhere users see it (en, ar, de, role text, elearning) |
| Demo | [demo-tenant.md](backlog/demo-tenant.md) | Superadmin demo shop: name, email, password, type, end date (default +7). Badge, banner, full delete. Not the old QR spec |

## Reference (shipped — read before changing)

| File | Content |
| --- | --- |
| [databases.md](reference/databases.md) | Local / test / staging databases, migrations, stress |
| [warehouse.md](reference/warehouse.md) | ACL, working scope, combined inventory, catalog Redis, transfers, smoke |
| [stock-count.md](reference/stock-count.md) | Warehouse stock count: scan, expected count, cards, Excel, Inventory done |
| [total-profit.md](reference/total-profit.md) | Total Profit / COGS / `profitReliable` / WAC |
| [cash-accounts.md](reference/cash-accounts.md) | Cash ledger, tenders, offline balances, transfers, exchange |
| [party-activity.md](reference/party-activity.md) | Party modal, FX summaries, opening balance, activity |
| [dashboard.md](reference/dashboard.md) | Tenant Dashboard shell + live KPIs |
| [product-import.md](reference/product-import.md) | Excel product import |
| [report-ai.md](reference/report-ai.md) | RIVO: what it can / will add / bugs + how to fix |
| [product-movements.md](reference/product-movements.md) | Product modal stock movement history: running balance, colors, SEE gating |
| [master-data-delete.md](reference/master-data-delete.md) | Hard delete + block reasons (online) |
| [master-data-rename.md](reference/master-data-rename.md) | Inline name edit for parties, classifications, projects (online) |
| [classifications.md](reference/classifications.md) | Classifications page: categories, brands, units, expense types; counts, rights, move, offline |
| [backup.md](reference/backup.md) | Tenant backup: dataVersion, queue/worker, archive v2, drivers, restore |
| [web-app-update.md](reference/web-app-update.md) | Stale client after deploy (nginx + shell reload) |
| [business-day.md](reference/business-day.md) | Business time zone (`BUSINESS_TIME_ZONE`, default Asia/Amman): what a day filter / "today" means |
| [advertisements.md](reference/advertisements.md) | Superadmin advertisement popup: one live, "I have seen" per user, show again, stop |
| [employees.md](reference/employees.md) | Employee balance (opening + earned − payouts), payouts as Employee cost entries, attendance hours, schedule snapshots |
| [demo-tenants.md](reference/demo-tenants.md) | Superadmin demo shops: `<code>.demo` login, sample data via real write paths, no renew/offline, badge/banner/guide, full tenant delete |

## Architecture

| File | Content |
| --- | --- |
| [implementation-guide.md](architecture/implementation-guide.md) | Impact checklist, failure scenarios, ticket template (long form of root `CLAUDE.md`) |
| [product-inventory-offline.md](architecture/product-inventory-offline.md) | Offline product/inventory invariants + mutation wiring |
| [postgres-migration.md](architecture/postgres-migration.md) | ADR Mongo → Postgres (done 2026-11-20): why the schema looks the way it does |
