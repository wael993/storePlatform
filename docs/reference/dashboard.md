# Tenant Dashboard (shipped)

`/dashboard` is a first-class tenant page. RIVO / Reports stays on its own
route; do not fold chat into Dashboard widgets.

Rules for every live money KPI: tenant isolation server-side, warehouse scope
via TopBar / `x-warehouse-scope`, reuse profit / cash / WAC helpers, missing
cost is partial never coerced to `0`, primary currency for money, online only.

Related: [`total-profit.md`](total-profit.md), [`cash-accounts.md`](cash-accounts.md),
[`warehouse.md`](warehouse.md). Remaining KPI / Owner work:
[`../backlog/dashboard.md`](../backlog/dashboard.md).

---

## Shell

- Sections: Overview, Sales & Profit, Inventory, Activity
  (`DASHBOARD_SECTIONS` in `shared/dashboardShell.ts`).
- Global date range defaults to start of month → today (`getDashboardDefaultDateRange`).
- Inventory section: optional supplier dropdown scopes best-seller / best-profit
  lists via `selling-invoices?supplierId=` (product.supplierId). Clear = unfiltered.
  Period sales / profit KPIs stay unscoped.
- KPI shell supports ready / loading / offline / unavailable / error / coming soon.

---

## Overview row (live)

Overview cards that read real data (not Coming Soon):

| Card | Source |
| --- | --- |
| Products | product count |
| Registered / new customers | `GET dashboard/customer-counts` (SQL counts; new = created on the picked business days) |
| Inventory cost | scoped inventory + cost rules |
| Invoices today | `GET selling-invoices?issuedDate=<today>` (reads only today) |
| Sales today / Profit | same summary; profit uses `profitReliable` → UI `profitPartial` when incomplete |
| Total receivable / payable | `GET dashboard/party-balances` (no dates, cached once): same rules as the customer / supplier lists, one load, sums only; `null` when the role may not see it. Offline: same numbers from local data |
| Cash | live `GET cash-accounts/balances` (`CashPaymentsCard`); history route `/dashboard/cash-history` |

Profit stays visible when COGS is incomplete; the card is marked partial. See
[`total-profit.md`](total-profit.md).

---

## Sales & Profit charts (live, DASH-005)

One source: `GET selling-invoices?summaryOnly=true&includeCharts=true` → `summary.charts`
(needs `SEE.sellingInvoicesSummary`). Server buckets with the period-summary rules
(`buildSalesProfitBuckets` in `store-domain`: primary currency, net of invoice discount,
snapshot sale cost; missing cost → bucket `profitReliable: false`).

| Chart | Window | Data |
| --- | --- | --- |
| Sales by category | picked range | `categories` (net revenue per product category; none / deleted → one "Uncategorized" slice; top 5 + "Other") |
| Sales by month | 12 months up to range end | `months` (`YYYY-MM`) |
| Sales & profit — last 7 / 30 / 90 days | 7, 30 or 90 business days up to range end (buttons on the card, default 7) | `days` (`YYYY-MM-DD`); orange hint when any day's profit is partial |

Month and daily charts share one request (12 months), so switching 7 / 30 / 90 days does not refetch. Days / months without sales show 0.
Sales by category shares the period-sales request (same query args). With `summaryOnly` the API reads
only the picked business days from SQL (`issuedAtRangeToLoad`); "Invoices today" reads only today.

---

Open work: [`../backlog/dashboard.md`](../backlog/dashboard.md).
