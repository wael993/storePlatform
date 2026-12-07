# EMP-1 — Employee profile, balance, and cash payouts

**Type:** Feature · **Agreed:** 2026-12-04 · **Reviewed against code:** 2026-12-04

Add employee, the tab set, and the list shell stay. The profile is rebuilt: a short header, a balance like the customer list, and payouts that leave a cash account.

## Docs to read before building

- [`../reference/cash-accounts.md`](../reference/cash-accounts.md) — a payout is cash handed over, in that currency, on the chosen account. No conversion.
- [`../reference/business-day.md`](../reference/business-day.md) — a month and “today” use `businessDayKey` (`Asia/Amman`). The employee helpers `todayCalendarDate` (API `models/Employee.ts`, web `shared/employee.ts`) are the wrong day: delete both, do not keep them next to the new code.
- [`../elearning/09-employees.md`](../elearning/09-employees.md) — says payouts are notes and tells the user to add an expense too.
- [`../elearning/08-projects.md`](../elearning/08-projects.md) — line 33 says employee cost never leaves cash and tells the user to add a payment or expense too. Wrong after this ticket.
- [`perf-party-balances.md`](perf-party-balances.md) — how list balances are loaded without one request per row.

## Keep

- Add employee modal: name, employment type, start date, optional phone and address. **New:** the first salary is set here too: pay type, amount, currency (any currency registered for the tenant), and overtime rate when hourly. Its effective date is the start date. Saved as the first `employee_salaries` row in the same transaction.
- Tabs: Overview, Work schedule, Salary, Attendance, Leave.
- List shell: Current / Terminated, search, row opens the profile.
- Schedule: working days, start, end. Hourly pay still requires a start before the end. **New:** checkbox “Count early arrival as overtime” per employee (`countEarlyAsOvertime`, default off), set by the owner.
- Salary rows in `employee_salaries`. The history table on the Salary tab goes away; the rows stay so a raise does not rewrite older months.
- Employees stay online-only master data. A payout is a daily action, which is already offline-capable.

## Profile header

Read-only strip, styled like `PartyInvoiceSummaryCards` (no new layout). No employee id.

Name, phone, employment type, effective date of the current salary, the salary (amount, currency, monthly or hourly), the balance, and the circle.

The current salary is edited on Overview, one form: pay type, amount, currency, effective date, and overtime rate when the type is hourly. Saving writes a new salary row. It does not edit the previous row.

**Salary currency is fixed per employee.** It is chosen once, on Add employee. A new salary row must use the same currency (`errorCode`, refused on the server). Payouts can be in any currency (see Balance).

Opening amount and opening date live on Overview:

- `openingAmount` (`numeric`, default 0) in the salary currency. Positive = we already owe him. Negative = he already owes us. It is the only figure for everything before the opening date.
- `openingDate` (`date`), not editable. Existing employees: the first day of the ship month, set by the migration. New employees: the business day they are created. Months before it are inside the opening amount, so an employee with a 2024 start date does not get two years of invented debt.

## List

Same list, plus a balance column and the circle (`StateCircle`, same place and size as the customer list).

| Balance | Circle | Color | Tooltip |
| --- | --- | --- | --- |
| We owe him (> 0) | Red | `PAGE_COLORS.danger` | “We owe him” |
| Zero | Green | `PAGE_COLORS.success` | “Settled” |
| He owes us (< 0) | Orange | `PAGE_COLORS.warning` | “He owes us” |
| Hourly, no day recorded | Grey | `PAGE_COLORS.muted` | “Hours not recorded” |

New tooltip keys in en, ar, de. Do not reuse the customer list’s `common.active` / `common.inactive`.

`GET /employees` returns the balance per employee, computed on the server in one query per table (salaries, attendance, daily actions), not per row.

## Balance

The balance is in the salary currency. A payout can be in any registered currency: the cash leaves in the currency handed over, and the balance goes down by its value in the salary currency at the rates saved on the payout.

```text
balance = openingAmount
        + earned from the opening month through the current business month
        − Σ payout value in salary currency

payout value in salary currency
  = amount                                                       (same currency)
  = amount ÷ exchangeRateToPrimary × salaryRateToPrimary          (other currency)
```

Example: salary 500 USD. Payout 700,000 SYP with 14,000 SYP = 1 USD saved on the payout → the balance goes down by 50 USD; Daily Cash SYP goes down by 700,000.

- **Rates are snapshots** (hard rule: no revaluation later). `exchangeRateToPrimary` is already stamped on every daily action. New nullable column `daily_actions.salaryRateToPrimary`: the settings rate of the employee’s salary currency, stamped by the server on create of an `EMPLOYEE_COST`. Edit: both rates stay while the payout currency stays the same; a changed currency takes today’s rates (same as `dailyActionRate.ts`). Conversion through the `store-domain` helpers (`amountToPrimaryWithSnapshot`), no private math.
- Employees are online-only, so an employee cost is always created online and the server can stamp the rate. A sync replay keeps the stored rates.
- A salary currency missing from currency settings refuses the payout (`errorCode`), never 1 : 1.

- **Tenant-wide.** The balance counts every warehouse, regardless of the user’s warehouse access. One employee has one balance.
- **Months counted.** From the later of the opening month and the start month, through the earlier of the current business month and the end-date month. Nothing after a terminated employee’s end month. Nothing for a start date in a future month.
- **Monthly.** A salary month is the calendar month, 1st to last day. Each counted month adds the salary effective that month: the latest `effectiveDate` on or before the **last day** of that month. A raise effective on the 15th counts for that whole month. The month is the full amount, including a month he started or left in the middle. The current month is owed in full from its 1st, so the circle goes red on the 1st; that is intended. He can take part of it at any time: each payout lowers the balance, and taking more than he is owed turns the circle orange (an advance).
- **Hourly.** Earned per day = regular hours × that day’s rate + overtime hours × that day’s overtime rate (the salary row effective on that day). Overtime rate is an amount per hour in the salary currency. Empty overtime rate: the extra hours show and add nothing. Until at least one day is recorded, the header shows the rate and “hours not recorded” and no balance. A payout in that time still leaves the cash account and still appears in the payout table.
- **Pay type change.** Each month (monthly) or day (hourly) uses the row effective then. A month after switching to hourly counts days only.

Positive balance = we owe him. Negative = he owes us.

## Salary tab

Payouts only. Reuse `PartyActivityTable` with a new `party="employee"` (same table as customer, supplier, project, expense type), filtered to `EMPLOYEE_COST` entries for this employee. Columns: date, amount, currency, cash account, note, plus warehouse in combined view.

**Add payout** above the table opens `QuickEntryModal` in create mode with `costKind="employee"` and the employee preset and locked (no name field), the same way the project screen opens it. Fields: date, amount, currency, cash account (Daily Cash, Cash Reserve, Online), optional note. The warehouse is the one selected in the header, shown as text. Combined view cannot save.

If the chosen currency is not the salary currency, the modal shows the converted value under the amount: “≈ 50 USD off his balance”, at today’s rates (the server stamps the same rates on save).

Edit and delete on a row use the same modal and the existing daily-action path. Saving creates an `EMPLOYEE_COST` daily action with a client id minted once per open modal (existing modal behavior).

**Permissions.** Viewing the tab needs `SEE.employees`. Add / edit / delete a payout also need `SEE.invoicesEntriesAdd` / `Edit` / `Delete`, checked by the server as today. Buttons hide when missing.

### Cash posting

`EMPLOYEE_COST` posts like an expense: minus the amount, in the currency handed over, on the chosen account, movement `EXPENSE`. Change all of:

- `desiredPostsForDailyAction` (`shared/cashAccounts/cashImpact.ts`) — new branch next to `EXPENSE_ENTRY`.
- `postsForDailyAction` (`offline/offlineCashBalances.ts`) — same rule for the offline snapshot.
- `api.controller.ts` create and update (today both force `cashAccountType: undefined` for `EMPLOYEE_COST` and `OTHER_COST`) — keep the account for `EMPLOYEE_COST`, required like an expense. The sync replay uses the same path.
- `QuickEntryModal` — take `EMPLOYEE_COST` out of `isCreditCost`: show the cash account field and run the short-balance check like an expense.
- Cash history label (`ledgerService.ts`, daily-action reference label) — use `employeeName` for `EMPLOYEE_COST`.

A short balance in that currency fails the payout (`allowNegativeBalance` is false).

`OTHER_COST` stays a project cost that does not move cash. This difference is intended; 08-projects.md says so.

### Existing data (prod, checked 2026-12-04)

- `projects`: empty.
- `employees` and `employee_salaries`: have rows. They stay; the migration only adds `openingAmount` = 0 and `openingDate` = first day of the ship month.
- `employee_payouts`: one row, dated 2026-11-23. It is before the opening date, so it belongs in the opening amount, not in a table of its own.

Steps on ship day, in order:

1. **Before migrating:** write down the one `employee_payouts` row (employee, date, amount, currency), then delete it by hand. Migration 0013 refuses to run while the table has rows, and Drizzle runs all pending migrations in one transaction, so a refusal also rolls back 0012 and leaves the new app without its columns.
2. Run the migrations (0012 adds the opening fields, 0013 drops `employee_payouts`). Then, in the app, set that employee’s opening amount to what is still owed (or owed back) on the opening date. The old payout is not posted to cash. `POST / PATCH / DELETE /employees/:id/payouts`, the `payouts` field on the employee DTO, `parsePayoutInput`, and the web payout mutations are deleted.
3. **Check before deploy:** count `EMPLOYEE_COST` daily actions on prod, and employees whose salary rows use more than one currency. Both must be 0 (both were 0 on 2026-12-04; run again on ship day). If not, stop and bring this ticket back.

## Attendance and leave

Attendance is entered by hand. A month grid: click a day, set in and out, or mark it worked. Online-only, like the rest of the profile.

New table `employee_attendance`: `tenantId`, `employeeId`, `date`, `clockIn?`, `clockOut?`, `isWorked`, `leaveReason?` (`sick` | `unpaid`), and snapshots `scheduledStart?`, `scheduledEnd?` (empty on a non-working day), `countEarlyAsOvertime`. Unique on (`tenantId`, `employeeId`, `date`). Endpoints: `GET /employees/:id/attendance?month=YYYY-MM`, `PUT /employees/:id/attendance/:date`, `DELETE /employees/:id/attendance/:date`. Write needs `SEE.employees`.

- **The schedule and the early-arrival choice are snapshotted** when the day is saved. Changing either later does not rewrite past days.
- A worked day with no times counts the scheduled hours as regular.
- With both times set: `clockOut` must be after `clockIn` (no overnight shift, `errorCode`).
  - **Regular** = the part of in–out inside the scheduled start–end.
  - **Overtime** = the part after the scheduled end, plus the part before the scheduled start when `countEarlyAsOvertime` is on. With it off, time before the start is not paid.
  - On a non-working day every hour is overtime.
- A day can be leave, with a reason. Unpaid leave adds no hours for an hourly person, and takes one working-day share off a monthly salary. Sick leave does not. The Leave tab lists those days. There is no request or approval.

A fingerprint machine is later. It writes the same in and out on the same day row.

## Not now

Clock-in from a phone, a fingerprint driver, leave requests and approvals, cutting a monthly salary for days that were never marked, paying the earned total without typing the amount, a project picker on the profile payout, changing an employee’s salary currency.

## When it ships

- Migration: `openingAmount`, `openingDate`, `countEarlyAsOvertime` on `employees`; `salaryRateToPrimary` on `daily_actions`; `employee_attendance` table; drop `employee_payouts` (after steps 1 and 3 above). Apply locally (:5434), test (:5433), then staging/prod by hand.
- `docs/reference/employees.md` (new) and a row in `docs/README.md` Reference.
- `docs/reference/cash-accounts.md`: employee cost leaves the chosen account, same sign as an expense.
- `docs/elearning/09-employees.md`: the payout leaves the cash account; the balance is what we owe him or what he owes us; the salary month is added on the 1st; do not add an expense too.
- `docs/elearning/08-projects.md`: employee cost now leaves cash, do not add a payment or expense too; other cost still does not.
- `documentation/openapi.yaml`: balance on `GET /employees`, opening fields, attendance endpoints, removed payout endpoints.
- en, ar, de. Errors by `errorCode`, not the English server sentence.
- Smoke row 5.7: a payout now reduces the cash account. Both quick payouts still both stick.

## Acceptance

- [ ] Header shows name, phone, type, effective date, salary, balance, circle. No id.
- [ ] List shows the same balance and circle. Red / green / orange / grey and their tooltips match the table above.
- [ ] An existing employee starts at opening 0 plus the ship month’s salary. A new employee with an old start date starts at opening 0 plus the current month’s salary. Years before the opening date are not invented as debt.
- [ ] A raise keeps the old amount on months before the new effective date; a raise on the 15th counts for that month.
- [ ] Add employee saves the first salary (amount, currency, type) with the employee.
- [ ] A new salary row in another currency is refused.
- [ ] Salary 500 USD, payout 700,000 SYP at 14,000 SYP = 1 USD: balance goes down by 50 USD, Daily Cash SYP by 700,000. Changing the SYP rate in settings later does not change that 50.
- [ ] Taking 200 USD on the 10th of a 500 USD month leaves 300 owed (red); taking 600 shows −100 (orange).
- [ ] A terminated employee adds nothing after the end month.
- [ ] Add payout of 4 USD from Daily Cash reduces that USD balance by 4, online and in the offline snapshot. Editing the amount rebuilds the row. Deleting it returns the 4. Combined warehouse is refused. A short balance is refused.
- [ ] The cash history row shows the employee’s name.
- [ ] A user limited to one warehouse sees the same balance as the owner.
- [ ] Today’s Actions employee cost asks for a cash account and moves cash the same way.
- [ ] Hourly: 09:00–18:00 against a 09:00–17:00 schedule is 8 regular hours and 1 overtime hour. 08:00–17:00 is 8 + 1 with “count early arrival” on, and 8 + 0 with it off. Unpaid leave adds none. No recorded day shows “hours not recorded” and no balance.
- [ ] Changing the schedule or the early-arrival checkbox does not change a past day’s hours.
- [ ] One unpaid working day takes one share (salary ÷ working days that month) off a monthly salary. A week of them takes five shares. Sick leave, a day off his schedule, and a day with no row leave the month whole.
